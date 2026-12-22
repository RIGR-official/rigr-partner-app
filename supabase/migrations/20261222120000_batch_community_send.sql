-- Batch live eligibility and all data used by community moderation.
-- These functions are only callable by the server's service role.
create or replace function public.rigr_chat_send_context(p_user uuid, p_session uuid, p_input jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  room_id text := coalesce(p_input->>'room', '');
  thread_id uuid := (p_input->>'thread')::uuid;
  parent_id uuid := (p_input->>'parent')::uuid;
  channel_name text := p_input->>'channel';
  title text := coalesce(p_input->>'title', '');
  table_prefix text := case room_id
    when 'general' then 'community_general_'
    when 'delhi-ncr' then 'community_delhi_ncr_'
    when 'breakdown-support' then 'community_breakdown_support_'
    when 'excavator-technical' then 'community_excavator_technical_'
    else ''
  end;
  thread_row jsonb;
  parent_row jsonb;
  ancestor jsonb;
  depth int := 0;
  held boolean := false;
  recent jsonb := '[]'::jsonb;
  flags int;
  mentions uuid[];
  tagged uuid[];
begin
  if not coalesce(public.rigr_session_deadline(p_user, p_session) > clock_timestamp(), false) then
    return jsonb_build_object('error', 'session');
  end if;
  if not exists (
    select from public.profiles p where p.id = p_user and p.status = 'approved' and p.alias_id is not null
  ) then
    return jsonb_build_object('error', 'account');
  end if;
  if exists (
    select from public.post_log l where l.user_id = p_user and l.at >= statement_timestamp() - interval '24 hours'
    offset 149 limit 1
  ) then
    return jsonb_build_object('error', 'quota');
  end if;

  if channel_name is not null then
    if room_id <> 'general' or channel_name not in ('Exclavator', 'Jcb', 'Hdd') or thread_id is not null or parent_id is not null or title <> '' then
      return jsonb_build_object('error', 'thread');
    end if;
    execute format('select to_jsonb(t) from (
      select id, room_id, author_id, replies_locked, status from public.%I
      where room_id = $1 and title = $2 and status = ''ok'' order by created_at, id limit 1
    ) t', table_prefix || 'threads') into thread_row using room_id, channel_name;
    thread_id := (thread_row->>'id')::uuid;
  elsif title <> '' then
    if thread_id is not null or parent_id is not null or not exists (select from public.rooms r where r.id = room_id) then
      return jsonb_build_object('error', 'room');
    end if;
  else
    execute format('select to_jsonb(t) from (
      select id, room_id, author_id, replies_locked, status from public.%I where id = $1
    ) t', table_prefix || 'threads') into thread_row using thread_id;
    if thread_row is null or thread_row->>'status' <> 'ok' or (room_id <> '' and room_id <> thread_row->>'room_id') then
      return jsonb_build_object('error', 'thread');
    end if;
    room_id := thread_row->>'room_id';
  end if;
  if (thread_row->>'replies_locked')::boolean then
    return jsonb_build_object('error', 'locked');
  end if;

  if parent_id is not null then
    execute format('select to_jsonb(m) from (
      select id, parent_id, author_id, status, body from public.%I where id = $1 and thread_id = $2
    ) m', table_prefix || 'messages') into parent_row using parent_id, thread_id;
    if parent_row is null or not (
      parent_row->>'status' = 'ok' or (parent_row->>'status' = 'held' and (parent_row->>'author_id')::uuid = p_user)
    ) then
      return jsonb_build_object('error', 'parent');
    end if;
    ancestor := parent_row;
    held := ancestor->>'status' = 'held';
    while ancestor->>'parent_id' is not null loop
      depth := depth + 1;
      if depth >= 3 then
        return jsonb_build_object('error', 'depth');
      end if;
      execute format('select to_jsonb(m) from (
        select parent_id, status from public.%I where id = $1 and thread_id = $2
      ) m', table_prefix || 'messages') into ancestor using (ancestor->>'parent_id')::uuid, thread_id;
      if ancestor is null then
        return jsonb_build_object('error', 'chain');
      end if;
      held := held or ancestor->>'status' = 'held';
    end loop;
  end if;

  select coalesce(array_agg(distinct a.id order by a.id), '{}'::uuid[]) into mentions
  from public.authors a
  where a.id <> p_user and lower(a.alias) in (select jsonb_array_elements_text(p_input->'names'));
  if cardinality(mentions) > 3 then
    return jsonb_build_object('error', 'mentions');
  end if;
  select coalesce(array_agg(m.id order by m.id), '{}'::uuid[]) into tagged
  from unnest(mentions) m(id) where not exists (
    select from public.blocks b where b.blocker_id = m.id and b.blocked_id = p_user
  );

  if thread_id is not null then
    execute format('select coalesce(jsonb_agg(jsonb_build_object(
        ''sender'', case when m.author_id = $2 then ''current_sender'' else ''other'' end,
        ''text'', m.body) order by m.created_at, m.id), ''[]''::jsonb)
      from (select id, body, author_id, created_at from public.%I
        where thread_id = $1 and status = ''ok'' order by created_at desc, id desc limit 3) m',
      table_prefix || 'messages') into recent using thread_id, p_user;
  end if;
  if nullif(parent_row->>'body', '') is not null then
    recent := recent || jsonb_build_array(jsonb_build_object(
      'sender', case when (parent_row->>'author_id')::uuid = p_user then 'current_sender' else 'other' end,
      'text', parent_row->>'body'));
  end if;

  select count(*) into flags from (
    select from public.moderation_events m where m.author_id = p_user and m.verdict = 'block'
      and m.created_at >= statement_timestamp() - interval '24 hours' limit 3
  ) f;
  return jsonb_build_object(
    'room', room_id, 'thread', thread_row, 'parent_author', parent_row->>'author_id',
    'held', held, 'recent', recent, 'flags', flags, 'tagged', to_jsonb(tagged)
  );
