alter table public.profiles add column if not exists city text;

notify pgrst, 'reload schema';
