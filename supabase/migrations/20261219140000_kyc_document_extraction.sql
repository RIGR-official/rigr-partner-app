-- Extracted fields are sensitive. Only server code writes; MFA staff review.
create table if not exists public.kyc_document_extractions (
  document_id uuid primary key references public.kyc_documents(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source_path text not null,
  content_hash text not null,
  model text not null,
  extracted jsonb not null,
  checks jsonb not null,
  checked_at timestamptz not null default now()
);
create index if not exists kyc_extractions_owner on public.kyc_document_extractions(owner_id);
alter table public.kyc_document_extractions enable row level security;
revoke all on public.kyc_document_extractions from anon, authenticated;
grant select on public.kyc_document_extractions to authenticated;
grant all on public.kyc_document_extractions to service_role;
drop policy if exists kyc_extraction_staff_read on public.kyc_document_extractions;
create policy kyc_extraction_staff_read on public.kyc_document_extractions for select to authenticated
  using (public.is_staff(array['admin','kyc']));

create table if not exists public.kyc_extraction_attempts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists kyc_extraction_attempts_recent on public.kyc_extraction_attempts(owner_id, attempted_at desc);
alter table public.kyc_extraction_attempts enable row level security;
revoke all on public.kyc_extraction_attempts from anon, authenticated;
grant all on public.kyc_extraction_attempts to service_role;

create or replace function public.reserve_kyc_extraction(p_owner uuid, p_document uuid) returns boolean
language plpgsql security definer set search_path=public as $$
declare current_status text;
begin
  select status into current_status from public.profiles where id=p_owner for update;
  if not found or current_status not in ('draft','rejected') then return false; end if;
  if not exists (select 1 from public.kyc_documents where id=p_document and owner_id=p_owner) then return false; end if;
  if (select count(*) from public.kyc_extraction_attempts where owner_id=p_owner and attempted_at > now()-interval '1 hour') >= 12 then return false; end if;
  insert into public.kyc_extraction_attempts(owner_id) values (p_owner);
  return true;
end $$;
revoke all on function public.reserve_kyc_extraction(uuid,uuid) from public, anon, authenticated;
grant execute on function public.reserve_kyc_extraction(uuid,uuid) to service_role;
