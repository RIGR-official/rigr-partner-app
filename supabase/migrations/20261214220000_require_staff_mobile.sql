-- Staff accounts must always have a mobile number.
-- NOT VALID preserves any legacy incomplete staff rows while enforcing this for
-- every new or updated admin_users row.
alter table public.admin_users
  drop constraint if exists admin_users_staff_mobile_required;

alter table public.admin_users
  add constraint admin_users_staff_mobile_required
  check (mobile is not null and btrim(mobile) <> '') not valid;

notify pgrst, 'reload schema';
