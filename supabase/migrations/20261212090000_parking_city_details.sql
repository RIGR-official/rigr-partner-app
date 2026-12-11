alter table public.parking_requests
  add column if not exists state text,
  add column if not exists pincode text,
  add column if not exists assigned_at timestamptz,
  alter column location_id drop not null;

create or replace function public.validate_parking_request_location()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.location_id is not null then
    new.state := null;
    new.pincode := null;
  else
    new.state := nullif(trim(new.state), '');
    new.pincode := nullif(trim(new.pincode), '');
    if new.state is null or char_length(new.state) > 60
       or new.pincode is null or new.pincode !~ '^[0-9]{6}$' then
      raise exception using errcode = '23514',
        message = 'Enter a state and a valid 6-digit pincode for a city parking request.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists parking_request_location_guard on public.parking_requests;
create trigger parking_request_location_guard
before insert or update of location_id, state, pincode on public.parking_requests
for each row execute function public.validate_parking_request_location();

notify pgrst, 'reload schema';
