-- ============================================================
-- Co-commissioners. Edit the emails below, paste into the Supabase
-- SQL editor, run. Safe to re-run; works before or after they sign up.
-- Requires 00008_membership_and_code_join.sql.
--
-- To remove a commissioner:
--   delete from public.commissioner_emails where email = 'someone@example.com';
--   update public.players set is_admin = false
--    where auth_id = (select id from auth.users where lower(email) = 'someone@example.com');
-- ============================================================

-- ── EDIT HERE: one email per line ────────────────────────────
insert into public.commissioner_emails (email) values
  ('cocommissioner1@example.com'),
  ('cocommissioner2@example.com')
on conflict do nothing;
-- ─────────────────────────────────────────────────────────────

select public.apply_commissioners() as promoted_now;
