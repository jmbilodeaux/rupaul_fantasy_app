-- ============================================================
-- Season 18 import (league 1 / season 1). Idempotent.
-- Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires migration 00014_past_seasons.sql to have been run first.
-- Loads the full code-level tally for episodes 1-16, marks the season
-- finished (winner Myki Meeks, Miss Congeniality Jane Don't), sets each
-- player's winner pick, and stores final results for the Profile tab.
-- ============================================================
BEGIN;

INSERT INTO public.episode_queen_scores (season_id, episode, queen_id, codes) VALUES
  (1, 1, 1, ARRAY['E','G','B']::TEXT[]),
  (1, 1, 2, ARRAY['G','B']::TEXT[]),
  (1, 1, 3, ARRAY['E','B']::TEXT[]),
  (1, 1, 4, ARRAY['E','B']::TEXT[]),
  (1, 1, 5, ARRAY['B']::TEXT[]),
  (1, 1, 6, ARRAY['B']::TEXT[]),
  (1, 1, 7, ARRAY['E','B']::TEXT[]),
  (1, 1, 8, ARRAY['E','B']::TEXT[]),
  (1, 1, 9, ARRAY['E','A','E']::TEXT[]),
  (1, 1, 11, ARRAY['E','B']::TEXT[]),
  (1, 1, 12, ARRAY['E','B']::TEXT[]),
  (1, 1, 13, ARRAY['D','B']::TEXT[]),
  (1, 1, 14, ARRAY['A','E']::TEXT[]),
  (1, 2, 1, ARRAY['B']::TEXT[]),
  (1, 2, 2, ARRAY['B']::TEXT[]),
  (1, 2, 3, ARRAY['B']::TEXT[]),
  (1, 2, 4, ARRAY['B']::TEXT[]),
  (1, 2, 6, ARRAY['B']::TEXT[]),
  (1, 2, 7, ARRAY['E','E','D']::TEXT[]),
  (1, 2, 8, ARRAY['E','E','B']::TEXT[]),
  (1, 2, 9, ARRAY['E','B']::TEXT[]),
  (1, 2, 10, ARRAY['B']::TEXT[]),
  (1, 2, 11, ARRAY['E','A']::TEXT[]),
  (1, 2, 12, ARRAY['B']::TEXT[]),
  (1, 2, 13, ARRAY['B']::TEXT[]),
  (1, 2, 14, ARRAY['B']::TEXT[]),
  (1, 3, 1, ARRAY['B']::TEXT[]),
  (1, 3, 2, ARRAY['B']::TEXT[]),
  (1, 3, 3, ARRAY['B']::TEXT[]),
  (1, 3, 4, ARRAY['A']::TEXT[]),
  (1, 3, 6, ARRAY['B']::TEXT[]),
  (1, 3, 7, ARRAY['A']::TEXT[]),
  (1, 3, 8, ARRAY['D']::TEXT[]),
  (1, 3, 9, ARRAY['B','E']::TEXT[]),
  (1, 3, 11, ARRAY['B']::TEXT[]),
  (1, 3, 12, ARRAY['B']::TEXT[]),
  (1, 3, 13, ARRAY['B']::TEXT[]),
  (1, 3, 14, ARRAY['B']::TEXT[]),
  (1, 4, 1, ARRAY['E','B','G']::TEXT[]),
  (1, 4, 2, ARRAY['G']::TEXT[]),
  (1, 4, 3, ARRAY['A','E']::TEXT[]),
  (1, 4, 4, ARRAY['B']::TEXT[]),
  (1, 4, 6, ARRAY['B']::TEXT[]),
  (1, 4, 7, ARRAY['A','E']::TEXT[]),
  (1, 4, 8, ARRAY['E','B']::TEXT[]),
  (1, 4, 9, ARRAY['B','E']::TEXT[]),
  (1, 4, 11, ARRAY['B','G']::TEXT[]),
  (1, 4, 12, ARRAY['B']::TEXT[]),
  (1, 4, 13, ARRAY['E','B']::TEXT[]),
  (1, 4, 14, ARRAY['D','E']::TEXT[]),
  (1, 5, 3, ARRAY['C']::TEXT[]),
  (1, 5, 4, ARRAY['B','E','C']::TEXT[]),
  (1, 5, 8, ARRAY['D','E','E','E','E','E','B']::TEXT[]),
  (1, 5, 11, ARRAY['D','C','B']::TEXT[]),
  (1, 5, 13, ARRAY['B','E','E']::TEXT[]),
  (1, 5, 14, ARRAY['B']::TEXT[]),
  (1, 6, 1, ARRAY['D','B','E','E']::TEXT[]),
  (1, 6, 6, ARRAY['B','E']::TEXT[]),
  (1, 6, 7, ARRAY['A','E']::TEXT[]),
  (1, 6, 9, ARRAY['B','E']::TEXT[]),
  (1, 6, 12, ARRAY['B','E','E']::TEXT[]),
  (1, 7, 1, ARRAY['B','E']::TEXT[]),
  (1, 7, 4, ARRAY['A','E']::TEXT[]),
  (1, 7, 6, ARRAY['B']::TEXT[]),
  (1, 7, 7, ARRAY['A','E']::TEXT[]),
  (1, 7, 8, ARRAY['B','E','E','E','E']::TEXT[]),
  (1, 7, 9, ARRAY['B','E']::TEXT[]),
  (1, 7, 11, ARRAY['B']::TEXT[]),
  (1, 7, 12, ARRAY['D','E']::TEXT[]),
  (1, 7, 13, ARRAY['B','E']::TEXT[]),
  (1, 8, 1, ARRAY['B','E','E','E']::TEXT[]),
  (1, 8, 4, ARRAY['B','E','E']::TEXT[]),
  (1, 8, 6, ARRAY['B','E','E','E','E','E']::TEXT[]),
  (1, 8, 7, ARRAY['A','E','E','E','E']::TEXT[]),
  (1, 8, 8, ARRAY['B','E']::TEXT[]),
  (1, 8, 9, ARRAY['B','E']::TEXT[]),
  (1, 8, 11, ARRAY['E']::TEXT[]),
  (1, 8, 12, ARRAY['A','E','E','E','E','E','E','E','E']::TEXT[]),
  (1, 8, 13, ARRAY['D','E','E','E','E','E']::TEXT[]),
  (1, 9, 4, ARRAY['B','E','E']::TEXT[]),
  (1, 9, 6, ARRAY['A','B','C']::TEXT[]),
  (1, 9, 7, ARRAY['D','E','E','E','E','E']::TEXT[]),
  (1, 9, 8, ARRAY['B','E']::TEXT[]),
  (1, 9, 9, ARRAY['A','B','E']::TEXT[]),
  (1, 9, 12, ARRAY['A','E','C']::TEXT[]),
  (1, 9, 13, ARRAY['B','C']::TEXT[]),
  (1, 10, 4, ARRAY['B','E']::TEXT[]),
  (1, 10, 6, ARRAY['B','E','E']::TEXT[]),
  (1, 10, 7, ARRAY['D','B','E','E','E']::TEXT[]),
  (1, 10, 8, ARRAY['B','E','E']::TEXT[]),
  (1, 10, 9, ARRAY['A','E']::TEXT[]),
  (1, 10, 12, ARRAY['A','B','E']::TEXT[]),
  (1, 10, 13, ARRAY['B','E','E']::TEXT[]),
  (1, 11, 4, ARRAY['D','E','E','E','E','E']::TEXT[]),
  (1, 11, 6, ARRAY['B','E','E','E','E']::TEXT[]),
  (1, 11, 7, ARRAY['A','E']::TEXT[]),
  (1, 11, 8, ARRAY['B','F']::TEXT[]),
  (1, 11, 9, ARRAY['E','E']::TEXT[]),
  (1, 11, 12, ARRAY['A','A','E','E','E','E','E','E']::TEXT[]),
  (1, 11, 13, ARRAY['B','E','E']::TEXT[]),
  (1, 12, 4, ARRAY['A']::TEXT[]),
  (1, 12, 6, ARRAY['A','E']::TEXT[]),
  (1, 12, 7, ARRAY['B']::TEXT[]),
  (1, 12, 8, ARRAY['A','E']::TEXT[]),
  (1, 12, 12, ARRAY['D']::TEXT[]),
  (1, 12, 13, ARRAY['B','E']::TEXT[]),
  (1, 13, 4, ARRAY['B','E','C']::TEXT[]),
  (1, 13, 7, ARRAY['E','E','E','C']::TEXT[]),
  (1, 13, 8, ARRAY['B','C']::TEXT[]),
  (1, 13, 12, ARRAY['D','E','C']::TEXT[]),
  (1, 13, 13, ARRAY['E','E','C']::TEXT[]),
  (1, 14, 4, ARRAY['D','K']::TEXT[]),
  (1, 14, 8, ARRAY['C','E','E','E']::TEXT[]),
  (1, 14, 12, ARRAY['D','E','K']::TEXT[]),
  (1, 14, 13, ARRAY['B','E','E','K']::TEXT[]),
  (1, 15, 1, ARRAY['C']::TEXT[]),
  (1, 15, 3, ARRAY['C','F','G','B']::TEXT[]),
  (1, 15, 5, ARRAY['C','C']::TEXT[]),
  (1, 15, 6, ARRAY['E']::TEXT[]),
  (1, 15, 7, ARRAY['E','G','E','B']::TEXT[]),
  (1, 15, 8, ARRAY['C','E','E','E','E','E','B','D']::TEXT[]),
  (1, 15, 9, ARRAY['B']::TEXT[]),
  (1, 15, 11, ARRAY['C','C','B','B','A']::TEXT[]),
  (1, 15, 14, ARRAY['B']::TEXT[]),
  (1, 16, 4, ARRAY['E','E','E','E','C']::TEXT[]),
  (1, 16, 7, ARRAY['J']::TEXT[]),
  (1, 16, 12, ARRAY['E','E','E','E','I']::TEXT[]),
  (1, 16, 13, ARRAY['E','A','C']::TEXT[])
ON CONFLICT (season_id, episode, queen_id) DO UPDATE SET codes = EXCLUDED.codes;

UPDATE public.episodes SET aired = true WHERE season_id = 1;
UPDATE public.seasons SET aired_episodes = 16, teams_locked = true, season_winner = 12, miss_congen = 7 WHERE id = 1;

UPDATE public.team_submissions SET winner_pick = 12 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000007';
UPDATE public.team_submissions SET winner_pick = 8 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000010';
UPDATE public.team_submissions SET winner_pick = 8 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000002';
UPDATE public.team_submissions SET winner_pick = 13 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000005';
UPDATE public.team_submissions SET winner_pick = 10 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000015';
UPDATE public.team_submissions SET winner_pick = 2 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000018';
UPDATE public.team_submissions SET winner_pick = 12 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000001';
UPDATE public.team_submissions SET winner_pick = 1 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000004';
UPDATE public.team_submissions SET winner_pick = 10 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000012';
UPDATE public.team_submissions SET winner_pick = 14 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000016';
UPDATE public.team_submissions SET winner_pick = 8 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000011';
UPDATE public.team_submissions SET winner_pick = 10 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000019';
UPDATE public.team_submissions SET winner_pick = 9 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000008';
UPDATE public.team_submissions SET winner_pick = 8 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000014';
UPDATE public.team_submissions SET winner_pick = 12 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000009';
UPDATE public.team_submissions SET winner_pick = 12 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000017';
UPDATE public.team_submissions SET winner_pick = 13 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000003';
UPDATE public.team_submissions SET winner_pick = 9 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000020';
UPDATE public.team_submissions SET winner_pick = 9 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000013';
UPDATE public.team_submissions SET winner_pick = 12 WHERE league_id = 1 AND player_id = '00000000-0000-0000-0000-000000000006';

INSERT INTO public.season_results (league_id, player_id, points, place, of_players, bonus, winner_pick, queens) VALUES
  (1, '00000000-0000-0000-0000-000000000007', 602, 1, 20, 50, 'Myki Meeks', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Darlene Mitchell", "pts": 103, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Jane Don''t", "pts": 78, "bought": true}, {"name": "DD Fuego", "pts": 7, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000010', 453, 6, 20, 0, 'Juicy Love Dion', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Mia Starr", "pts": 16, "bought": true}, {"name": "Mandy Mango", "pts": 3, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000002', 579, 3, 20, 0, 'Juicy Love Dion', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Darlene Mitchell", "pts": 103, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Jane Don''t", "pts": 83, "bought": true}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000005', 418, 9, 20, 0, 'Nini Coco', '[{"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Darlene Mitchell", "pts": 103, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000015', 351, 13, 20, 0, 'Mandy Mango', '[{"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Jane Don''t", "pts": 83, "bought": true}, {"name": "Mia Starr", "pts": 49, "bought": false}, {"name": "Athena Dion", "pts": 8, "bought": true}, {"name": "DD Fuego", "pts": 7, "bought": false}, {"name": "Mandy Mango", "pts": 3, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000018', 265, 18, 20, 0, 'Briar Blush', '[{"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Discord Addams", "pts": 56, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}, {"name": "Briar Blush", "pts": 7, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000001', 587, 2, 20, 50, 'Myki Meeks', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000004', 364, 12, 20, 0, 'Athena Dion', '[{"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Discord Addams", "pts": 56, "bought": false}, {"name": "Mia Starr", "pts": 49, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000012', 420, 8, 20, 0, 'Mandy Mango', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Jane Don''t", "pts": 83, "bought": true}, {"name": "Athena Dion", "pts": 39, "bought": false}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}, {"name": "Mandy Mango", "pts": 3, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000016', 246, 19, 20, 0, 'Vita VonTesse Starr', '[{"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Mia Starr", "pts": 49, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}, {"name": "DD Fuego", "pts": 7, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000011', 298, 16, 20, 0, 'Juicy Love Dion', '[{"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}, {"name": "DD Fuego", "pts": 7, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000019', 276, 17, 20, 0, 'Mandy Mango', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}, {"name": "Mandy Mango", "pts": 3, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000008', 340, 15, 20, 0, 'Kenya Pleaser', '[{"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Juicy Love Dion", "pts": 50, "bought": true}, {"name": "Mia Starr", "pts": 49, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000014', 351, 13, 20, 0, 'Juicy Love Dion', '[{"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Darlene Mitchell", "pts": 76, "bought": true}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}, {"name": "Mandy Mango", "pts": 3, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000009', 424, 7, 20, 50, 'Myki Meeks', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Mia Starr", "pts": 49, "bought": false}, {"name": "Athena Dion", "pts": 39, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000017', 413, 10, 20, 50, 'Myki Meeks', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}, {"name": "Briar Blush", "pts": 7, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000003', 579, 3, 20, 0, 'Nini Coco', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Darlene Mitchell", "pts": 103, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Jane Don''t", "pts": 83, "bought": true}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000020', 184, 20, 20, 0, 'Kenya Pleaser', '[{"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}, {"name": "DD Fuego", "pts": 7, "bought": false}, {"name": "Mandy Mango", "pts": 3, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000013', 389, 11, 20, 0, 'Kenya Pleaser', '[{"name": "Darlene Mitchell", "pts": 103, "bought": false}, {"name": "Nini Coco", "pts": 103, "bought": false}, {"name": "Jane Don''t", "pts": 83, "bought": true}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Vita VonTesse Starr", "pts": 29, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}]'::JSONB),
  (1, '00000000-0000-0000-0000-000000000006', 504, 5, 20, 50, 'Myki Meeks', '[{"name": "Myki Meeks", "pts": 163, "bought": false}, {"name": "Jane Don''t", "pts": 122, "bought": false}, {"name": "Juicy Love Dion", "pts": 98, "bought": false}, {"name": "Kenya Pleaser", "pts": 51, "bought": false}, {"name": "Ciara Myst", "pts": 20, "bought": false}]'::JSONB)
ON CONFLICT (league_id, player_id) DO UPDATE SET points = EXCLUDED.points, place = EXCLUDED.place, of_players = EXCLUDED.of_players, bonus = EXCLUDED.bonus, winner_pick = EXCLUDED.winner_pick, queens = EXCLUDED.queens;

COMMIT;

-- Check: expect 20 rows, Mikayla first at 602, every row has queens.
SELECT p.display_name, r.points, r.place, jsonb_array_length(r.queens) AS queens
  FROM public.season_results r JOIN public.players p ON p.id = r.player_id
 WHERE r.league_id = 1 ORDER BY r.place, p.display_name;
