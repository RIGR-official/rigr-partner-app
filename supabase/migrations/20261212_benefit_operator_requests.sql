alter table public.operator_requests
  add column if not exists operator_count integer not null default 1
    check (operator_count between 1 and 10);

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
      update public.operator_requests set status = 'closed'
      where id = request_id and owner_id = requester and status in ('requested', 'matching');
      return found or exists (
        select 1 from public.operator_requests where id = request_id and owner_id = requester and status = 'closed'
      );
    when 'technician' then
      update public.technician_requests set status = 'closed'
      where id = request_id and owner_id = requester and status in ('requested', 'assigned');
      return found or exists (
        select 1 from public.technician_requests where id = request_id and owner_id = requester and status = 'closed'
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
