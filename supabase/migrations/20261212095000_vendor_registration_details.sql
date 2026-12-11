alter table public.profiles
  add column if not exists contact_mobile text,
  add column if not exists registration_consent_at timestamptz;

alter table public.kyc_documents
  add column if not exists original_name text;

notify pgrst, 'reload schema';
