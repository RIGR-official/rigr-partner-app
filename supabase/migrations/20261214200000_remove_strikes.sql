-- RIGR no longer uses account strikes or strike/mute notifications.
-- Chat moderation may still block an individual message, but it never creates
-- a strike, account penalty, or user notification.

drop trigger if exists profile_guard on public.profiles;
drop function if exists public.guard_profile_update();

alter table public.profiles
  drop column if exists strikes,
  drop column if exists muted_until;

create or replace function public.guard_profile_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if is_staff(array['admin','kyc']) then
    if not is_super_admin() then new.role := old.role; end if;
    return new;
  end if;
  new.role := old.role;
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
  new.status := old.status;
  return new;
end $$;

create trigger profile_guard
before update on public.profiles
for each row execute function public.guard_profile_update();

delete from public.notifications
where lower(coalesce(text, '')) like '%strike%'
   or lower(coalesce(text, '')) like '%muted for 24 hours%'
   or lower(coalesce(text, '')) like '%breaking the community rules%';

notify pgrst, 'reload schema';