end;
$$;

create or replace function public.rigr_chat_finish_send(
  p_user uuid, p_session uuid, p_input jsonb, p_context jsonb, p_text text, p_event jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
<<chat_write>>
declare
  verdict text := p_event->>'verdict';
  title text := coalesce(p_input->>'title', '');
  channel_name text := p_input->>'channel';
  thread_id uuid := (p_context#>>'{thread,id}')::uuid;
  channel_id uuid := (p_input->>'channelId')::uuid;
  parent_id uuid := (p_input->>'parent')::uuid;
  parent_author uuid;
  thread_author uuid;
  target_id uuid;
  new_id uuid;
  new_message jsonb;
  current_context jsonb;
  message_status text;
  manual_mentions uuid[];
  tagged uuid[];
  table_prefix text := case p_input->>'room'
    when 'general' then 'community_general_'
    when 'delhi-ncr' then 'community_delhi_ncr_'
    when 'breakdown-support' then 'community_breakdown_support_'
    when 'excavator-technical' then 'community_excavator_technical_'
    else ''
  end;
begin
  if verdict is null or verdict not in ('allow', 'hold', 'block') or nullif(btrim(p_text), '') is null
    or char_length(p_text) > 500 or char_length(title) > 25
    or p_context is null or p_context ? 'error' then
    raise exception 'Invalid moderated chat write';
  end if;

  if verdict = 'block' then
    insert into public.moderation_events (author_id, verdict, category, masked_text, original_text, details)
    values (p_user, verdict, p_event->>'category', p_event->>'masked_text', p_event->>'original_text', p_event->'details');
    return jsonb_build_object('blocked', true);
  end if;

  -- Serialize quota consumption across functions and coordinate changes to
  -- this thread between moderation and commit. The row lock also covers
  -- administrators closing or deleting an existing thread.
  perform pg_advisory_xact_lock(hashtextextended('rigr-chat-user:' || p_user::text, 0));
  if channel_name is not null then
    perform pg_advisory_xact_lock(hashtextextended('rigr-chat-channel:' || channel_name, 0));
  end if;
  if thread_id is not null then
    execute format('select id from public.%I where id = $1 for no key update', table_prefix || 'threads')
      into target_id using thread_id;
    if target_id is null then return jsonb_build_object('error', 'thread'); end if;
  end if;
  if parent_id is not null then
    -- A parent edit or deletion can change the meaning of a short reply.
    -- A deletion can hold the parent row while updating the thread counter.
    begin
      execute format('select id from public.%I where id = $1 and thread_id = $2 for share nowait', table_prefix || 'messages')
        into target_id using parent_id, thread_id;
    exception when lock_not_available then
      return jsonb_build_object('error', 'changed');
    end;
    if target_id is null then return jsonb_build_object('error', 'parent'); end if;
  end if;
  current_context := public.rigr_chat_send_context(p_user, p_session, p_input);
  if current_context ? 'error' then return current_context; end if;
  if current_context is distinct from p_context then
    return jsonb_build_object('error', 'changed', 'context', current_context);
  end if;

  message_status := case when verdict = 'hold' or (current_context->>'held')::boolean then 'held' else 'ok' end;
  parent_author := (current_context->>'parent_author')::uuid;
  thread_author := (current_context#>>'{thread,author_id}')::uuid;
  select array(select jsonb_array_elements_text(current_context->'tagged')::uuid) into manual_mentions;
  tagged := manual_mentions;
  if parent_author is not null and parent_author <> p_user and not (parent_author = any(tagged)) then
    tagged := array_prepend(parent_author, tagged);
  end if;

  if channel_name is not null and thread_id is null then
    execute format('insert into public.%I (id, room_id, title, body, kind, status)
      values ($1, $2, $3, $3 || '' discussion'', ''post'', ''ok'')
      on conflict (id) do nothing returning id', table_prefix || 'threads')
      into thread_id using channel_id, current_context->>'room', channel_name;
    if thread_id is null then
      current_context := public.rigr_chat_send_context(p_user, p_session, p_input);
      if current_context ? 'error' then return current_context; end if;
      if current_context#>>'{thread,id}' is null then return jsonb_build_object('error', 'thread'); end if;
      return jsonb_build_object('error', 'changed', 'context', current_context);
    end if;
  end if;

  insert into public.moderation_events (author_id, verdict, category)
  values (p_user, verdict, p_event->>'category');
  if title <> '' then
    execute format('insert into public.%I (room_id, author_id, title, body, kind, status)
      values ($1, $2, $3, $4, ''post'', $5) returning id', table_prefix || 'threads')
      into new_id using current_context->>'room', p_user, title, p_text, message_status;
  else
    execute format('insert into public.%I as m (thread_id, parent_id, author_id, body, status, tagged)
      values ($1, $2, $3, $4, $5, $6) returning id, to_jsonb(m)', table_prefix || 'messages')
      into new_id, new_message using thread_id, parent_id, p_user, p_text, message_status, tagged;
  end if;
  insert into public.post_log (user_id) values (p_user);

  if message_status = 'ok' and thread_id is not null then
    with inserted as (
      insert into public.notifications (user_id, kind, ref_id, message_id, text)
      select recipient.id,
        case when recipient.id = any(manual_mentions) then 'mention' else 'reply' end,
        thread_id, new_id,
        case when recipient.id = any(manual_mentions) then 'You were mentioned in a post.' else 'Someone replied to your chat.' end
      from (select distinct id from unnest(array_append(tagged, thread_author)) as candidates(id)) recipient
      where recipient.id <> p_user
        and not exists (select from public.blocks b where b.blocker_id = recipient.id and b.blocked_id = p_user)
        and not exists (select from public.thread_mutes m where m.user_id = recipient.id and m.thread_id = chat_write.thread_id)
      returning id, user_id, kind, ref_id, message_id, text
    )
    insert into public.notification_outbox (notification_id, user_id, kind, ref_id, message_id, text)
    select id, user_id, kind, ref_id, message_id, text from inserted;
  end if;

  return jsonb_build_object('id', new_id, 'message', new_message, 'thread_id', thread_id, 'status', message_status);
end;
$$;

revoke all on function public.rigr_chat_send_context(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.rigr_chat_finish_send(uuid, uuid, jsonb, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.rigr_chat_send_context(uuid, uuid, jsonb) to service_role;
grant execute on function public.rigr_chat_finish_send(uuid, uuid, jsonb, jsonb, text, jsonb) to service_role;

notify pgrst, 'reload schema';
