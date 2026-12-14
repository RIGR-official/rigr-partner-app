-- Machines no longer have a pause state. Existing paused machines return to
-- the normal manual-review queue instead of becoming hidden or unavailable.
-- The equipment rule trigger rejects incomplete machines when their status is
-- changed to pending. Disable it only for this data cleanup, then restore it
-- immediately afterward.
alter table public.equipment disable trigger equipment_rules;

update public.equipment
set status = 'pending'
where status = 'paused';

alter table public.equipment enable trigger equipment_rules;

alter table public.equipment
  drop constraint if exists equipment_status_check;

alter table public.equipment
  add constraint equipment_status_check
  check (status in ('draft', 'pending', 'live', 'rejected'))
  not valid;

notify pgrst, 'reload schema';
