-- ============================================================
-- 00003_chat.sql — League Chat
-- ============================================================

CREATE TABLE chat_messages (
  id          SERIAL PRIMARY KEY,
  season_id   INT   REFERENCES seasons(id) ON DELETE CASCADE,
  player_id   UUID  REFERENCES players(id) ON DELETE SET NULL,
  message     TEXT  NOT NULL CHECK (char_length(message) <= 500),
  created_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

-- Everyone can read chat
CREATE POLICY "public_read_chat" ON chat_messages
  FOR SELECT USING (true);

-- Only authenticated players can post
CREATE POLICY "player_insert_chat" ON chat_messages
  FOR INSERT
  WITH CHECK (
    player_id = (SELECT id FROM players WHERE auth_id = auth.uid())
  );

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE chat_messages;
