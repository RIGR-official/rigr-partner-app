-- Approved requests occupy one slot per inclusive calendar date.
create index if not exists parking_requests_approved_capacity_idx
  on public.parking_requests (location_id, from_date, to_date)
  where status = 'approved';

create or replace function public.parking_peak_occupancy(
  p_location uuid, p_from date, p_to date, p_exclude uuid default null
) returns bigint
language sql volatile security definer set search_path = ''
as $$
  with stays as (
    select greatest(r.from_date, p_from) as starts, least(r.to_date, p_to) as ends
    from public.parking_requests r
    where r.location_id = p_location and r.status = 'approved'
      and r.from_date <= p_to and r.to_date >= p_from
      and (p_exclude is null or r.id <> p_exclude)
  ), events as (
    select (starts - date '2000-01-01')::bigint as day, 1::bigint as delta from stays
    union all
    select (ends - date '2000-01-01')::bigint + 1, -1::bigint from stays
  ), daily as (
    select day, sum(delta) as delta from events group by day
  ), occupied as (
    select sum(delta) over (order by day rows unbounded preceding) as total from daily
  )
  select coalesce(max(total), 0)::bigint from occupied;
$$;

revoke all on function public.parking_peak_occupancy(uuid, date, date, uuid)
  from public, anon, authenticated;

create or replace function public.enforce_parking_capacity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  yard public.parking_locations%rowtype;
  excluded uuid;
begin
  if new.status <> 'approved' then return new; end if;
  if tg_op = 'UPDATE' then
    if row(new.id, new.status, new.location_id, new.from_date, new.to_date)
       is not distinct from row(old.id, old.status, old.location_id, old.from_date, old.to_date) then
      return new;
    end if;
    excluded := old.id;
  else
    excluded := new.id;
  end if;

  if new.location_id is null then
    raise exception using errcode = 'PT400', message = 'Select a listed parking yard before approving this request.';
  end if;
  if new.from_date is null or new.to_date is null
     or not isfinite(new.from_date) or not isfinite(new.to_date) or new.to_date < new.from_date then
    raise exception using errcode = '22023', message = 'Select a valid parking date range.';
  end if;

  -- This row is both the yard mutex and a write conflict for repeatable-read
  -- transactions. A lock alone would not refresh their old occupancy snapshot.
  update public.parking_locations set slots = slots
    where id = new.location_id returning * into yard;
  if not found then
    raise exception using errcode = 'PT400', message = 'Select a listed parking yard before approving this request.';
  end if;
  if not yard.active or yard.slots < 1 then
    raise exception using errcode = 'PT409', message = 'This parking yard is closed or has no available slots.';
  end if;
  if yard.max_days < 1 or (new.to_date - new.from_date)::bigint + 1 > yard.max_days then
    raise exception using errcode = '22023', message = 'The parking stay exceeds this yard''s maximum days.';
  end if;
  if public.parking_peak_occupancy(new.location_id, new.from_date, new.to_date, excluded) >= yard.slots then
    raise exception using errcode = 'PT409', message = 'Parking capacity is full for one or more selected dates.';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_parking_capacity() from public, anon, authenticated;
drop trigger if exists parking_capacity_guard on public.parking_requests;
create trigger parking_capacity_guard
before insert or update on public.parking_requests
for each row execute function public.enforce_parking_capacity();

create or replace function public.enforce_parking_slot_reduction()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.slots < 0 then
    raise exception using errcode = '22023', message = 'Parking slots must be zero or a positive whole number.';
  end if;
  if tg_op = 'UPDATE' and new.slots < old.slots then
    if public.parking_peak_occupancy(new.id, current_date, 'infinity'::date) > new.slots then
      raise exception using errcode = 'PT409', message = 'Parking slots cannot be reduced below approved bookings.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_parking_slot_reduction() from public, anon, authenticated;
drop trigger if exists parking_slots_guard on public.parking_locations;
create trigger parking_slots_guard
before insert or update of slots on public.parking_locations
for each row execute function public.enforce_parking_slot_reduction();

notify pgrst, 'reload schema';
