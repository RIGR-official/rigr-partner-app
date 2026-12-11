alter table public.equipment
  add column if not exists review_submitted_at timestamptz;

create or replace function public.record_equipment_review_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.review_submitted_at := null;
    if new.status = 'pending' then
      new.review_submitted_at := clock_timestamp();
    end if;
  elsif new.status = 'pending' and old.status is distinct from new.status then
    new.review_submitted_at := clock_timestamp();
  else
    new.review_submitted_at := old.review_submitted_at;
  end if;
  return new;
end;
$$;

drop trigger if exists equipment_z_review_timestamp on public.equipment;
create trigger equipment_z_review_timestamp
  before insert or update on public.equipment
  for each row execute function public.record_equipment_review_submission();
