-- ============================================================
-- 00010_signup_name.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00005-00008. The sign-up name is stored by the app in the
-- auth user's metadata (display_name); these functions turn it into a
-- players row and link it to an existing unclaimed player of the same
-- full name, or just the first name when the existing player has no last
-- name, when the user joins a league that already has that player.
-- ============================================================

CREATE OR REPLACE FUNCTION public.ensure_my_player()
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_id   UUID;
  v_name TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT p.id INTO v_id FROM public.players p WHERE p.auth_id = auth.uid();
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  SELECT NULLIF(TRIM(u.raw_user_meta_data ->> 'display_name'), '') INTO v_name
    FROM auth.users u WHERE u.id = auth.uid();
  IF v_name IS NULL THEN RETURN NULL; END IF;

  BEGIN
    INSERT INTO public.players (auth_id, display_name, is_admin)
    VALUES (auth.uid(), LEFT(v_name, 40), false)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    SELECT p.id INTO v_id FROM public.players p WHERE p.auth_id = auth.uid();
  END;
  RETURN v_id;
END; $$;

REVOKE ALL ON FUNCTION public.ensure_my_player() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_my_player() TO authenticated;

CREATE OR REPLACE FUNCTION public.join_league(p_join_code TEXT)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_league public.leagues%ROWTYPE;
  v_mine   UUID;
  v_name   TEXT;
  v_n      INT;
  v_match  UUID;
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

  v_mine := public.ensure_my_player();
  IF v_mine IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.team_submissions ts WHERE ts.player_id = v_mine)
     AND NOT EXISTS (SELECT 1 FROM public.leagues l2 WHERE l2.created_by = v_mine)
     AND NOT EXISTS (SELECT 1 FROM public.chat_messages cm WHERE cm.player_id = v_mine) THEN
    SELECT p.display_name INTO v_name FROM public.players p WHERE p.id = v_mine;
    SELECT count(*), (array_agg(p.id))[1] INTO v_n, v_match
      FROM public.players p
     WHERE p.auth_id IS NULL AND p.is_admin = false
       AND LOWER(TRIM(p.display_name)) = LOWER(TRIM(v_name))
       AND EXISTS (SELECT 1 FROM public.team_submissions ts
                    WHERE ts.player_id = p.id AND ts.league_id = v_league.id);
    IF v_n = 0 THEN
      SELECT count(*), (array_agg(p.id))[1] INTO v_n, v_match
        FROM public.players p
       WHERE p.auth_id IS NULL AND p.is_admin = false
         AND LOWER(TRIM(p.display_name)) = LOWER(split_part(TRIM(v_name), ' ', 1))
         AND EXISTS (SELECT 1 FROM public.team_submissions ts
                      WHERE ts.player_id = p.id AND ts.league_id = v_league.id);
    END IF;
    IF v_n = 1 THEN
      BEGIN
        DELETE FROM public.players WHERE id = v_mine;
        UPDATE public.players SET auth_id = auth.uid() WHERE id = v_match AND auth_id IS NULL;
      EXCEPTION WHEN foreign_key_violation THEN
        NULL;
      END;
    END IF;
  END IF;

  RETURN QUERY SELECT v_league.id, v_league.season_id, v_league.name;
END; $$;

REVOKE ALL ON FUNCTION public.join_league(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_league(TEXT) TO authenticated;
