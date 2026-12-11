-- Keep account lookup, AI accounting and health collection available only
-- to Vercel's service-role client among the Supabase API roles.
do $$
declare
  rpc regprocedure;
begin
  for rpc in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname in ('auth_user_id_by_email', 'increment_usage_counter', 'storage_and_db_bytes')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', rpc);
    execute format('grant execute on function %s to service_role', rpc);

    if has_function_privilege('anon', rpc::oid, 'execute')
       or has_function_privilege('authenticated', rpc::oid, 'execute')
       or not has_function_privilege('service_role', rpc::oid, 'execute') then
      raise exception 'Unexpected effective permissions on %', rpc;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
