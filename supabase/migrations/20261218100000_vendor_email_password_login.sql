-- Vendor authentication uses Supabase Auth email/password.
-- Passwords must remain in auth.users; never store or hash them in profiles.

-- Keep vendor email lookups fast and prevent two vendor profiles from
-- claiming the same email address with different casing.
create unique index if not exists profiles_vendor_email_lower_uidx
  on public.profiles (lower(btrim(email)))
  where role in ('owner', 'vendor')
    and email is not null
    and btrim(email) <> '';

comment on index public.profiles_vendor_email_lower_uidx is
  'Unique case-insensitive email addresses for vendor login.';

notify pgrst, 'reload schema';
