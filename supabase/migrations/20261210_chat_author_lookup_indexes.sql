-- Speed up the chat moderation query that loads each author's recent messages.
-- Safe to rerun; these indexes are also included in schema.sql for fresh projects.
create index if not exists idx_messages_author_created
  on public.messages (author_id, created_at desc);

do $$
declare
  messages_table text;
begin
  foreach messages_table in array array[
    'community_general_messages',
    'community_delhi_ncr_messages',
    'community_breakdown_support_messages',
    'community_excavator_technical_messages'
  ] loop
    if to_regclass(format('public.%I', messages_table)) is not null then
      execute format(
        'create index if not exists %I on public.%I (author_id, created_at desc)',
        left('idx_' || messages_table || '_author_created', 63),
        messages_table
      );
    end if;
  end loop;
end $$;
