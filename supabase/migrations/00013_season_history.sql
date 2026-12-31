-- ============================================================
-- 00013_season_history.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00004 and 00008. Returns the signed-in player's finished
-- seasons (one row per league they played in) for the Profile tab:
-- final points, placement among that league's players, and their team
-- with each queen's points. Scoring mirrors the app: league rule points,
-- else the default rule points.
-- ============================================================

CREATE OR REPLACE FUNCTION public.my_season_history()
RETURNS TABLE(
  league_id INT, league_name TEXT, season_id INT, season_name TEXT,
  total_episodes INT, aired_episodes INT, points INT, place INT,
  of_players INT, queens JSONB)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, extensions AS $$
  WITH my AS (
    SELECT ts.league_id, ts.season_id, ts.player_id, ts.queen_ids
      FROM public.team_submissions ts
      JOIN public.players p ON p.id = ts.player_id
      JOIN public.league_members m ON m.league_id = ts.league_id AND m.auth_id = auth.uid()
      JOIN public.seasons s ON s.id = ts.season_id
     WHERE p.auth_id = auth.uid()
       AND s.total_episodes > 0 AND s.aired_episodes >= s.total_episodes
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
    SELECT ts.league_id, ts.player_id, COALESCE(SUM(q.pts), 0)::INT AS total
      FROM public.team_submissions ts
      CROSS JOIN LATERAL unnest(ts.queen_ids) AS u(queen_id)
      LEFT JOIN qpts q ON q.league_id = ts.league_id AND q.queen_id = u.queen_id
     WHERE ts.league_id IN (SELECT m3.league_id FROM my m3)
     GROUP BY ts.league_id, ts.player_id
  )
  SELECT m.league_id, l.name, m.season_id, s.name, s.total_episodes, s.aired_episodes,
         mine.total,
         1 + (SELECT count(*)::INT FROM totals t2
               WHERE t2.league_id = m.league_id AND t2.total > mine.total),
         (SELECT count(*)::INT FROM totals t3 WHERE t3.league_id = m.league_id),
         (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', sq.name, 'pts', COALESCE(q.pts, 0))
                                    ORDER BY COALESCE(q.pts, 0) DESC, sq.name), '[]'::JSONB)
            FROM unnest(m.queen_ids) AS u(queen_id)
            JOIN public.show_queens sq ON sq.id = u.queen_id
            LEFT JOIN qpts q ON q.league_id = m.league_id AND q.queen_id = u.queen_id)
    FROM my m
    JOIN totals mine ON mine.league_id = m.league_id AND mine.player_id = m.player_id
    JOIN public.leagues l ON l.id = m.league_id
    JOIN public.seasons s ON s.id = m.season_id
   ORDER BY m.season_id DESC;
$$;

REVOKE ALL ON FUNCTION public.my_season_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_season_history() TO authenticated;
