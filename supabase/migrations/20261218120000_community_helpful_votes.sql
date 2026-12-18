-- Persist Helpful votes beside the message table for each community room.
-- A vote row is the source of truth; one row per user/message prevents duplicates.
-- Permit trusted trigger updates to the count while keeping client edits blocked.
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
  if current_user in ('anon', 'authenticated') then
    new.helpful_count := old.helpful_count;
  end if;
  new.tagged := old.tagged;
  return new;
end $$;

create or replace function public.bump_community_helpful() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  message_table text := tg_argv[0];
  target_id uuid;
  delta integer;
begin
  if message_table not in (
    'community_general_messages', 'community_delhi_ncr_messages',
    'community_breakdown_support_messages', 'community_excavator_technical_messages'
  ) then raise exception 'Unknown community message table'; end if;
  if tg_op = 'INSERT' then target_id := new.message_id; delta := 1;
  else target_id := old.message_id; delta := -1; end if;
  execute format('update public.%I set helpful_count = greatest(0, helpful_count + $1) where id = $2', message_table)
    using delta, target_id;
  return null;
end $$;
revoke all on function public.bump_community_helpful() from public, anon, authenticated;

do $$
declare
  slug text;
  msg text;
  marks text;
begin
  foreach slug in array array['general', 'delhi_ncr', 'breakdown_support', 'excavator_technical'] loop
    msg := 'community_' || slug || '_messages';
    marks := 'community_' || slug || '_helpful_marks';
    execute format('create table if not exists public.%I (
      message_id uuid not null references public.%I(id) on delete cascade,
      user_id uuid not null references public.profiles(id) on delete cascade,
      primary key (message_id, user_id)
    )', marks, msg);
    execute format('alter table public.%I enable row level security', marks);
    execute format('revoke all on public.%I from public, anon, authenticated', marks);
    execute format('grant select, insert, delete on public.%I to authenticated', marks);
    execute format('grant all on public.%I to service_role', marks);
    execute format('drop policy if exists helpful_read on public.%I', marks);
    execute format('create policy helpful_read on public.%I for select to authenticated using (user_id = auth.uid())', marks);
    execute format('drop policy if exists helpful_insert on public.%I', marks);
    execute format('create policy helpful_insert on public.%I for insert to authenticated with check (
      user_id = auth.uid() and public.is_approved()
      and exists (select 1 from public.%I m where m.id = message_id and m.status = ''ok'')
    )', marks, msg);
    execute format('drop policy if exists helpful_delete on public.%I', marks);
    execute format('create policy helpful_delete on public.%I for delete to authenticated using (user_id = auth.uid())', marks);
    execute format('drop trigger if exists helpful_count_trg on public.%I', marks);
    execute format('create trigger helpful_count_trg after insert or delete on public.%I
      for each row execute function public.bump_community_helpful(%L)', marks, msg);
    -- Reconcile any pre-existing rows if this migration is applied again.
    execute format('update public.%I m set helpful_count = (
      select count(*)::integer from public.%I v where v.message_id = m.id
    )', msg, marks);
  end loop;
end $$;
notify pgrst, 'reload schema';

