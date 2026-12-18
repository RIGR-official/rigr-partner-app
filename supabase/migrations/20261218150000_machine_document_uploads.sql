-- Machine ownership documents accept PDFs and images through insert-only uploads.
begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('machine-photos', 'machine-photos', false, 5242880,
   array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.equipment_proofs add column if not exists original_name text;
alter table public.equipment_proofs drop constraint if exists equipment_proofs_kind_check;
alter table public.equipment_proofs add constraint equipment_proofs_kind_check
  check (kind in ('rc','insurance','invoice','rc_pending','insurance_pending','invoice_pending'));
alter table public.equipment_proofs enable row level security;
grant select, insert, update, delete on public.equipment_proofs to authenticated;

drop policy if exists eqpr_all on public.equipment_proofs;
create policy eqpr_all on public.equipment_proofs for all to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id
    and (e.owner_id = auth.uid() or public.is_staff(array['admin']))))
  with check (exists (select 1 from public.equipment e where e.id = equipment_id
    and (e.owner_id = auth.uid() or public.is_staff(array['admin']))));

-- Existing restrictive session policies continue to apply. No UPDATE policy
-- is needed: every selected file is uploaded to a new unique path.
drop policy if exists machine_upload_insert on storage.objects;
create policy machine_upload_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'machine-photos' and exists (
    select 1 from public.equipment e
    where e.id::text = (storage.foldername(name))[2]
      and e.owner_id::text = (storage.foldername(name))[1]
      and (e.owner_id = auth.uid() or public.is_staff(array['admin']))
  ));
notify pgrst, 'reload schema';
commit;
