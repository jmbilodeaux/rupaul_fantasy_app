-- ============================================================
-- 00006_team_picking.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Postgres 15 / Supabase. Requires 00001-00005.
--
-- Rules enforced in the database:
--   * exactly 5 distinct, non-null queens, all from the league's season
--   * winner_pick is required and must be a queen of the season
--     (it may be outside the 5 - existing seed data does this)
--   * one submission per (player, league)
--   * no duplicate (league, sorted 5 queens, winner_pick)
--   * non-admins cannot update/delete a submitted team
--   * non-admins cannot submit once seasons.teams_locked = true
--   * non-admins submit only through submit_team()
-- ============================================================

-- ── 1. Helpers ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sorted_int_array(p_arr INT[])
RETURNS INT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(array_agg(x ORDER BY x), '{}'::INT[]) FROM unnest(p_arr) AS x;
$$;

CREATE OR REPLACE FUNCTION public.caller_is_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.players p
    WHERE p.auth_id = auth.uid() AND p.is_admin = true
  );
$$;

REVOKE ALL ON FUNCTION public.caller_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_is_admin() TO authenticated;

-- ── 2. One submission per (player, league) ───────────────────
CREATE UNIQUE INDEX IF NOT EXISTS team_submissions_player_league_uq
  ON public.team_submissions (player_id, league_id);

-- ── 3. Validation + duplicate trigger ────────────────────────
-- Not a unique index on purpose: the seed data already contains
-- identical teams, which would make index creation fail.
CREATE OR REPLACE FUNCTION public.validate_team_submission()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_sorted INT[];
BEGIN
  IF NEW.queen_ids IS NULL
     OR array_ndims(NEW.queen_ids) IS DISTINCT FROM 1
     OR array_length(NEW.queen_ids, 1) IS DISTINCT FROM 5
     OR EXISTS (SELECT 1 FROM unnest(NEW.queen_ids) AS q WHERE q IS NULL)
     OR (SELECT count(DISTINCT q) FROM unnest(NEW.queen_ids) AS q) <> 5 THEN
    RAISE EXCEPTION 'invalid_queens';
  END IF;

  IF NEW.league_id IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.leagues l
       WHERE l.id = NEW.league_id AND l.season_id = NEW.season_id) THEN
    RAISE EXCEPTION 'invalid_league';
  END IF;

  IF (SELECT count(*) FROM public.show_queens sq
       WHERE sq.season_id = NEW.season_id AND sq.id = ANY (NEW.queen_ids)) <> 5 THEN
    RAISE EXCEPTION 'invalid_queens';
  END IF;

  IF NEW.winner_pick IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.show_queens sq
       WHERE sq.season_id = NEW.season_id AND sq.id = NEW.winner_pick) THEN
    RAISE EXCEPTION 'invalid_winner';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('team_submissions_league_' || NEW.league_id::TEXT));

  v_sorted := public.sorted_int_array(NEW.queen_ids);
  IF EXISTS (
       SELECT 1 FROM public.team_submissions t
       WHERE t.league_id = NEW.league_id
         AND t.id IS DISTINCT FROM NEW.id
         AND t.winner_pick IS NOT DISTINCT FROM NEW.winner_pick
         AND public.sorted_int_array(t.queen_ids) = v_sorted) THEN
    RAISE EXCEPTION 'duplicate_team';
  END IF;

  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_validate_team_submission ON public.team_submissions;
CREATE TRIGGER trg_validate_team_submission
  BEFORE INSERT OR UPDATE OF queen_ids, winner_pick, league_id, season_id
  ON public.team_submissions
  FOR EACH ROW EXECUTE FUNCTION public.validate_team_submission();

-- ── 4. RLS: players cannot write teams directly ──────────────
-- Non-admins go through submit_team(); admins keep full control.
DROP POLICY IF EXISTS "player_submit_team"      ON public.team_submissions;
DROP POLICY IF EXISTS "player_update_own_team"  ON public.team_submissions;
DROP POLICY IF EXISTS "admin_manage_teams"      ON public.team_submissions;
CREATE POLICY "admin_manage_teams" ON public.team_submissions
  FOR ALL TO authenticated
  USING (public.caller_is_admin())
  WITH CHECK (public.caller_is_admin());

