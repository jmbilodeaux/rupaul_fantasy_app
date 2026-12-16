-- ============================================================
-- 00005_security_hardening.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Postgres 15 / Supabase (pgcrypto lives in the "extensions" schema).
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── 1. Hide league secrets (join_code, password_hash) ────────
-- Column-level privileges: anon/authenticated can read only the
-- non-secret columns. SELECT * on leagues now errors by design;
-- clients must use league_public() or select explicit columns.
REVOKE ALL ON public.leagues FROM anon, authenticated;
GRANT SELECT (id, season_id, name, created_at) ON public.leagues TO anon, authenticated;

-- Direct writes to leagues are replaced by create_league()
DROP POLICY IF EXISTS "admin_manage" ON public.leagues;
DROP POLICY IF EXISTS "public_read"  ON public.leagues;
CREATE POLICY "public_read" ON public.leagues FOR SELECT USING (true);

-- ── 2. Helper: is the caller the owner of a league? ──────────
CREATE OR REPLACE FUNCTION public.is_league_owner(p_league_id INT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.leagues l
    JOIN public.players p ON p.id = l.created_by
    WHERE l.id = p_league_id AND p.auth_id = auth.uid()
  );
$$;

-- ── 3. Safe public read of leagues (no secrets) ──────────────
-- Usage: sb.rpc('league_public')                 -> all leagues
--        sb.rpc('league_public', {p_league_id:1}) -> one league
CREATE OR REPLACE FUNCTION public.league_public(p_league_id INT DEFAULT NULL)
RETURNS TABLE(id INT, season_id INT, name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT l.id, l.season_id, l.name
  FROM public.leagues l
  WHERE p_league_id IS NULL OR l.id = p_league_id
  ORDER BY l.id;
$$;

-- ── 4. verify_league_password: fixed search_path + throttle ──
-- Same name/signature/return shape as 00004; same error strings.
CREATE OR REPLACE FUNCTION public.verify_league_password(p_join_code TEXT, p_password TEXT)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE v_league public.leagues%ROWTYPE;
BEGIN
  SELECT * INTO v_league FROM public.leagues
   WHERE UPPER(join_code) = UPPER(TRIM(p_join_code));
  IF NOT FOUND THEN
    PERFORM pg_sleep(0.5);
    RAISE EXCEPTION 'invalid_code';
  END IF;
  IF v_league.password_hash <> extensions.crypt(p_password, v_league.password_hash) THEN
    PERFORM pg_sleep(0.5);
    RAISE EXCEPTION 'invalid_password';
  END IF;
  RETURN QUERY SELECT v_league.id, v_league.season_id, v_league.name;
END; $$;

-- ── 5. create_league: server-side hashing, owner = caller ────
-- Usage: sb.rpc('create_league', {p_name, p_join_code, p_password, p_season_id})
-- Returns one row: league_id, season_id, league_name, join_code
CREATE OR REPLACE FUNCTION public.create_league(
  p_name TEXT, p_join_code TEXT, p_password TEXT, p_season_id INT DEFAULT 1)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT, join_code TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_player UUID;
  v_code   TEXT := UPPER(TRIM(p_join_code));
  v_id     INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT id INTO v_player FROM public.players WHERE auth_id = auth.uid();
  IF v_player IS NULL THEN RAISE EXCEPTION 'no_player_profile'; END IF;
  IF COALESCE(TRIM(p_name), '') = '' OR char_length(p_name) > 80 THEN
    RAISE EXCEPTION 'invalid_name';
  END IF;
  IF v_code !~ '^[A-Z0-9_-]{4,20}$' THEN RAISE EXCEPTION 'invalid_code_format'; END IF;
  IF COALESCE(char_length(p_password), 0) < 6 THEN RAISE EXCEPTION 'password_too_short'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = p_season_id) THEN
    RAISE EXCEPTION 'invalid_season';
  END IF;

  INSERT INTO public.leagues (season_id, name, join_code, password_hash, created_by)
  VALUES (p_season_id, TRIM(p_name), v_code,
          extensions.crypt(p_password, extensions.gen_salt('bf')), v_player)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, p_season_id, TRIM(p_name), v_code;
END; $$;

