-- Offer real, exclusive names and finalize them before document submission.
create or replace function public.offer_aliases() returns setof public.alias_pool
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); current_alias uuid; current_status text;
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
  if not exists (select 1 from public.alias_pool where held_by=me and status='held' and held_until > now()) then
    update public.alias_pool set status='held', held_by=me, held_until=now()+interval '24 hours', offered_at=now()
      where id in (select id from public.alias_pool where status='free' order by random() limit 5 for update skip locked);
  end if;
  return query select * from public.alias_pool where held_by=me and status='held' and held_until > now() order by alias;
end $$;

create or replace function public.claim_alias_by_name(p_alias text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); selected_id uuid; current_alias uuid; current_status text;
begin
  if me is null then raise exception 'Sign in before choosing a community name'; end if;
  select alias_id, status into current_alias, current_status from public.profiles where id=me for update;
  if not found then raise exception 'Your profile is not ready'; end if;
  if current_alias is not null then
    if exists (select 1 from public.alias_pool where id=current_alias and taken_by=me and lower(alias)=lower(trim(p_alias))) then return; end if;
    raise exception 'Your confirmed community name cannot be changed';
  end if;
  if current_status not in ('draft','rejected') then raise exception 'Your community name can no longer be changed'; end if;
  select id into selected_id from public.alias_pool
    where lower(alias)=lower(trim(p_alias)) and status='held' and held_by=me and held_until > now()
    for update;
  if selected_id is null then raise exception 'That community name is no longer available. Choose another.'; end if;
  update public.alias_pool set status='taken', taken_by=me, held_by=null, held_until=null where id=selected_id;
  update public.profiles set alias_id=selected_id where id=me;
  update public.alias_pool set status='free', held_by=null, held_until=null, offered_at=null where held_by=me and status='held';
end $$;

revoke all on function public.offer_aliases(), public.claim_alias_by_name(text) from public, anon;
grant execute on function public.offer_aliases(), public.claim_alias_by_name(text) to authenticated;