-- ── 5. submit_team: atomic, validated, one-shot ──────────────
-- Usage: sb.rpc('submit_team', {p_league_id, p_queen_ids, p_winner_pick}) -> team_submissions.id
-- Errors: not_authenticated, no_player_profile, invalid_league, teams_locked,
--         already_submitted, invalid_queens, invalid_winner, duplicate_team
CREATE OR REPLACE FUNCTION public.submit_team(
  p_league_id INT, p_queen_ids INT[], p_winner_pick INT)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_player UUID;
  v_admin  BOOLEAN;
  v_season INT;
  v_locked BOOLEAN;
  v_id     INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  SELECT id, is_admin INTO v_player, v_admin
    FROM public.players WHERE auth_id = auth.uid();
  IF v_player IS NULL THEN RAISE EXCEPTION 'no_player_profile'; END IF;

  SELECT l.season_id, s.teams_locked INTO v_season, v_locked
    FROM public.leagues l JOIN public.seasons s ON s.id = l.season_id
   WHERE l.id = p_league_id;
  IF v_season IS NULL THEN RAISE EXCEPTION 'invalid_league'; END IF;

  IF v_locked AND NOT v_admin THEN RAISE EXCEPTION 'teams_locked'; END IF;

  IF EXISTS (SELECT 1 FROM public.team_submissions t
              WHERE t.player_id = v_player AND t.league_id = p_league_id) THEN
    RAISE EXCEPTION 'already_submitted';
  END IF;

  INSERT INTO public.team_submissions (player_id, season_id, league_id, queen_ids, winner_pick)
  VALUES (v_player, v_season, p_league_id, p_queen_ids, p_winner_pick)
  RETURNING id INTO v_id;

  RETURN v_id;
END; $$;

REVOKE ALL ON FUNCTION public.submit_team(INT, INT[], INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_team(INT, INT[], INT) TO authenticated;

-- ── 6. Claim flow for seeded players (auth_id IS NULL) ───────
-- Admin rows are never listed or claimable here: otherwise any signed-in
-- user could take over a seeded commissioner. Use the OPTIONAL snippet below.
CREATE OR REPLACE FUNCTION public.unclaimed_players()
RETURNS TABLE(id UUID, display_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT p.id, p.display_name
    FROM public.players p
   WHERE p.auth_id IS NULL AND p.is_admin = false AND auth.uid() IS NOT NULL
   ORDER BY p.display_name;
$$;

CREATE OR REPLACE FUNCTION public.claim_player(p_player_id UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_count INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF EXISTS (SELECT 1 FROM public.players WHERE auth_id = auth.uid()) THEN
    RAISE EXCEPTION 'already_has_profile';
  END IF;

  UPDATE public.players
     SET auth_id = auth.uid()
   WHERE id = p_player_id AND auth_id IS NULL AND is_admin = false;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN RAISE EXCEPTION 'player_unavailable'; END IF;

  RETURN p_player_id;
END; $$;

REVOKE ALL ON FUNCTION public.unclaimed_players() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unclaimed_players() TO authenticated;
REVOKE ALL ON FUNCTION public.claim_player(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_player(UUID) TO authenticated;

-- ============================================================
-- OPTIONAL (owner only): link an existing player row to your auth user
-- and make it admin. Sign in once in the app first so the auth user exists.
-- Replace the placeholders, run once, then discard.
-- ============================================================
-- UPDATE public.players
--    SET auth_id   = (SELECT id FROM auth.users WHERE email = 'YOUR_EMAIL_HERE'),
--        is_admin  = true
--  WHERE display_name = 'YOUR_DISPLAY_NAME_HERE'
--    AND auth_id IS NULL;
--
-- No existing row for you? Create one instead:
-- INSERT INTO public.players (auth_id, display_name, is_admin)
-- SELECT id, 'YOUR_DISPLAY_NAME_HERE', true FROM auth.users WHERE email = 'YOUR_EMAIL_HERE';
