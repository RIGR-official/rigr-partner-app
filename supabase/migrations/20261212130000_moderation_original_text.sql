-- Keep the original blocked message only for Admin/Super Admin review.
alter table public.moderation_events
  add column if not exists original_text text;

drop policy if exists mod_staff on public.moderation_events;
create policy mod_staff on public.moderation_events
  for select using (is_staff(array['admin']));
