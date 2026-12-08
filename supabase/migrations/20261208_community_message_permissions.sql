alter table public.reports add column if not exists room_id text;
alter table public.reports add column if not exists message_body text;
alter table public.reports add column if not exists author_id uuid;
alter table public.reports drop constraint if exists reports_message_id_fkey;

-- Authenticate the reporter and copy the actual target from its room table.
create or replace function public.report_community_message(p_room text, p_message uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  target_table text := case p_room
    when 'general' then 'community_general_messages'
    when 'delhi-ncr' then 'community_delhi_ncr_messages'
    when 'breakdown-support' then 'community_breakdown_support_messages'
    when 'excavator-technical' then 'community_excavator_technical_messages'
  end;
  target_author uuid;
  target_body text;
begin
  if auth.uid() is null or not (is_approved() or is_staff(array['admin'])) then
    raise exception 'Sign in with an approved account to report a message.';
  end if;
  if target_table is null then raise exception 'Unknown community room.'; end if;
  execute format('select author_id, body from public.%I where id = $1 and status = ''ok''', target_table)
    into target_author, target_body using p_message;
  if target_author is null or target_author = auth.uid() then
    raise exception 'Only other members’ visible messages can be reported.';
  end if;
  insert into public.reports (message_id, reporter_id, reason, room_id, author_id, message_body)
  values (p_message, auth.uid(), 'reported', p_room, target_author, target_body);
end $$;
revoke all on function public.report_community_message(text, uuid) from public;
grant execute on function public.report_community_message(text, uuid) to authenticated;

drop policy if exists rep_insert on public.reports;
create policy rep_insert on public.reports for insert with check (
  reporter_id = auth.uid() and is_approved() and message_id is null and room_id is null
  and reason = 'blocked_word_feedback'
);
drop policy if exists rep_admin_delete on public.reports;
create policy rep_admin_delete on public.reports for delete using (is_staff(array['admin']));

do $$
declare target_table text;
begin
  foreach target_table in array array['messages', 'community_general_messages', 'community_delhi_ncr_messages', 'community_breakdown_support_messages', 'community_excavator_technical_messages'] loop
    execute format('drop policy if exists msg_delete_own on public.%I', target_table);
    execute format('create policy msg_delete_own on public.%I for delete using (author_id = auth.uid() or is_staff(array[''admin'']))', target_table);
  end loop;
end $$;
