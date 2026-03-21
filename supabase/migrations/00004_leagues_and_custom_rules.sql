CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE leagues (
  id            SERIAL PRIMARY KEY,
  season_id     INT  REFERENCES seasons(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  join_code     TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_by    UUID REFERENCES players(id),
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE league_scoring_rules (
  id               SERIAL PRIMARY KEY,
  league_id        INT  REFERENCES leagues(id) ON DELETE CASCADE,
  code             VARCHAR(4) NOT NULL,
  points           INT        NOT NULL,
  label            TEXT       NOT NULL,
  short_label      TEXT,
  emoji            TEXT,
  accumulates      BOOLEAN    NOT NULL DEFAULT false,
  is_seasonal      BOOLEAN    NOT NULL DEFAULT false,
  rule_type        TEXT       NOT NULL DEFAULT 'flat',
  multiplier_of    VARCHAR(4),
  multiplier_factor NUMERIC(5,2),
  sort_order       INT NOT NULL DEFAULT 0,
  UNIQUE(league_id, code)
);

ALTER TABLE scoring_rules ADD COLUMN short_label TEXT;
UPDATE scoring_rules SET short_label = 'Ru Laugh'         WHERE code = 'E';
UPDATE scoring_rules SET short_label = 'Wig/Reveal'       WHERE code = 'C';
UPDATE scoring_rules SET short_label = 'Maxi Win'         WHERE code = 'D';
UPDATE scoring_rules SET short_label = 'Mini Win'         WHERE code = 'A';
UPDATE scoring_rules SET short_label = 'Safe/Lipsync'     WHERE code = 'B';
UPDATE scoring_rules SET short_label = 'Nip Slip'         WHERE code = 'F';
UPDATE scoring_rules SET short_label = 'Feuding'          WHERE code = 'G';
UPDATE scoring_rules SET short_label = 'Picked Winner'    WHERE code = 'H';
UPDATE scoring_rules SET short_label = 'Winner On Team'   WHERE code = 'I';
UPDATE scoring_rules SET short_label = 'Miss Congeniality'WHERE code = 'J';
UPDATE scoring_rules SET short_label = 'Made Finale'      WHERE code = 'K';

ALTER TABLE team_submissions       ADD COLUMN league_id INT REFERENCES leagues(id);
ALTER TABLE chat_messages          ADD COLUMN league_id INT REFERENCES leagues(id);
ALTER TABLE player_episode_scores  ADD COLUMN league_id INT REFERENCES leagues(id);

INSERT INTO leagues (season_id, name, join_code, password_hash)
VALUES (1, 'RPDR Fantasy League', 'DRAG2026',
        extensions.crypt('CHANGE_ME_PASSWORD', extensions.gen_salt('bf')));

UPDATE team_submissions      SET league_id = 1;
UPDATE chat_messages         SET league_id = 1;
UPDATE player_episode_scores SET league_id = 1;

ALTER TABLE team_submissions      ALTER COLUMN league_id SET NOT NULL;
ALTER TABLE chat_messages         ALTER COLUMN league_id SET NOT NULL;
ALTER TABLE player_episode_scores ALTER COLUMN league_id SET NOT NULL;

CREATE OR REPLACE FUNCTION verify_league_password(p_join_code TEXT, p_password TEXT)
RETURNS TABLE(league_id INT, season_id INT, league_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_league leagues%ROWTYPE;
BEGIN
  SELECT * INTO v_league FROM leagues WHERE UPPER(join_code) = UPPER(p_join_code);
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_code'; END IF;
  IF v_league.password_hash != extensions.crypt(p_password, v_league.password_hash)
    THEN RAISE EXCEPTION 'invalid_password'; END IF;
  RETURN QUERY SELECT v_league.id, v_league.season_id, v_league.name;
END; $$;

ALTER TABLE leagues              ENABLE ROW LEVEL SECURITY;
ALTER TABLE league_scoring_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public_read" ON leagues              FOR SELECT USING (true);
CREATE POLICY "public_read" ON league_scoring_rules FOR SELECT USING (true);
CREATE POLICY "admin_manage" ON leagues
  FOR ALL USING (created_by = (SELECT id FROM players WHERE auth_id = auth.uid()));
CREATE POLICY "admin_manage" ON league_scoring_rules
  FOR ALL USING (EXISTS (
    SELECT 1 FROM leagues l WHERE l.id = league_id
      AND l.created_by = (SELECT id FROM players WHERE auth_id = auth.uid())
  ));
