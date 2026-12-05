-- Keep approved machines and their identifiers protected at the database boundary.
create or replace function guard_equipment_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if is_staff(array['admin']) or auth.role() = 'service_role' then
    return old;
  end if;
  if old.status <> 'draft' or old.added_by_admin then
    raise exception 'Listed or approved machines cannot be deleted';
  end if;
  return old;
end $$;

drop trigger if exists equipment_delete_guard on equipment;
create trigger equipment_delete_guard
before delete on equipment
for each row execute function guard_equipment_delete();

create or replace function guard_equipment_identifiers() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  normalized_reg text := nullif(regexp_replace(lower(trim(coalesce(new.reg_number, ''))), '[^a-z0-9]', '', 'g'), '');
  normalized_serial text := nullif(regexp_replace(lower(trim(coalesce(new.serial_number, ''))), '[^a-z0-9]', '', 'g'), '');
begin
  if normalized_reg is not null and exists (
    select 1 from equipment e where e.id <> new.id
      and nullif(regexp_replace(lower(trim(coalesce(e.reg_number, ''))), '[^a-z0-9]', '', 'g'), '') = normalized_reg
  ) then
    raise exception 'This registration number is already used on another machine';
  end if;
  if normalized_serial is not null and exists (
    select 1 from equipment e where e.id <> new.id
      and nullif(regexp_replace(lower(trim(coalesce(e.serial_number, ''))), '[^a-z0-9]', '', 'g'), '') = normalized_serial
  ) then
    raise exception 'This serial number is already used on another machine';
  end if;
  return new;
end $$;

drop trigger if exists equipment_identifier_guard on equipment;
create trigger equipment_identifier_guard
before insert or update of reg_number, serial_number on equipment
for each row execute function guard_equipment_identifiers();
