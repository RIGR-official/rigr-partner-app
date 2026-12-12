-- Require a location without assigning a city to legacy machines.
create or replace function public.require_equipment_city()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.city is not distinct from old.city
       and not (new.status in ('live', 'pending') and new.status is distinct from old.status) then
      return new;
    end if;
  end if;
  if nullif(btrim(new.city), '') is null then
    raise exception 'Select a city for this machine.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists equipment_z_require_city on public.equipment;
create trigger equipment_z_require_city
  before insert or update on public.equipment
  for each row execute function public.require_equipment_city();
