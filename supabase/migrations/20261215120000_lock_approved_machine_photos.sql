-- Approved photos are permanent. New photos stay removable until approval.
alter table public.equipment add column if not exists review_note text;
alter table public.equipment_photos add column if not exists locked boolean not null default false;
update public.equipment_photos p
set locked = true
from public.equipment e
where e.id = p.equipment_id and e.status = 'live';

create or replace function public.machine_files_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare eid uuid := coalesce(new.equipment_id, old.equipment_id);
begin
  if tg_table_name = 'equipment_photos' and tg_op = 'DELETE' and old.locked and not (is_staff(array['admin']) or auth.role() = 'service_role') then
    raise exception 'Approved machine photos cannot be removed';
  end if;
  if auth.role() = 'service_role' or is_staff(array['admin']) then return null; end if;
  if tg_table_name = 'equipment_proofs' then
    if (tg_op = 'DELETE' and old.kind like '%_pending') or (tg_op <> 'DELETE' and new.kind like '%_pending') then return null; end if;
  end if;
  if tg_table_name = 'equipment_photos' and tg_op in ('INSERT', 'DELETE') and exists (select 1 from equipment where id = eid and status = 'live') then
    insert into notifications (user_id, kind, ref_id, text)
      select owner_id, 'status', eid,
        'Sent to RIGR for review.'
      from equipment where id = eid;
  end if;
  update equipment set status = 'pending', review_note = case when tg_op = 'INSERT' then 'New machine photos added. Your machine was sent to RIGR for photo review.' else 'A machine photo was removed. Your machine was sent to RIGR for photo review.' end where id = eid and status = 'live';
  return null;
end $$;

create or replace function public.lock_approved_machine_photos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'live' and old.status is distinct from new.status then
    update equipment_photos set locked = true where equipment_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists lock_approved_photos on public.equipment;
create trigger lock_approved_photos after update of status on public.equipment
for each row execute function public.lock_approved_machine_photos();
