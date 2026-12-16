-- ============================================================
-- 00007_season_setup.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00001-00005. Commissioner season setup RPCs.
-- Per-season scoring rules live in league_scoring_rules (keyed by league_id);
-- a league points at exactly one season (leagues.season_id), so rules follow
-- the league. compute_episode_scores (00005) already reads that table.
-- ============================================================

-- ── 1. Helper: is the caller an app admin? ───────────────────
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.players p
    WHERE p.auth_id = auth.uid() AND p.is_admin = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- ── 2. Internal: validate + write a rules array for a league ──
CREATE OR REPLACE FUNCTION public.write_league_rules(p_league_id INT, p_rules JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_rule  JSONB;
  v_i     INT := 0;
BEGIN
  PERFORM public.write_league_rules_check(p_rules);

  DELETE FROM public.league_scoring_rules WHERE league_id = p_league_id;

  FOR v_rule IN SELECT * FROM jsonb_array_elements(p_rules) LOOP
    v_i := v_i + 1;
    INSERT INTO public.league_scoring_rules
      (league_id, code, points, label, short_label, emoji,
       accumulates, is_seasonal, rule_type, sort_order)
    VALUES (
      p_league_id,
      UPPER(TRIM(v_rule->>'code')),
      (v_rule->>'points')::NUMERIC::INT,
      TRIM(v_rule->>'label'),
      NULLIF(LEFT(TRIM(COALESCE(v_rule->>'short_label', '')), 40), ''),
      NULLIF(LEFT(TRIM(COALESCE(v_rule->>'emoji', '')), 8), ''),
      COALESCE((v_rule->>'accumulates')::BOOLEAN, false),
      COALESCE((v_rule->>'is_seasonal')::BOOLEAN, false),
      'flat',
      v_i
    );
  END LOOP;
END; $$;

REVOKE ALL ON FUNCTION public.write_league_rules(INT, JSONB) FROM PUBLIC, anon, authenticated;

-- ── 3. Internal: validate a queens array -> normalized rows ──
CREATE OR REPLACE FUNCTION public.parse_queens(p_queens JSONB)
RETURNS TABLE(ord INT, qname TEXT, qcolor TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_names TEXT[];
BEGIN
  IF p_queens IS NULL OR jsonb_typeof(p_queens) <> 'array' THEN
    RAISE EXCEPTION 'invalid_queens';
  END IF;
  IF jsonb_array_length(p_queens) < 1 OR jsonb_array_length(p_queens) > 30 THEN
    RAISE EXCEPTION 'invalid_queen_count';
  END IF;

  RETURN QUERY
  SELECT t.ord::INT,
         TRIM(CASE WHEN jsonb_typeof(t.val) = 'string' THEN t.val #>> '{}' ELSE t.val->>'name' END),
         CASE WHEN jsonb_typeof(t.val) = 'object'
                   AND (t.val->>'ui_color') ~ '^#[0-9A-Fa-f]{6}$'
              THEN t.val->>'ui_color' ELSE '#FF1493' END
  FROM jsonb_array_elements(p_queens) WITH ORDINALITY AS t(val, ord);

  SELECT array_agg(LOWER(q.qname)) INTO v_names FROM (
    SELECT TRIM(CASE WHEN jsonb_typeof(t.val) = 'string' THEN t.val #>> '{}' ELSE t.val->>'name' END) AS qname
    FROM jsonb_array_elements(p_queens) AS t(val)
  ) q;
  IF EXISTS (SELECT 1 FROM unnest(v_names) n WHERE n IS NULL OR n = '' OR char_length(n) > 60) THEN
    RAISE EXCEPTION 'invalid_queen_name';
  END IF;
  IF (SELECT count(DISTINCT n) FROM unnest(v_names) n) <> array_length(v_names, 1) THEN
    RAISE EXCEPTION 'duplicate_queen_name';
  END IF;
END; $$;

REVOKE ALL ON FUNCTION public.parse_queens(JSONB) FROM PUBLIC, anon, authenticated;

-- ── 4. create_season ─────────────────────────────────────────
-- p_queens: [{"name":"Athena Dion","ui_color":"#FF6B9D"}, ...] (strings also OK)
-- p_rules : [{"code":"A","points":5,"label":"...","short_label":"...","emoji":"...",
--             "accumulates":false,"is_seasonal":false}, ...]
-- Rules are stored per league; with p_league_id null they are validated but
-- not stored (call set_league_rules later once a league exists).
-- Returns the new season id.
CREATE OR REPLACE FUNCTION public.create_season(
  p_name TEXT, p_total_episodes INT, p_queens JSONB, p_rules JSONB,
  p_league_id INT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_name       TEXT := TRIM(COALESCE(p_name, ''));
  v_prev       public.seasons%ROWTYPE;
  v_new_id     INT;
  v_count      INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not_admin'; END IF;
  IF v_name = '' OR char_length(v_name) > 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF p_total_episodes IS NULL OR p_total_episodes < 1 OR p_total_episodes > 40 THEN
    RAISE EXCEPTION 'invalid_total_episodes';
  END IF;

  SELECT count(*) INTO v_count FROM public.parse_queens(p_queens);
  IF v_count < 3 OR v_count > 30 THEN RAISE EXCEPTION 'invalid_queen_count'; END IF;

  IF p_league_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.leagues l WHERE l.id = p_league_id) THEN
      RAISE EXCEPTION 'invalid_league';
    END IF;
    SELECT s.* INTO v_prev FROM public.seasons s
      JOIN public.leagues l ON l.season_id = s.id WHERE l.id = p_league_id;
  END IF;
  IF v_prev.id IS NULL THEN
    SELECT * INTO v_prev FROM public.seasons ORDER BY id DESC LIMIT 1;
  END IF;

  PERFORM public.write_league_rules_check(p_rules);

  INSERT INTO public.seasons
    (name, short_name, total_episodes, aired_episodes, teams_locked, pot_per_player, pot_split)
  VALUES (
    v_name,
    COALESCE(v_prev.short_name, 'RPDR'),
    p_total_episodes, 0, false,
    COALESCE(v_prev.pot_per_player, 20),
    COALESCE(v_prev.pot_split, '{"first":0.60,"second":0.25,"third":0.15}'::JSONB)
  )
  RETURNING id INTO v_new_id;

  INSERT INTO public.show_queens (season_id, name, sort_order, ui_color)
  SELECT v_new_id, pq.qname, pq.ord, pq.qcolor
  FROM public.parse_queens(p_queens) pq
  ORDER BY pq.ord;

  INSERT INTO public.episodes (season_id, number, title, aired)
  SELECT v_new_id, g, 'Episode ' || g, false
  FROM generate_series(1, p_total_episodes) AS g;

  IF p_league_id IS NOT NULL THEN
    PERFORM public.write_league_rules(p_league_id, p_rules);
    UPDATE public.leagues SET season_id = v_new_id WHERE id = p_league_id;
  END IF;

  RETURN v_new_id;
END; $$;

-- ── 5. Validate-only wrapper (so bad rules fail before any insert) ──
-- Runs the same checks as write_league_rules against a throwaway league id.
CREATE OR REPLACE FUNCTION public.write_league_rules_check(p_rules JSONB)
RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_rule  JSONB;
  v_code  TEXT;
  v_pts   NUMERIC;
  v_label TEXT;
  v_seen  TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF p_rules IS NULL OR jsonb_typeof(p_rules) <> 'array' THEN
    RAISE EXCEPTION 'invalid_rules';
  END IF;
  IF jsonb_array_length(p_rules) < 1 OR jsonb_array_length(p_rules) > 26 THEN
    RAISE EXCEPTION 'invalid_rule_count';
  END IF;
  FOR v_rule IN SELECT * FROM jsonb_array_elements(p_rules) LOOP
    IF jsonb_typeof(v_rule) <> 'object' THEN RAISE EXCEPTION 'invalid_rules'; END IF;
    v_code := UPPER(TRIM(COALESCE(v_rule->>'code', '')));
    IF v_code !~ '^[A-Z]$' THEN RAISE EXCEPTION 'invalid_rule_code'; END IF;
    IF v_code = ANY (v_seen) THEN RAISE EXCEPTION 'duplicate_rule_code'; END IF;
    v_seen := v_seen || v_code;
    BEGIN
      v_pts := (v_rule->>'points')::NUMERIC;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'invalid_rule_points';
    END;
    IF v_pts IS NULL OR v_pts <> trunc(v_pts) OR v_pts < -100 OR v_pts > 100 THEN
      RAISE EXCEPTION 'invalid_rule_points';
    END IF;
    v_label := TRIM(COALESCE(v_rule->>'label', ''));
    IF v_label = '' OR char_length(v_label) > 120 THEN
      RAISE EXCEPTION 'invalid_rule_label';
    END IF;
  END LOOP;
END; $$;

REVOKE ALL ON FUNCTION public.write_league_rules_check(JSONB) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.create_season(TEXT, INT, JSONB, JSONB, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_season(TEXT, INT, JSONB, JSONB, INT) TO authenticated;

-- ── 6. set_league_rules: replace a league's scoring rules ────
CREATE OR REPLACE FUNCTION public.set_league_rules(p_league_id INT, p_rules JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not_admin'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.leagues l WHERE l.id = p_league_id) THEN
    RAISE EXCEPTION 'invalid_league';
  END IF;
  PERFORM public.write_league_rules(p_league_id, p_rules);
END; $$;

REVOKE ALL ON FUNCTION public.set_league_rules(INT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_league_rules(INT, JSONB) TO authenticated;

-- ── 7. update_season: rename / change episode count ──────────
CREATE OR REPLACE FUNCTION public.update_season(
  p_season_id INT, p_name TEXT, p_total_episodes INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_name TEXT := TRIM(COALESCE(p_name, ''));
  v_s    public.seasons%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not_admin'; END IF;
  SELECT * INTO v_s FROM public.seasons WHERE id = p_season_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_season'; END IF;
  IF v_name = '' OR char_length(v_name) > 80 THEN RAISE EXCEPTION 'invalid_name'; END IF;
  IF p_total_episodes IS NULL OR p_total_episodes < GREATEST(1, v_s.aired_episodes)
     OR p_total_episodes > 40 THEN
    RAISE EXCEPTION 'invalid_total_episodes';
  END IF;

  UPDATE public.seasons SET name = v_name, total_episodes = p_total_episodes
   WHERE id = p_season_id;

  DELETE FROM public.episodes
   WHERE season_id = p_season_id AND number > p_total_episodes AND aired = false;
  INSERT INTO public.episodes (season_id, number, title, aired)
  SELECT p_season_id, g, 'Episode ' || g, false
  FROM generate_series(1, p_total_episodes) AS g
  ON CONFLICT (season_id, number) DO NOTHING;
END; $$;

REVOKE ALL ON FUNCTION public.update_season(INT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_season(INT, TEXT, INT) TO authenticated;

-- ── 8. add_season_queens / remove_season_queen ───────────────
CREATE OR REPLACE FUNCTION public.add_season_queens(p_season_id INT, p_queens JSONB)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_start INT;
  v_added INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not_admin'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.seasons s WHERE s.id = p_season_id) THEN
    RAISE EXCEPTION 'invalid_season';
  END IF;
  PERFORM 1 FROM public.parse_queens(p_queens);
  IF EXISTS (
    SELECT 1 FROM public.parse_queens(p_queens) pq
    JOIN public.show_queens sq ON sq.season_id = p_season_id AND LOWER(sq.name) = LOWER(pq.qname)
  ) THEN
    RAISE EXCEPTION 'duplicate_queen_name';
  END IF;
  SELECT COALESCE(MAX(sort_order), 0) INTO v_start
    FROM public.show_queens WHERE season_id = p_season_id;
  INSERT INTO public.show_queens (season_id, name, sort_order, ui_color)
  SELECT p_season_id, pq.qname, v_start + pq.ord, pq.qcolor
  FROM public.parse_queens(p_queens) pq ORDER BY pq.ord;
  GET DIAGNOSTICS v_added = ROW_COUNT;
  RETURN v_added;
END; $$;

REVOKE ALL ON FUNCTION public.add_season_queens(INT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_season_queens(INT, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_season_queen(p_queen_id INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_season INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not_admin'; END IF;
  SELECT season_id INTO v_season FROM public.show_queens WHERE id = p_queen_id;
  IF v_season IS NULL THEN RAISE EXCEPTION 'invalid_queen'; END IF;
  IF (SELECT count(*) FROM public.show_queens WHERE season_id = v_season) <= 3 THEN
    RAISE EXCEPTION 'too_few_queens';
  END IF;
  IF EXISTS (SELECT 1 FROM public.team_submissions ts
              WHERE ts.season_id = v_season
                AND (p_queen_id = ANY (ts.queen_ids) OR ts.winner_pick = p_queen_id))
     OR EXISTS (SELECT 1 FROM public.episode_queen_scores e WHERE e.queen_id = p_queen_id) THEN
    RAISE EXCEPTION 'queen_in_use';
  END IF;
  DELETE FROM public.show_queens WHERE id = p_queen_id;
END; $$;

REVOKE ALL ON FUNCTION public.remove_season_queen(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_season_queen(INT) TO authenticated;

-- ── 9. set_teams_locked ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_teams_locked(p_season_id INT, p_locked BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not_admin'; END IF;
  IF p_locked IS NULL THEN RAISE EXCEPTION 'invalid_locked'; END IF;
  UPDATE public.seasons SET teams_locked = p_locked WHERE id = p_season_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_season'; END IF;
END; $$;

REVOKE ALL ON FUNCTION public.set_teams_locked(INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_teams_locked(INT, BOOLEAN) TO authenticated;
