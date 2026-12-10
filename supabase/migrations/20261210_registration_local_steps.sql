alter table public.profiles add column if not exists contact_mobile text;

create or replace function public.claim_alias_by_name(p_alias text) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  selected_id uuid;
  selected_status text;
  current_status text;
begin
  if me is null then raise exception 'Sign in before choosing a community name'; end if;
  select status into current_status from public.profiles where id = me for update;
  if current_status not in ('draft','rejected') then raise exception 'Your community name can no longer be changed'; end if;
  select id, status into selected_id, selected_status from public.alias_pool
    where lower(alias) = lower(trim(p_alias))
      and (status = 'free' or (status = 'taken' and taken_by = me))
    for update skip locked;
  if selected_id is null then raise exception 'That community name is no longer available. Choose another.'; end if;
  if selected_status = 'free' then
    update public.alias_pool set status = 'taken', taken_by = me, held_by = null, held_until = null where id = selected_id;
  end if;
  update public.profiles set alias_id = selected_id where id = me;
end $$;
revoke all on function public.claim_alias_by_name(text) from public, anon;
grant execute on function public.claim_alias_by_name(text) to authenticated;

create or replace function public.guard_profile_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if is_staff(array['admin','kyc']) then
    if not is_super_admin() then new.role := old.role; end if;
    return new;
  end if;
  new.role := old.role;
  new.strikes := old.strikes;
  new.muted_until := old.muted_until;
  new.reject_reason := old.reject_reason;
  new.alias_id := old.alias_id;
  new.alias_refreshes := old.alias_refreshes;
  new.mobile := old.mobile;
  if old.status in ('pending','approved','suspended') then
    new.business_name := old.business_name;
    new.pan := old.pan;
    new.gstin := old.gstin;
    new.contact_mobile := old.contact_mobile;
  end if;
  if new.status is distinct from old.status then
    if old.status in ('draft','rejected') and new.status = 'pending' then
      if coalesce(trim(old.business_name),'') = '' or coalesce(trim(old.email),'') = '' or old.alias_id is null then
        raise exception 'Complete your business details and choose a community name before submitting';
      end if;
      if exists (
        select 1 from unnest(array['pan','gst','cheque','address']) kind
        where not exists (select 1 from public.kyc_documents d where d.owner_id = old.id and d.kind = kind)
      ) then raise exception 'Upload all required business documents before submitting'; end if;
    else
      new.status := old.status;
    end if;
  end if;
  return new;
end $$;
