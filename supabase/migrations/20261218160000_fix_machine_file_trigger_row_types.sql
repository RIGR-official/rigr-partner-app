begin;
alter table public.equipment add column if not exists review_note text;
alter table public.equipment_photos add column if not exists locked boolean not null default false;
create or replace function public.machine_files_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  eid uuid;
  pending_proof boolean := false;
begin
  if tg_op = 'DELETE' then eid := old.equipment_id;
  else eid := new.equipment_id; end if;

  -- These trigger tables have different row types. Access photo-only columns
  -- inside a separate branch; SQL AND expressions do not guarantee that a
  -- missing record field will be skipped.
  if tg_table_name = 'equipment_photos' then
    if tg_op = 'DELETE' then
      if old.locked and not (is_staff(array['admin']) or auth.role() = 'service_role') then
        raise exception 'Approved machine photos cannot be removed';
      end if;
    end if;
  elsif tg_table_name = 'equipment_proofs' then
    if tg_op = 'DELETE' then pending_proof := old.kind like '%_pending';
    else pending_proof := new.kind like '%_pending'; end if;
  else
    raise exception 'Unsupported machine file table';
  end if;

  if auth.role() = 'service_role' or is_staff(array['admin']) then return null; end if;
  if pending_proof then return null; end if;
  if tg_table_name = 'equipment_photos' and tg_op in ('INSERT', 'DELETE')
     and exists (select 1 from equipment where id = eid and status = 'live') then
    insert into notifications (user_id, kind, ref_id, text)
      select owner_id, 'status', eid, 'Sent to RIGR for review.'
      from equipment where id = eid;
  end if;
  update equipment set status = 'pending',
    review_note = case
      when tg_table_name = 'equipment_proofs' then 'Ownership documents changed. Your machine was sent to RIGR for document review.'
      when tg_op = 'INSERT' then 'New machine photos added. Your machine was sent to RIGR for photo review.'
      else 'A machine photo was removed. Your machine was sent to RIGR for photo review.'
    end
    where id = eid and status = 'live';
  return null;
end $$;
notify pgrst, 'reload schema';
commit;
