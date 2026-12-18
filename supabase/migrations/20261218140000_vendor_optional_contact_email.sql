-- Staff-created vendors use their required mobile number for WhatsApp OTP.
-- Contact email is optional and may be shared by multiple vendor businesses.
begin;
alter table public.profiles
  add column if not exists contact_mobile text,
  add column if not exists city text,
  add column if not exists created_by uuid references public.profiles(id),
  add column if not exists lang text not null default 'en',
  add column if not exists email text;

alter table public.profiles alter column email drop not null;
comment on column public.profiles.email is 'Optional contact email. Vendor authentication uses the registered mobile number and WhatsApp OTP.';

-- Remove only the vendor-specific email uniqueness rule introduced for password login.
drop index if exists public.profiles_vendor_email_lower_uidx;
create index if not exists profiles_vendor_contact_email_idx
  on public.profiles (lower(btrim(email)))
  where role in ('owner', 'vendor') and email is not null and btrim(email) <> '';

alter table public.profiles drop constraint if exists profiles_vendor_mobile_required;
alter table public.profiles add constraint profiles_vendor_mobile_required
  check (role not in ('owner', 'vendor') or (mobile is not null and btrim(mobile) <> ''))
  not valid;

notify pgrst, 'reload schema';
commit;
