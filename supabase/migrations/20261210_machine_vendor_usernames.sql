create or replace function public.machine_vendor_usernames(page_offset integer default 0)
returns table (id uuid, username text)
language sql stable security invoker set search_path = ''
as $$
  select p.id, ltrim(trim(a.alias), '@')
  from public.profiles p
  join public.alias_pool a on a.id = p.alias_id
  where public.is_staff(array['admin'])
    and p.role in ('owner', 'vendor')
    and p.status = 'approved'
    and ltrim(trim(a.alias), '@') <> ''
  order by lower(a.alias), p.id
  limit 500 offset greatest(coalesce(page_offset, 0), 0);
$$;

revoke all on function public.machine_vendor_usernames(integer) from public, anon;
grant execute on function public.machine_vendor_usernames(integer) to authenticated;
notify pgrst, 'reload schema';
