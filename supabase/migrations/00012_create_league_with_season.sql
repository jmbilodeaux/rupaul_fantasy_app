-- ============================================================
-- 00012_create_league_with_season.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00005-00008. Creates a league together with its own season
-- (cast, episodes, scoring rules) in one step, so anyone can set up a
-- complete league without being an app admin. All-or-nothing: any error
-- rolls the whole thing back.
-- ============================================================

CREATE OR REPLACE FUNCTION public.create_league_with_season(
  p_name TEXT, p_join_code TEXT, p_season_name TEXT, p_total_episodes INT,
  p_queens JSONB, p_rules JSONB)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT, join_code TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_player UUID;
  v_name   TEXT := TRIM(COALESCE(p_name, ''));
  v_code   TEXT := UPPER(TRIM(COALESCE(p_join_code, '')));
  v_sname  TEXT := TRIM(COALESCE(p_season_name, ''));
  v_prev   public.seasons%ROWTYPE;
  v_season INT;
  v_league INT;
  v_count  INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  v_player := public.ensure_player(NULL);
  IF v_player IS NULL THEN RAISE EXCEPTION 'no_player_profile'; END IF;

  IF v_name = '' OR char_length(v_name) > 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF v_code !~ '^[A-Z0-9_-]{4,20}$' THEN RAISE EXCEPTION 'invalid_code_format'; END IF;
  IF EXISTS (SELECT 1 FROM public.leagues l WHERE UPPER(TRIM(l.join_code)) = v_code) THEN
    RAISE EXCEPTION 'code_taken';
  END IF;
  IF v_sname = '' OR char_length(v_sname) > 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF p_total_episodes IS NULL OR p_total_episodes < 1 OR p_total_episodes > 40 THEN
    RAISE EXCEPTION 'invalid_total_episodes';
  END IF;
  SELECT count(*) INTO v_count FROM public.parse_queens(p_queens);
  IF v_count < 3 OR v_count > 30 THEN RAISE EXCEPTION 'invalid_queen_count'; END IF;
  PERFORM public.write_league_rules_check(p_rules);

  SELECT * INTO v_prev FROM public.seasons ORDER BY id DESC LIMIT 1;

  INSERT INTO public.seasons
    (name, short_name, total_episodes, aired_episodes, teams_locked, pot_per_player, pot_split)
  VALUES (
    v_sname,
    COALESCE(v_prev.short_name, 'RPDR'),
    p_total_episodes, 0, false,
    COALESCE(v_prev.pot_per_player, 20),
    COALESCE(v_prev.pot_split, '{"first":0.60,"second":0.25,"third":0.15}'::JSONB)
  )
  RETURNING id INTO v_season;

  INSERT INTO public.show_queens (season_id, name, sort_order, ui_color)
  SELECT v_season, pq.qname, pq.ord, pq.qcolor
    FROM public.parse_queens(p_queens) pq
   ORDER BY pq.ord;

  INSERT INTO public.episodes (season_id, number, title, aired)
  SELECT v_season, g, 'Episode ' || g, false
    FROM generate_series(1, p_total_episodes) AS g;

  INSERT INTO public.leagues (season_id, name, join_code, password_hash, created_by)
  VALUES (v_season, v_name, v_code,
          extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'),
                           extensions.gen_salt('bf')),
          v_player)
  RETURNING id INTO v_league;

  PERFORM public.write_league_rules(v_league, p_rules);

  INSERT INTO public.league_members (league_id, auth_id)
  VALUES (v_league, auth.uid())
  ON CONFLICT DO NOTHING;

  RETURN QUERY SELECT v_league, v_season, v_name, v_code;
END; $$;

REVOKE ALL ON FUNCTION public.create_league_with_season(TEXT, TEXT, TEXT, INT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_league_with_season(TEXT, TEXT, TEXT, INT, JSONB, JSONB) TO authenticated;

-- ── add_episode: extend a season by one episode ──────────────
-- Allowed for app admins and for the creator of a league on that season.
-- Usage: sb.rpc('add_episode', {p_season_id}) -> new total episode count
CREATE OR REPLACE FUNCTION public.add_episode(p_season_id INT)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_total INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT (public.is_admin() OR EXISTS (
        SELECT 1 FROM public.leagues l
          JOIN public.players p ON p.id = l.created_by
         WHERE l.season_id = p_season_id AND p.auth_id = auth.uid())) THEN
    RAISE EXCEPTION 'not_admin';
  END IF;

  SELECT s.total_episodes INTO v_total FROM public.seasons s WHERE s.id = p_season_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_season'; END IF;
  IF v_total >= 40 THEN RAISE EXCEPTION 'invalid_total_episodes'; END IF;

  v_total := v_total + 1;
  UPDATE public.seasons SET total_episodes = v_total WHERE id = p_season_id;
  INSERT INTO public.episodes (season_id, number, title, aired)
  VALUES (p_season_id, v_total, 'Episode ' || v_total, false)
  ON CONFLICT (season_id, number) DO NOTHING;

  RETURN v_total;
END; $$;

REVOKE ALL ON FUNCTION public.add_episode(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_episode(INT) TO authenticated;
