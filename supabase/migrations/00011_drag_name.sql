-- ============================================================
-- 00011_drag_name.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00005-00008. Replaces the functions from 00010, so it can be
-- run whether or not 00010 was run.
--   display_name = the name shown in the league (drag name, else "First L.")
--   drag_name    = optional drag name
--   real_label   = "First L." (first name and last initial only)
-- Full last names stay in the user's own auth metadata, not in players.
-- ============================================================

ALTER TABLE public.players ADD COLUMN IF NOT EXISTS drag_name  TEXT;
ALTER TABLE public.players ADD COLUMN IF NOT EXISTS real_label TEXT;

GRANT UPDATE (display_name, drag_name, real_label) ON public.players TO authenticated;

UPDATE public.players p
   SET real_label   = TRIM(u.raw_user_meta_data ->> 'first_name') || ' ' ||
                      UPPER(LEFT(TRIM(u.raw_user_meta_data ->> 'last_name'), 1)) || '.',
       display_name = CASE
         WHEN p.display_name = TRIM(u.raw_user_meta_data ->> 'first_name') || ' ' ||
                               TRIM(u.raw_user_meta_data ->> 'last_name')
         THEN TRIM(u.raw_user_meta_data ->> 'first_name') || ' ' ||
              UPPER(LEFT(TRIM(u.raw_user_meta_data ->> 'last_name'), 1)) || '.'
         ELSE p.display_name END
  FROM auth.users u
 WHERE u.id = p.auth_id
   AND p.real_label IS NULL
   AND COALESCE(TRIM(u.raw_user_meta_data ->> 'first_name'), '') <> ''
   AND COALESCE(TRIM(u.raw_user_meta_data ->> 'last_name'), '') <> '';

CREATE OR REPLACE FUNCTION public.ensure_my_player()
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_id    UUID;
  v_first TEXT;
  v_last  TEXT;
  v_name  TEXT;
  v_label TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT p.id INTO v_id FROM public.players p WHERE p.auth_id = auth.uid();
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  SELECT NULLIF(TRIM(u.raw_user_meta_data ->> 'first_name'), ''),
         NULLIF(TRIM(u.raw_user_meta_data ->> 'last_name'), ''),
         NULLIF(TRIM(u.raw_user_meta_data ->> 'display_name'), '')
    INTO v_first, v_last, v_name
    FROM auth.users u WHERE u.id = auth.uid();

  IF v_first IS NOT NULL AND v_last IS NOT NULL THEN
    v_label := LEFT(v_first || ' ' || UPPER(LEFT(v_last, 1)) || '.', 40);
    v_name := v_label;
  ELSIF v_name IS NULL THEN
    RETURN NULL;
  END IF;

  BEGIN
    INSERT INTO public.players (auth_id, display_name, real_label, is_admin)
    VALUES (auth.uid(), LEFT(v_name, 40), v_label, false)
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
  v_first  TEXT;
  v_label  TEXT;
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
    SELECT p.real_label, split_part(TRIM(COALESCE(p.real_label, p.display_name)), ' ', 1)
      INTO v_label, v_first
      FROM public.players p WHERE p.id = v_mine;

    SELECT count(*), (array_agg(p.id))[1] INTO v_n, v_match
      FROM public.players p
     WHERE p.auth_id IS NULL AND p.is_admin = false
       AND LOWER(TRIM(p.display_name)) = LOWER(TRIM(v_label))
       AND EXISTS (SELECT 1 FROM public.team_submissions ts
                    WHERE ts.player_id = p.id AND ts.league_id = v_league.id);
    IF v_n = 0 THEN
      SELECT count(*), (array_agg(p.id))[1] INTO v_n, v_match
        FROM public.players p
       WHERE p.auth_id IS NULL AND p.is_admin = false
         AND LOWER(TRIM(p.display_name)) = LOWER(v_first)
         AND EXISTS (SELECT 1 FROM public.team_submissions ts
                      WHERE ts.player_id = p.id AND ts.league_id = v_league.id);
    END IF;
    IF v_n = 1 THEN
      BEGIN
        DELETE FROM public.players WHERE id = v_mine;
        UPDATE public.players
           SET auth_id = auth.uid(), real_label = COALESCE(real_label, v_label)
         WHERE id = v_match AND auth_id IS NULL;
      EXCEPTION WHEN foreign_key_violation THEN
        NULL;
      END;
    END IF;
  END IF;

  RETURN QUERY SELECT v_league.id, v_league.season_id, v_league.name;
END; $$;

REVOKE ALL ON FUNCTION public.join_league(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_league(TEXT) TO authenticated;
