-- ============================================================
-- 00008_membership_and_code_join.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Postgres 15 / Supabase. Requires 00001-00007.
-- Leagues are joined by code only (no password). Co-commissioners are
-- managed in supabase/commissioners.sql, never from the app.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── 1. league_members ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.league_members (
  league_id INT  NOT NULL REFERENCES public.leagues(id)  ON DELETE CASCADE,
  auth_id   UUID NOT NULL REFERENCES auth.users(id)      ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (league_id, auth_id)
);

ALTER TABLE public.league_members ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.league_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.league_members TO authenticated;

DROP POLICY IF EXISTS "read_own_membership" ON public.league_members;
CREATE POLICY "read_own_membership" ON public.league_members
  FOR SELECT TO authenticated
  USING (auth_id = auth.uid());

-- Backfill: existing league owners and players who already have a team.
INSERT INTO public.league_members (league_id, auth_id)
SELECT l.id, p.auth_id
  FROM public.leagues l
  JOIN public.players p ON p.id = l.created_by
 WHERE p.auth_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.league_members (league_id, auth_id)
SELECT DISTINCT ts.league_id, p.auth_id
  FROM public.team_submissions ts
  JOIN public.players p ON p.id = ts.player_id
 WHERE p.auth_id IS NOT NULL AND ts.league_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- ── 2. join_league (code only) ───────────────────────────────
-- Usage: sb.rpc('join_league', {p_join_code})
-- Errors: not_authenticated, invalid_code
CREATE OR REPLACE FUNCTION public.join_league(p_join_code TEXT)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_league public.leagues%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  SELECT l.* INTO v_league FROM public.leagues l
   WHERE UPPER(TRIM(l.join_code)) = UPPER(TRIM(COALESCE(p_join_code, '')));
  IF NOT FOUND THEN
    PERFORM pg_sleep(0.5);
    RAISE EXCEPTION 'invalid_code';
  END IF;

  INSERT INTO public.league_members (league_id, auth_id)
  VALUES (v_league.id, auth.uid())
  ON CONFLICT DO NOTHING;

  RETURN QUERY SELECT v_league.id, v_league.season_id, v_league.name;
END; $$;

REVOKE ALL ON FUNCTION public.join_league(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_league(TEXT) TO authenticated;

-- ── 3. my_leagues ────────────────────────────────────────────
-- Usage: sb.rpc('my_leagues') -> rows ordered by joined_at
CREATE OR REPLACE FUNCTION public.my_leagues()
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT m.league_id, l.season_id, l.name
    FROM public.league_members m
    JOIN public.leagues l ON l.id = m.league_id
   WHERE m.auth_id = auth.uid()
   ORDER BY m.joined_at, m.league_id;
$$;

REVOKE ALL ON FUNCTION public.my_leagues() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_leagues() TO authenticated;

-- ── 4. create_league without a password ──────────────────────
-- Usage: sb.rpc('create_league', {p_name, p_join_code, p_season_id})
-- Errors: not_authenticated, no_player_profile, invalid_name,
--         invalid_code_format, invalid_season, code_taken
DROP FUNCTION IF EXISTS public.create_league(TEXT, TEXT, TEXT, INT);

CREATE OR REPLACE FUNCTION public.create_league(
  p_name TEXT, p_join_code TEXT, p_season_id INT DEFAULT 1)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT, join_code TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_player UUID;
  v_code   TEXT := UPPER(TRIM(COALESCE(p_join_code, '')));
  v_id     INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT p.id INTO v_player FROM public.players p WHERE p.auth_id = auth.uid();
  IF v_player IS NULL THEN RAISE EXCEPTION 'no_player_profile'; END IF;
  IF COALESCE(TRIM(p_name), '') = '' OR char_length(p_name) > 80 THEN
    RAISE EXCEPTION 'invalid_name';
  END IF;
  IF v_code !~ '^[A-Z0-9_-]{4,20}$' THEN RAISE EXCEPTION 'invalid_code_format'; END IF;
  IF p_season_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = p_season_id) THEN
    RAISE EXCEPTION 'invalid_season';
  END IF;

  BEGIN
    INSERT INTO public.leagues (season_id, name, join_code, password_hash, created_by)
    VALUES (p_season_id, TRIM(p_name), v_code,
            extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'),
                             extensions.gen_salt('bf')),
            v_player)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'code_taken';
  END;

  INSERT INTO public.league_members (league_id, auth_id)
  VALUES (v_id, auth.uid())
  ON CONFLICT DO NOTHING;

  RETURN QUERY SELECT v_id, p_season_id, TRIM(p_name), v_code;
