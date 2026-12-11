-- Use the session that issued the JWT, so refreshing the JWT never extends the deadline.
create or replace function public.rigr_session_deadline(p_user uuid, p_session uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select case
    when p.role in ('admin', 'super_admin') then
      (date_trunc('day', (s.created_at at time zone 'Asia/Kolkata') - interval '2 hours')
        + interval '1 day 2 hours') at time zone 'Asia/Kolkata'
    when p.role in ('kyc', 'moderator', 'expert') then s.created_at + interval '24 hours'
    else s.created_at + interval '72 hours'
  end
  from auth.sessions s
  left join public.profiles p on p.id = s.user_id
  where s.id = p_session and s.user_id = p_user;
$$;
revoke all on function public.rigr_session_deadline(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rigr_session_deadline(uuid, uuid) to service_role;

create or replace function public.rigr_current_session_deadline()
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select public.rigr_session_deadline(auth.uid(), nullif(auth.jwt() ->> 'session_id', '')::uuid);
$$;
revoke all on function public.rigr_current_session_deadline() from public, anon;
grant execute on function public.rigr_current_session_deadline() to authenticated;

-- Apply the deadline to authenticated PostgREST table and RPC calls.
create or replace function public.rigr_check_session()
returns void
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if auth.role() = 'authenticated'
    and not coalesce(public.rigr_current_session_deadline() > statement_timestamp(), false) then
    raise sqlstate 'PT401' using message = 'RIGR session expired. Sign in again.';
  end if;
end;
$$;
revoke all on function public.rigr_check_session() from public, anon, authenticated;
grant execute on function public.rigr_check_session() to anon, authenticated, service_role;
do $$
begin
  if exists (
    select 1
    from pg_db_role_setting s
    cross join lateral unnest(s.setconfig) as config(setting)
    where s.setrole = 'authenticator'::regrole
      and s.setdatabase in (0, (select oid from pg_database where datname = current_database()))
      and config.setting like 'pgrst.db_pre_request=%'
      and config.setting <> 'pgrst.db_pre_request=public.rigr_check_session'
  ) then
    raise exception 'Combine the existing PostgREST pre-request hook with public.rigr_check_session before applying this migration.';
  end if;
end $$;
alter role authenticator set pgrst.db_pre_request = 'public.rigr_check_session';

-- Storage and Realtime use their own request paths.
drop policy if exists rigr_storage_session on storage.objects;
create policy rigr_storage_session on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('owner-docs', 'machine-photos') or public.rigr_current_session_deadline() > statement_timestamp())
  with check (bucket_id not in ('owner-docs', 'machine-photos') or public.rigr_current_session_deadline() > statement_timestamp());

do $$
declare
  table_name text;
begin
  for table_name in
    select tablename from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
  loop
    execute format('drop policy if exists rigr_realtime_session on public.%I', table_name);
    execute format(
      'create policy rigr_realtime_session on public.%I as restrictive for select to authenticated using ((select public.rigr_current_session_deadline()) > statement_timestamp())',
      table_name
    );
  end loop;
end $$;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
