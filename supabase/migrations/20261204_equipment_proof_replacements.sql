alter table equipment_proofs drop constraint if exists equipment_proofs_kind_check;
alter table equipment_proofs add constraint equipment_proofs_kind_check
  check (kind in ('rc','insurance','invoice','rc_pending','insurance_pending','invoice_pending'));

create or replace function machine_files_changed() returns trigger language plpgsql security definer set search_path = public as $$
declare eid uuid := coalesce(new.equipment_id, old.equipment_id);
begin
  if auth.role() = 'service_role' or is_staff(array['admin']) then return null; end if;
  if tg_table_name = 'equipment_proofs' then
    if (tg_op = 'DELETE' and old.kind like '%_pending')
      or (tg_op <> 'DELETE' and new.kind like '%_pending') then
      return null;
    end if;
  end if;
  update equipment set status = case when equipment_ready(eid) then 'pending' else 'paused' end where id = eid and status = 'live';
  return null;
end $$;
