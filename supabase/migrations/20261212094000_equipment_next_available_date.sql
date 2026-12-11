alter table public.equipment
  add column if not exists next_available_date date;

notify pgrst, 'reload schema';
