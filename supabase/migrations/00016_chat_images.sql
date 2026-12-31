-- ============================================================
-- 00016_chat_images.sql
-- Idempotent. Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Requires 00003 and 00009. Lets a chat message carry a photo or meme.
-- The image travels with the message as a small data URL (about 100 KB max).
-- ============================================================

ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS image TEXT;
ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_image_check;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_image_check
  CHECK (image IS NULL OR (image ~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$' AND char_length(image) <= 140000));
