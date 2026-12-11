-- Browser roles can participate in the staff status workflow through existing
-- RLS policies. Message body and edit timestamps belong to the moderated API.
alter table public.moderation_events add column if not exists details jsonb;

create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.body is distinct from old.body or new.edited_at is distinct from old.edited_at) then
    raise exception 'Message edits must go through moderation' using errcode = '42501';
  end if;
  if is_staff(array['admin','moderator']) or auth.role() = 'service_role' then return new; end if;
  new.thread_id := old.thread_id;
  new.parent_id := old.parent_id;
  new.author_id := old.author_id;
  new.status := old.status;
  new.solved := old.solved;
  new.helpful_count := old.helpful_count;
  new.tagged := old.tagged;
  return new;
end $$;

do $$
declare
  message_table text;
begin
  foreach message_table in array array[
    'messages',
    'community_general_messages',
    'community_delhi_ncr_messages',
    'community_breakdown_support_messages',
    'community_excavator_technical_messages'
  ] loop
    if to_regclass(format('public.%I', message_table)) is null then
      continue;
    end if;
    execute format('alter table public.%I add column if not exists edited_at timestamptz', message_table);
    execute format('drop policy if exists msg_update_own on public.%I', message_table);
    execute format('revoke update on public.%I from public, anon, authenticated', message_table);
    execute format('revoke update (body, edited_at) on public.%I from public, anon, authenticated', message_table);
    execute format('grant update (status) on public.%I to authenticated', message_table);
    execute format('grant update on public.%I to service_role', message_table);
    execute format('drop trigger if exists msg_update_guard on public.%I', message_table);
    execute format('create trigger msg_update_guard before update on public.%I for each row execute function public.guard_message_update()', message_table);
  end loop;
end $$;

notify pgrst, 'reload schema';
