-- Vendors authenticate with their required mobile number and WhatsApp OTP.
-- Email remains optional profile/contact data; it is not a vendor login method.
alter table public.profiles
  drop constraint if exists profiles_vendor_mobile_required;

alter table public.profiles
  add constraint profiles_vendor_mobile_required
  check (role not in ('owner', 'vendor') or (mobile is not null and btrim(mobile) <> ''))
  not valid;

revoke execute on function public.rigr_password_attempt(text, uuid, text)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
