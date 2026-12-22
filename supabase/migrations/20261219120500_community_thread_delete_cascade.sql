-- Match the fresh-install schema on existing projects. Deleting a thread
-- removes its messages in the same transaction under the existing thread RLS.
do $$
declare
  prefix text;
  thread_table regclass;
  message_table regclass;
  thread_id_column smallint;
  fk record;
  has_cascade boolean;
begin
  foreach prefix in array array['', 'community_general_', 'community_delhi_ncr_',
    'community_breakdown_support_', 'community_excavator_technical_'] loop
    thread_table := format('public.%I', prefix || 'threads')::regclass;
    message_table := format('public.%I', prefix || 'messages')::regclass;
    select attnum into strict thread_id_column
      from pg_attribute where attrelid = message_table and attname = 'thread_id' and not attisdropped;
    has_cascade := false;
    for fk in select conname, confdeltype from pg_constraint
      where contype = 'f' and conrelid = message_table and confrelid = thread_table
      and conkey = array[thread_id_column]
    loop
      if fk.confdeltype = 'c' then
        has_cascade := true;
      else
        execute format('alter table %s drop constraint %I', message_table, fk.conname);
      end if;
    end loop;
    if not has_cascade then
      execute format('alter table %s add foreign key (thread_id) references %s (id) on delete cascade',
        message_table, thread_table);
    end if;
  end loop;
end $$;
