-- Submit a complete vendor application atomically to the admin review queue.
create or replace function public.submit_owner_for_review() returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p public.profiles%rowtype;
  required_kinds text[] := array['pan','gst','cheque','address'];
begin
  if me is null then raise exception 'Sign in to submit your application'; end if;
  select * into p from public.profiles where id = me for update;
  if not found then raise exception 'Your vendor profile could not be found'; end if;
  if p.status not in ('draft','rejected') then raise exception 'This application has already been submitted'; end if;
  if coalesce(trim(p.business_name),'') = '' or coalesce(trim(p.email),'') = '' or p.alias_id is null then
    raise exception 'Complete your business details and choose a community name before submitting';
  end if;
  if exists (
    select 1 from unnest(required_kinds) kind
    where not exists (select 1 from public.kyc_documents d where d.owner_id = me and d.kind = kind)
  ) then raise exception 'Upload all required business documents before submitting'; end if;
  update public.profiles set status = 'pending', reject_reason = null where id = me;
end $$;
revoke all on function public.submit_owner_for_review() from public, anon;
grant execute on function public.submit_owner_for_review() to authenticated;

-- Keep direct profile updates from bypassing the completeness check.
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