-- ── 6. ensure_player: link the signed-in auth user to a player row ─
-- Without this, no policy lets anyone create a players row, so chat /
-- team submit / create_league cannot work for new users.
-- Usage: sb.rpc('ensure_player', {p_display_name: 'Name'}) -> player uuid
CREATE OR REPLACE FUNCTION public.ensure_player(p_display_name TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_id    UUID;
  v_email TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT id INTO v_id FROM public.players WHERE auth_id = auth.uid();
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = auth.uid();
  INSERT INTO public.players (auth_id, display_name, is_admin)
  VALUES (auth.uid(),
          LEFT(COALESCE(NULLIF(TRIM(p_display_name), ''), split_part(v_email, '@', 1), 'Player'), 40),
          false)
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

-- ── 7. compute_episode_scores: fixed search_path, league_id, locked down ──
-- Fixes 00004 breakage (player_episode_scores.league_id is NOT NULL) and
-- stops anon/authenticated from invoking it via /rpc.
CREATE OR REPLACE FUNCTION public.compute_episode_scores(p_season_id INT, p_episode INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  rec        RECORD;
  v_queen_id INT;
  v_codes    TEXT[];
  v_pts      INT;
  v_code     TEXT;
  v_rule_pts INT;
BEGIN
  FOR rec IN
    SELECT p.id AS player_id, ts.queen_ids, ts.league_id
    FROM public.players p
    JOIN public.team_submissions ts
      ON ts.player_id = p.id AND ts.season_id = p_season_id
  LOOP
    v_pts := 0;
    FOREACH v_queen_id IN ARRAY rec.queen_ids LOOP
      SELECT eqs.codes INTO v_codes
      FROM public.episode_queen_scores eqs
      WHERE eqs.season_id = p_season_id AND eqs.episode = p_episode
        AND eqs.queen_id = v_queen_id;
      IF v_codes IS NOT NULL THEN
        FOREACH v_code IN ARRAY v_codes LOOP
          v_rule_pts := NULL;
          SELECT COALESCE(
                   (SELECT lr.points FROM public.league_scoring_rules lr
                     WHERE lr.league_id = rec.league_id AND lr.code = v_code
                       AND lr.is_seasonal = false),
                   (SELECT sr.points FROM public.scoring_rules sr
                     WHERE sr.code = v_code AND sr.is_seasonal = false
                       AND NOT EXISTS (SELECT 1 FROM public.league_scoring_rules x
                                        WHERE x.league_id = rec.league_id))
                 ) INTO v_rule_pts;
          IF v_rule_pts IS NOT NULL THEN v_pts := v_pts + v_rule_pts; END IF;
        END LOOP;
      END IF;
    END LOOP;

    INSERT INTO public.player_episode_scores (player_id, season_id, episode, points, league_id)
    VALUES (rec.player_id, p_season_id, p_episode, v_pts, rec.league_id)
    ON CONFLICT (player_id, season_id, episode)
    DO UPDATE SET points = EXCLUDED.points, league_id = EXCLUDED.league_id;
  END LOOP;
END; $$;

-- ── 8. Function EXECUTE grants ───────────────────────────────
REVOKE ALL ON FUNCTION public.compute_episode_scores(INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_episode_scores(INT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.verify_league_password(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_league_password(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.league_public(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.league_public(INT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.is_league_owner(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_league_owner(INT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_league(TEXT, TEXT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_league(TEXT, TEXT, TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.ensure_player(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_player(TEXT) TO authenticated;

-- ── 9. Players: no self-promotion to admin ───────────────────
-- Column grant makes is_admin / auth_id immutable from the client;
-- the RLS policy still restricts to the caller's own row.
REVOKE INSERT, UPDATE, DELETE ON public.players FROM anon, authenticated;
GRANT UPDATE (display_name) ON public.players TO authenticated;
DROP POLICY IF EXISTS "player_update_own" ON public.players;
CREATE POLICY "player_update_own" ON public.players
  FOR UPDATE TO authenticated
  USING (auth_id = auth.uid())
  WITH CHECK (auth_id = auth.uid());

-- ── 10. Team submissions: own team only, while unlocked ──────
DROP POLICY IF EXISTS "player_submit_team"      ON public.team_submissions;
DROP POLICY IF EXISTS "player_update_own_team"  ON public.team_submissions;
CREATE POLICY "player_submit_team" ON public.team_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    player_id = (SELECT id FROM public.players WHERE auth_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = season_id AND s.teams_locked = false)
    AND EXISTS (SELECT 1 FROM public.leagues l WHERE l.id = league_id AND l.season_id = team_submissions.season_id)
  );
CREATE POLICY "player_update_own_team" ON public.team_submissions
  FOR UPDATE TO authenticated
  USING (
    player_id = (SELECT id FROM public.players WHERE auth_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = season_id AND s.teams_locked = false)
  )
  WITH CHECK (
    player_id = (SELECT id FROM public.players WHERE auth_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = season_id AND s.teams_locked = false)
  );

-- ── 11. Chat: members only, no impersonation ─────────────────
-- Read now requires sign-in (chat is not part of preview mode).
DROP POLICY IF EXISTS "public_read_chat"   ON public.chat_messages;
DROP POLICY IF EXISTS "player_insert_chat" ON public.chat_messages;
DROP POLICY IF EXISTS "authed_read_chat" ON public.chat_messages;
CREATE POLICY "authed_read_chat" ON public.chat_messages
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "player_insert_chat" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (player_id = (SELECT id FROM public.players WHERE auth_id = auth.uid()));

-- ── 12. league_scoring_rules: writes by league owner only ────
DROP POLICY IF EXISTS "admin_manage" ON public.league_scoring_rules;
CREATE POLICY "admin_manage" ON public.league_scoring_rules
  FOR ALL TO authenticated
  USING (public.is_league_owner(league_id))
  WITH CHECK (public.is_league_owner(league_id));

-- ── 13. Defense in depth: anon can never write anything ──────
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON
  public.seasons, public.show_queens, public.scoring_rules, public.players,
  public.team_submissions, public.episode_queen_scores, public.player_episode_scores,
  public.episodes, public.chat_messages, public.league_scoring_rules
FROM anon;
-- Authenticated users never write computed/admin tables directly via
-- non-admin paths (RLS admin policies still gate admins):
REVOKE TRUNCATE ON
  public.seasons, public.show_queens, public.scoring_rules, public.players,
  public.team_submissions, public.episode_queen_scores, public.player_episode_scores,
  public.episodes, public.chat_messages, public.league_scoring_rules
FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.player_episode_scores, public.scoring_rules
FROM authenticated;

-- ============================================================
-- OPTIONAL: reset the DRAG2026 league password.
-- Uncomment, replace PASSWORD_HERE with the new password, run once,
-- then re-comment / discard. (00004 seeded 'CHANGE_ME_PASSWORD'.)
-- ============================================================
-- UPDATE public.leagues
--    SET password_hash = extensions.crypt('PASSWORD_HERE', extensions.gen_salt('bf'))
--  WHERE UPPER(join_code) = 'DRAG2026';
