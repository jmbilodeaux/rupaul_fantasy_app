-- ============================================================
-- 00014_past_seasons.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00004, 00008, 00011 and 00013.
--   season_results : stored final results for imported past seasons
--   player_links   : links a signed-in account to an old player row so
--                    that season shows on their Profile (no merge, no rename)
--   join_league    : for a finished season, links by name instead of merging
--   my_season_history : reads stored results first, then live scores
-- ============================================================

CREATE TABLE IF NOT EXISTS public.season_results (
  league_id   INT  NOT NULL REFERENCES public.leagues(id) ON DELETE CASCADE,
  player_id   UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  points      INT  NOT NULL,
  place       INT  NOT NULL,
  of_players  INT  NOT NULL,
  bonus       INT  NOT NULL DEFAULT 0,
  winner_pick TEXT,
  queens      JSONB NOT NULL DEFAULT '[]'::JSONB,
  PRIMARY KEY (league_id, player_id)
);
ALTER TABLE public.season_results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "season_results_read" ON public.season_results;
CREATE POLICY "season_results_read" ON public.season_results
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.league_members m
                  WHERE m.league_id = season_results.league_id AND m.auth_id = auth.uid()));
REVOKE ALL ON public.season_results FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.season_results FROM authenticated;

CREATE TABLE IF NOT EXISTS public.player_links (
  auth_id    UUID NOT NULL REFERENCES auth.users(id)    ON DELETE CASCADE,
  player_id  UUID NOT NULL UNIQUE REFERENCES public.players(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (auth_id, player_id)
);
ALTER TABLE public.player_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "player_links_read_own" ON public.player_links;
CREATE POLICY "player_links_read_own" ON public.player_links
  FOR SELECT TO authenticated USING (auth_id = auth.uid());
REVOKE ALL ON public.player_links FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.player_links FROM authenticated;

CREATE OR REPLACE FUNCTION public.season_finished(p_season_id INT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  SELECT COALESCE((SELECT s.total_episodes > 0 AND s.aired_episodes >= s.total_episodes
                     FROM public.seasons s WHERE s.id = p_season_id), false);
$$;
REVOKE ALL ON FUNCTION public.season_finished(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.season_finished(INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.past_player_choices(p_league_id INT)
RETURNS TABLE(player_id UUID, display_name TEXT, mine BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.league_members m
                  WHERE m.league_id = p_league_id AND m.auth_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_a_member';
  END IF;
  RETURN QUERY
    SELECT p.id, p.display_name, (pl.auth_id = auth.uid())
      FROM public.players p
      JOIN public.team_submissions ts ON ts.player_id = p.id AND ts.league_id = p_league_id
      LEFT JOIN public.player_links pl ON pl.player_id = p.id
     WHERE p.is_admin = false
       AND (p.auth_id IS NULL OR p.auth_id = auth.uid())
       AND (pl.player_id IS NULL OR pl.auth_id = auth.uid())
     ORDER BY p.display_name;
END; $$;
REVOKE ALL ON FUNCTION public.past_player_choices(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.past_player_choices(INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_past_player(p_league_id INT, p_player_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
DECLARE
  v_season INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.league_members m
                  WHERE m.league_id = p_league_id AND m.auth_id = auth.uid()) THEN
    RAISE EXCEPTION 'not_a_member';
  END IF;
  SELECT l.season_id INTO v_season FROM public.leagues l WHERE l.id = p_league_id;
  IF NOT public.season_finished(v_season) THEN RAISE EXCEPTION 'season_not_finished'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.players p
                   JOIN public.team_submissions ts ON ts.player_id = p.id AND ts.league_id = p_league_id
                  WHERE p.id = p_player_id AND p.is_admin = false AND p.auth_id IS NULL) THEN
    RAISE EXCEPTION 'not_claimable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.player_links pl
              WHERE pl.player_id = p_player_id AND pl.auth_id <> auth.uid()) THEN
    RAISE EXCEPTION 'already_claimed';
  END IF;
  DELETE FROM public.player_links pl
   USING public.team_submissions ts
   WHERE pl.auth_id = auth.uid() AND ts.player_id = pl.player_id AND ts.league_id = p_league_id;
  INSERT INTO public.player_links (auth_id, player_id) VALUES (auth.uid(), p_player_id)
  ON CONFLICT DO NOTHING;
END; $$;
REVOKE ALL ON FUNCTION public.claim_past_player(INT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_past_player(INT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.unlink_past_player(p_player_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  DELETE FROM public.player_links pl
   WHERE pl.player_id = p_player_id
     AND (pl.auth_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.players a WHERE a.auth_id = auth.uid() AND a.is_admin));
END; $$;
REVOKE ALL ON FUNCTION public.unlink_past_player(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unlink_past_player(UUID) TO authenticated;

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
  v_done   BOOLEAN;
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
  v_done := public.season_finished(v_league.season_id);

  IF v_mine IS NOT NULL AND v_done THEN
    SELECT p.real_label, split_part(TRIM(COALESCE(p.real_label, p.display_name)), ' ', 1)
      INTO v_label, v_first
      FROM public.players p WHERE p.id = v_mine;

    IF NOT EXISTS (SELECT 1 FROM public.player_links pl
                    JOIN public.team_submissions ts ON ts.player_id = pl.player_id
                   WHERE pl.auth_id = auth.uid() AND ts.league_id = v_league.id) THEN
      SELECT count(*), (array_agg(p.id))[1] INTO v_n, v_match
        FROM public.players p
       WHERE p.auth_id IS NULL AND p.is_admin = false
         AND LOWER(TRIM(p.display_name)) = LOWER(TRIM(v_label))
         AND NOT EXISTS (SELECT 1 FROM public.player_links x WHERE x.player_id = p.id)
         AND EXISTS (SELECT 1 FROM public.team_submissions ts
                      WHERE ts.player_id = p.id AND ts.league_id = v_league.id);
      IF v_n = 0 THEN
        SELECT count(*), (array_agg(p.id))[1] INTO v_n, v_match
          FROM public.players p
         WHERE p.auth_id IS NULL AND p.is_admin = false
           AND LOWER(TRIM(p.display_name)) = LOWER(v_first)
           AND NOT EXISTS (SELECT 1 FROM public.player_links x WHERE x.player_id = p.id)
           AND EXISTS (SELECT 1 FROM public.team_submissions ts
                        WHERE ts.player_id = p.id AND ts.league_id = v_league.id);
      END IF;
      IF v_n = 1 THEN
        INSERT INTO public.player_links (auth_id, player_id) VALUES (auth.uid(), v_match)
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  ELSIF v_mine IS NOT NULL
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

DROP FUNCTION IF EXISTS public.my_season_history();
CREATE FUNCTION public.my_season_history()
RETURNS TABLE(
  league_id INT, league_name TEXT, season_id INT, season_name TEXT,
  total_episodes INT, aired_episodes INT, points INT, place INT,
  of_players INT, queens JSONB, bonus INT, winner_pick TEXT,
  winner_name TEXT, congeniality_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  WITH mine AS (
    SELECT p.id AS player_id FROM public.players p WHERE p.auth_id = auth.uid()
    UNION
    SELECT pl.player_id FROM public.player_links pl WHERE pl.auth_id = auth.uid()
  ),
  my AS (
    SELECT ts.league_id, ts.season_id, ts.player_id, ts.queen_ids, ts.winner_pick AS pick_id
      FROM public.team_submissions ts
      JOIN mine ON mine.player_id = ts.player_id
      JOIN public.seasons s ON s.id = ts.season_id
     WHERE s.total_episodes > 0 AND s.aired_episodes >= s.total_episodes
  ),
  qpts AS (
    SELECT l.id AS league_id, eqs.queen_id,
           SUM(COALESCE(
                 (SELECT lr.points FROM public.league_scoring_rules lr
                   WHERE lr.league_id = l.id AND lr.code = c.code LIMIT 1),
                 (SELECT sr.points FROM public.scoring_rules sr
                   WHERE sr.code = c.code LIMIT 1),
                 0))::INT AS pts
      FROM public.leagues l
      JOIN public.episode_queen_scores eqs ON eqs.season_id = l.season_id
      CROSS JOIN LATERAL unnest(eqs.codes) AS c(code)
     WHERE l.id IN (SELECT m2.league_id FROM my m2)
     GROUP BY l.id, eqs.queen_id
  ),
  totals AS (
    SELECT ts.league_id, ts.player_id,
           COALESCE(SUM(q.pts), 0)::INT
             + CASE WHEN ts.winner_pick IS NOT NULL AND ts.winner_pick = s.season_winner
                    THEN COALESCE((SELECT lr.points FROM public.league_scoring_rules lr
                                    WHERE lr.league_id = ts.league_id AND lr.code = 'H' LIMIT 1),
                                  (SELECT sr.points FROM public.scoring_rules sr WHERE sr.code = 'H' LIMIT 1), 0)
                    ELSE 0 END AS total
      FROM public.team_submissions ts
      JOIN public.seasons s ON s.id = ts.season_id
      CROSS JOIN LATERAL unnest(ts.queen_ids) AS u(queen_id)
      LEFT JOIN qpts q ON q.league_id = ts.league_id AND q.queen_id = u.queen_id
     WHERE ts.league_id IN (SELECT m3.league_id FROM my m3)
     GROUP BY ts.league_id, ts.player_id, ts.winner_pick, s.season_winner
  )
  SELECT m.league_id, l.name, m.season_id, s.name, s.total_episodes, s.aired_episodes,
         sr.points, sr.place, sr.of_players, sr.queens, sr.bonus, sr.winner_pick,
         (SELECT q.name FROM public.show_queens q WHERE q.id = s.season_winner),
         (SELECT q.name FROM public.show_queens q WHERE q.id = s.miss_congen)
    FROM my m
    JOIN public.season_results sr ON sr.league_id = m.league_id AND sr.player_id = m.player_id
    JOIN public.leagues l ON l.id = m.league_id
    JOIN public.seasons s ON s.id = m.season_id
  UNION ALL
  SELECT m.league_id, l.name, m.season_id, s.name, s.total_episodes, s.aired_episodes,
         mine_t.total,
         1 + (SELECT count(*)::INT FROM totals t2 WHERE t2.league_id = m.league_id AND t2.total > mine_t.total),
         (SELECT count(*)::INT FROM totals t3 WHERE t3.league_id = m.league_id),
         (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', sq.name, 'pts', COALESCE(q.pts, 0), 'bought', false)
                                    ORDER BY COALESCE(q.pts, 0) DESC, sq.name), '[]'::JSONB)
            FROM unnest(m.queen_ids) AS u(queen_id)
            JOIN public.show_queens sq ON sq.id = u.queen_id
            LEFT JOIN qpts q ON q.league_id = m.league_id AND q.queen_id = u.queen_id),
         CASE WHEN m.pick_id IS NOT NULL AND m.pick_id = s.season_winner
              THEN (mine_t.total - COALESCE((SELECT SUM(q.pts) FROM unnest(m.queen_ids) AS u(queen_id)
                                              JOIN qpts q ON q.league_id = m.league_id AND q.queen_id = u.queen_id), 0))::INT
              ELSE 0 END,
         (SELECT q.name FROM public.show_queens q WHERE q.id = m.pick_id),
         (SELECT q.name FROM public.show_queens q WHERE q.id = s.season_winner),
         (SELECT q.name FROM public.show_queens q WHERE q.id = s.miss_congen)
    FROM my m
    JOIN totals mine_t ON mine_t.league_id = m.league_id AND mine_t.player_id = m.player_id
    JOIN public.leagues l ON l.id = m.league_id
    JOIN public.seasons s ON s.id = m.season_id
   WHERE NOT EXISTS (SELECT 1 FROM public.season_results sr
                      WHERE sr.league_id = m.league_id AND sr.player_id = m.player_id)
   ORDER BY 3 DESC;
$$;
REVOKE ALL ON FUNCTION public.my_season_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_season_history() TO authenticated;