END; $$;

REVOKE ALL ON FUNCTION public.create_league(TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_league(TEXT, TEXT, INT) TO authenticated;

-- Password login is gone; the old RPC can no longer succeed anyway.
REVOKE ALL ON FUNCTION public.verify_league_password(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ── 5. league_join_code (owner or admin only) ────────────────
-- Usage: sb.rpc('league_join_code', {p_league_id}) -> text
-- Errors: not_allowed
CREATE OR REPLACE FUNCTION public.league_join_code(p_league_id INT)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_code TEXT;
BEGIN
  IF auth.uid() IS NULL
     OR NOT (public.is_league_owner(p_league_id) OR public.is_admin()) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  SELECT l.join_code INTO v_code FROM public.leagues l WHERE l.id = p_league_id;
  IF v_code IS NULL THEN RAISE EXCEPTION 'not_allowed'; END IF;
  RETURN v_code;
END; $$;

REVOKE ALL ON FUNCTION public.league_join_code(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.league_join_code(INT) TO authenticated;

-- ── 6. Commissioner emails (invisible to clients) ────────────
CREATE TABLE IF NOT EXISTS public.commissioner_emails (
  email TEXT PRIMARY KEY CHECK (email = lower(email) AND position('@' in email) > 1)
);

ALTER TABLE public.commissioner_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.commissioner_emails FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.commissioner_email_normalize()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, extensions AS $$
BEGIN
  NEW.email := lower(trim(NEW.email));
  RETURN NEW;
END; $$;

REVOKE ALL ON FUNCTION public.commissioner_email_normalize() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_commissioner_email_normalize ON public.commissioner_emails;
CREATE TRIGGER trg_commissioner_email_normalize
  BEFORE INSERT OR UPDATE OF email ON public.commissioner_emails
  FOR EACH ROW EXECUTE FUNCTION public.commissioner_email_normalize();

CREATE OR REPLACE FUNCTION public.apply_commissioners()
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_count INT;
BEGIN
  UPDATE public.players p
     SET is_admin = true
    FROM auth.users u
   WHERE u.id = p.auth_id
     AND p.is_admin = false
     AND lower(u.email) IN (SELECT c.email FROM public.commissioner_emails c);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END; $$;

REVOKE ALL ON FUNCTION public.apply_commissioners() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_commissioners() TO service_role;

-- Trigger only touches is_admin, so UPDATE OF auth_id does not re-fire it.
CREATE OR REPLACE FUNCTION public.promote_commissioner_on_link()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
BEGIN
  IF NEW.auth_id IS NOT NULL AND NEW.is_admin = false AND EXISTS (
       SELECT 1
         FROM auth.users u
         JOIN public.commissioner_emails c ON c.email = lower(u.email)
        WHERE u.id = NEW.auth_id) THEN
    UPDATE public.players SET is_admin = true WHERE id = NEW.id;
  END IF;
  RETURN NULL;
END; $$;

REVOKE ALL ON FUNCTION public.promote_commissioner_on_link() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_promote_commissioner_on_link ON public.players;
CREATE TRIGGER trg_promote_commissioner_on_link
  AFTER INSERT OR UPDATE OF auth_id ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.promote_commissioner_on_link();

-- ============================================================
-- CLEANUP (commented): delete a test league by id. Never run for id 1.
-- FKs: league_scoring_rules and league_members cascade; chat_messages,
-- player_episode_scores and team_submissions do NOT, so delete them first.
-- The league's season (if created for the test) is left alone.
-- ============================================================
-- BEGIN;
--   DELETE FROM public.chat_messages          WHERE league_id = 999;
--   DELETE FROM public.player_episode_scores  WHERE league_id = 999;
--   DELETE FROM public.team_submissions       WHERE league_id = 999;
--   DELETE FROM public.leagues                WHERE id = 999;
-- COMMIT;
