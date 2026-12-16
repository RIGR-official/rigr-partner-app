-- RIGR-created machines are not owner approval requests.
-- A legacy/ interrupted flow could leave one as pending, so normalize the
-- transition at the database boundary and repair existing rows.

create or replace function public.enforce_equipment_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.added_by_admin, false) and new.status = 'pending' then
    new.status := 'live';
    new.review_note := null;
  end if;

  if new.status in ('live', 'pending') and not equipment_ready(new.id) then
    raise exception 'A machine needs 3 photos, a rate and proof of ownership first';
  end if;
  return new;
end;
$$;

drop trigger if exists equipment_rules on public.equipment;
create trigger equipment_rules
before update on public.equipment
for each row
when (new.status is distinct from old.status and new.status in ('live', 'pending'))
execute function public.enforce_equipment_rules();

-- Ready legacy records become live. Incomplete records return to draft so they
-- are not incorrectly presented as owner approval requests.
-- Bypass the owner-only status guard for this one-time RIGR data repair.
alter table public.equipment disable trigger equipment_guard;
alter table public.equipment disable trigger equipment_rules;

update public.equipment
set status = 'live', review_note = null, review_submitted_at = null
where added_by_admin
  and status = 'pending'
  and equipment_ready(id);

update public.equipment
set status = 'draft', review_note = null, review_submitted_at = null
where added_by_admin
  and status = 'pending';

alter table public.equipment enable trigger equipment_guard;
alter table public.equipment enable trigger equipment_rules;

notify pgrst, 'reload schema';
