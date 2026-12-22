-- Registration confirms the same reservation row returned by offer_aliases().
create or replace function public.confirm_registration_alias(p_offer uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  current_alias uuid;
  current_status text;
  confirmed_name text;
begin
  if me is null then raise exception 'Sign in before choosing a community name'; end if;
  select alias_id, status into current_alias, current_status from public.profiles where id = me for update;
  if not found then raise exception 'Your profile is not ready'; end if;

  if current_alias is not null then
    if current_alias = p_offer then
      select alias into confirmed_name from public.alias_pool where id = p_offer and status = 'taken' and taken_by = me;
      if confirmed_name is not null then return confirmed_name; end if;
    end if;
    raise exception 'Your confirmed community name cannot be changed';
  end if;
  if current_status not in ('draft', 'rejected') then
    raise exception 'Your community name can no longer be changed';
  end if;

  update public.alias_pool
    set status = 'taken', taken_by = me, held_by = null, held_until = null
    where id = p_offer and status = 'held' and held_by = me and held_until > clock_timestamp()
    returning alias into confirmed_name;
  if not found then
    raise exception using errcode = 'PT409', message = 'That username reservation is no longer current.';
  end if;

  update public.profiles set alias_id = p_offer where id = me;
  update public.alias_pool set status = 'free', held_by = null, held_until = null, offered_at = null
    where held_by = me and status = 'held';
  return confirmed_name;
end;
$$;

-- Keep the existing registration client compatible with newer databases.
create or replace function public.claim_alias_by_name(p_alias text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  offer_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in before choosing a community name'; end if;
  select id into offer_id from public.alias_pool where lower(alias) = lower(btrim(p_alias));
  perform public.confirm_registration_alias(offer_id);
end;
$$;

revoke all on function public.confirm_registration_alias(uuid), public.claim_alias_by_name(text) from public, anon;
grant execute on function public.confirm_registration_alias(uuid), public.claim_alias_by_name(text) to authenticated;
notify pgrst, 'reload schema';
