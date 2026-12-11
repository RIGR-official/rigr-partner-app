alter table public.profiles add column if not exists lang text not null default 'en';
alter table public.profiles add column if not exists registration_consent_at timestamptz;
alter table public.kyc_documents add column if not exists original_name text;
alter table public.equipment_photos add column if not exists original_name text;
alter table public.equipment_proofs add column if not exists original_name text;
alter table public.orders add column if not exists advice_original_name text;

alter table public.technician_requests alter column equipment_id drop not null;

drop policy if exists tr_insert on public.technician_requests;
create policy tr_insert on public.technician_requests for insert with check (
  owner_id = auth.uid() and is_approved() and (
    equipment_id is null
    or (owns_live_machine(equipment_id) and not has_open_request('technician_requests', equipment_id))
  )
);

notify pgrst, 'reload schema';
