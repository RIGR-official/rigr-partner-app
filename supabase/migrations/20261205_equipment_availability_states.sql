begin;
alter table public.equipment add column if not exists disabled_by_admin boolean not null default false;
alter table public.equipment add column if not exists disabled_by_owner boolean not null default false;

-- Existing unavailable rows remain unavailable; their disable actor is not guessed.
create or replace function public.guard_equipment_availability() returns trigger
language plpgsql security definer set search_path = public as $$
declare staff boolean := is_staff(array['admin']) or coalesce(auth.role() = 'service_role', false);
begin
  if not staff then
    if tg_op = 'INSERT' then
      if new.disabled_by_admin then raise exception 'Only RIGR can change an administrative disable'; end if;
    else
      if new.disabled_by_admin is distinct from old.disabled_by_admin then
        raise exception 'Only RIGR can change an administrative disable';
      end if;
      if old.disabled_by_admin and (new.available or new.disabled_by_owner is distinct from old.disabled_by_owner) then
        raise exception 'This machine is disabled by RIGR. Please contact RIGR support.';
      end if;
    end if;
  end if;
  if new.disabled_by_admin or new.disabled_by_owner then new.available := false; end if;
  return new;
end $$;
drop trigger if exists equipment_availability_guard on public.equipment;
create trigger equipment_availability_guard before insert or update on public.equipment
for each row execute function public.guard_equipment_availability();
update public.equipment set available = false where disabled_by_admin or disabled_by_owner;
commit;
