-- Distinguish vendor cancellation from completed service. Existing closed rows
-- are intentionally retained: their original reason cannot be inferred safely.
begin;
alter table public.operator_requests drop constraint if exists operator_requests_status_check;
alter table public.operator_requests add constraint operator_requests_status_check
  check (status in ('requested','matching','provided','closed','declined','cancelled'));
alter table public.technician_requests drop constraint if exists technician_requests_status_check;
alter table public.technician_requests add constraint technician_requests_status_check
  check (status in ('requested','assigned','visited','closed','declined','cancelled'));
-- Vendors can cancel their own waiting requests without permission to edit request details.
create or replace function public.cancel_benefit_request(request_kind text, request_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  requester uuid := auth.uid();
begin
  if requester is null then return false; end if;
  case request_kind
    when 'operator' then
      update public.operator_requests set status = 'cancelled'
      where id = request_id and owner_id = requester and status in ('requested', 'matching');
      return found or exists (
        select 1 from public.operator_requests where id = request_id and owner_id = requester and status = 'cancelled'
      );
    when 'technician' then
      update public.technician_requests set status = 'cancelled'
      where id = request_id and owner_id = requester and status in ('requested', 'assigned');
      return found or exists (
        select 1 from public.technician_requests where id = request_id and owner_id = requester and status = 'cancelled'
      );
    when 'parking' then
      update public.parking_requests set status = 'cancelled'
      where id = request_id and owner_id = requester and status = 'requested';
      return found or exists (
        select 1 from public.parking_requests where id = request_id and owner_id = requester and status = 'cancelled'
      );
    else
      return false;
  end case;
end;
$$;

revoke all on function public.cancel_benefit_request(text, uuid) from public, anon;
grant execute on function public.cancel_benefit_request(text, uuid) to authenticated;
notify pgrst, 'reload schema';

create index if not exists parking_requests_owner_history_idx on public.parking_requests (owner_id, created_at desc, id desc);
create index if not exists operator_requests_owner_history_idx on public.operator_requests (owner_id, created_at desc, id desc);
create index if not exists technician_requests_owner_history_idx on public.technician_requests (owner_id, created_at desc, id desc);

commit;
