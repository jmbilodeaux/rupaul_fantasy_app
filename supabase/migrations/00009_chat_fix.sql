-- ============================================================
-- 00009_chat_fix.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00001-00008.
-- Chat is scoped per league: readable and writable only by members of that
-- league, posting only as your own players row, and the table is in the
-- realtime publication with a (league_id, id) index for the 10s poll.
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_league_member(p_league_id INT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.league_members m
     WHERE m.league_id = p_league_id AND m.auth_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_league_member(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_league_member(INT) TO authenticated;

DROP POLICY IF EXISTS "authed_read_chat"   ON public.chat_messages;
DROP POLICY IF EXISTS "member_read_chat"   ON public.chat_messages;
DROP POLICY IF EXISTS "player_insert_chat" ON public.chat_messages;
DROP POLICY IF EXISTS "member_insert_chat" ON public.chat_messages;

CREATE POLICY "member_read_chat" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (public.is_league_member(league_id));

CREATE POLICY "member_insert_chat" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_league_member(league_id)
    AND player_id = (SELECT id FROM public.players WHERE auth_id = auth.uid())
  );

GRANT SELECT, INSERT ON public.chat_messages TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.chat_messages_id_seq TO authenticated;

CREATE INDEX IF NOT EXISTS chat_messages_league_id_idx
  ON public.chat_messages (league_id, id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public' AND tablename = 'chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;
END $$;
