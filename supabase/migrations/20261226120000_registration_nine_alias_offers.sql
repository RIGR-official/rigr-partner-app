-- Increase self-service username offers without replacing current reservations.
create or replace function public.offer_aliases() returns setof public.alias_pool
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); current_alias uuid; current_status text; held_count integer; reservation_end timestamptz;
begin
  if me is null then raise exception 'Sign in before choosing a community name'; end if;
  select alias_id, status into current_alias, current_status from public.profiles where id = me for update;
  if not found then raise exception 'Your profile is not ready'; end if;
  if current_alias is not null then
    return query select * from public.alias_pool where id = current_alias and taken_by = me;
    return;
  end if;
  if current_status not in ('draft','rejected') then raise exception 'Your community name can no longer be changed'; end if;
  update public.alias_pool set status='free', held_by=null, held_until=null, offered_at=null
    where status='held' and held_until <= now();
  select count(*)::integer, min(held_until) into held_count, reservation_end
    from public.alias_pool where held_by=me and status='held' and held_until > now();
  if held_count < 9 then
    update public.alias_pool set status='held', held_by=me,
      held_until=coalesce(reservation_end,now()+interval '24 hours'), offered_at=now()
      where id in (select id from public.alias_pool where status='free' order by random() limit (9-held_count) for update skip locked);
  end if;
  return query select * from public.alias_pool where held_by=me and status='held' and held_until > now() order by alias limit 9;
end $$;
revoke all on function public.offer_aliases() from public, anon;
grant execute on function public.offer_aliases() to authenticated;
