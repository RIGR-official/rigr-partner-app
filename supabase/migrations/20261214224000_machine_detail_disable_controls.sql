begin;

-- Keep administrative disable authoritative over owner availability controls.
update public.equipment
set available = false,
    disabled_by_owner = false
where disabled_by_admin;

-- The availability trigger from 20261205 already blocks vendors from changing
-- disabled_by_admin and returns the RIGR support error when they try to enable it.
comment on column public.equipment.disabled_by_admin is
  'Only RIGR staff can change this flag; vendors cannot re-enable the machine.';
comment on column public.equipment.disabled_by_owner is
  'The owner may toggle this flag only when disabled_by_admin is false.';

notify pgrst, 'reload schema';
commit;
