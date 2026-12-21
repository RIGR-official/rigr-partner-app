-- Individual message deletion preserves replies. The thread_id cascade
-- continues to remove all messages when the entire thread is deleted.
create or replace function public.guard_message_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.body is distinct from old.body or new.edited_at is distinct from old.edited_at) then
    raise exception 'Message edits must go through moderation' using errcode = '42501';
  end if;
  if is_staff(array['admin','moderator']) or auth.role() = 'service_role' then return new; end if;
  new.thread_id := old.thread_id;
  -- The foreign-key trigger clears the reference when the parent is deleted.
  if not (pg_trigger_depth() > 1 and current_user not in ('anon', 'authenticated') and new.parent_id is null) then
    new.parent_id := old.parent_id;
  end if;
  new.author_id := old.author_id;
  new.status := old.status;
  new.solved := old.solved;
  if current_user in ('anon', 'authenticated') then
    new.helpful_count := old.helpful_count;
  end if;
  new.tagged := old.tagged;
  return new;
end $$;

do $$
declare
  table_name text;
  message_table regclass;
  parent_column smallint;
  fk record;
begin
  foreach table_name in array array['messages', 'community_general_messages',
    'community_delhi_ncr_messages', 'community_breakdown_support_messages',
    'community_excavator_technical_messages'] loop
    message_table := format('public.%I', table_name)::regclass;
    select attnum into strict parent_column
      from pg_attribute where attrelid = message_table and attname = 'parent_id' and not attisdropped;
    for fk in select conname from pg_constraint
      where contype = 'f' and conrelid = message_table and confrelid = message_table
      and conkey = array[parent_column]
    loop
      execute format('alter table %s drop constraint %I', message_table, fk.conname);
    end loop;
    execute format('alter table %s add foreign key (parent_id) references %s (id) on delete set null',
      message_table, message_table);
  end loop;
end $$;
