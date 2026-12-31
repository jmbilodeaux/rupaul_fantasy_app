-- ============================================================
-- 00015_stickers.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00003 and 00009.
--   my_stickers          : each person's personal sticker tray (private to them)
--   chat_messages.sticker: a sent sticker travels with its message so every
--                          league member can see it
-- ============================================================

CREATE TABLE IF NOT EXISTS public.my_stickers (
  id         BIGSERIAL PRIMARY KEY,
  auth_id    UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL CHECK (data ~ '^data:image/(webp|png);base64,[A-Za-z0-9+/=]+$' AND char_length(data) <= 100000),
  fav        BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.my_stickers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.my_stickers FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.my_stickers TO authenticated;
GRANT UPDATE (fav) ON public.my_stickers TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.my_stickers_id_seq TO authenticated;

DROP POLICY IF EXISTS "own_stickers_select" ON public.my_stickers;
DROP POLICY IF EXISTS "own_stickers_insert" ON public.my_stickers;
DROP POLICY IF EXISTS "own_stickers_update" ON public.my_stickers;
DROP POLICY IF EXISTS "own_stickers_delete" ON public.my_stickers;
CREATE POLICY "own_stickers_select" ON public.my_stickers FOR SELECT TO authenticated USING (auth_id = auth.uid());
CREATE POLICY "own_stickers_insert" ON public.my_stickers FOR INSERT TO authenticated WITH CHECK (auth_id = auth.uid());
CREATE POLICY "own_stickers_update" ON public.my_stickers FOR UPDATE TO authenticated USING (auth_id = auth.uid()) WITH CHECK (auth_id = auth.uid());
CREATE POLICY "own_stickers_delete" ON public.my_stickers FOR DELETE TO authenticated USING (auth_id = auth.uid());

CREATE INDEX IF NOT EXISTS my_stickers_auth_idx ON public.my_stickers (auth_id, id);

CREATE OR REPLACE FUNCTION public.my_stickers_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM public.my_stickers s WHERE s.auth_id = NEW.auth_id) >= 50 THEN
    RAISE EXCEPTION 'sticker_limit';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS my_stickers_limit_trg ON public.my_stickers;
CREATE TRIGGER my_stickers_limit_trg BEFORE INSERT ON public.my_stickers
  FOR EACH ROW EXECUTE FUNCTION public.my_stickers_limit();

ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS sticker TEXT;
ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_sticker_check;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_sticker_check
  CHECK (sticker IS NULL OR (sticker ~ '^data:image/(webp|png);base64,[A-Za-z0-9+/=]+$' AND char_length(sticker) <= 100000));
