-- Notify currently signed-in Admin and Super Admin users about new review work.
-- This migration intentionally does not broaden notification read policies.

create or replace function public.rigr_session_deadline(p_user uuid, p_session uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select case
    when p.role in ('admin', 'super_admin') then s.created_at + interval '2 days'
    when p.role in ('kyc', 'moderator', 'expert') then s.created_at + interval '24 hours'
    else s.created_at + interval '72 hours'
  end
  from auth.sessions s
  left join public.profiles p on p.id = s.user_id
  where s.id = p_session and s.user_id = p_user;
$$;

create or replace function public.notify_staff_of_new_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  notification_kind text;
  notification_text text;
  reference_id uuid;
begin
  if tg_table_name = 'profiles' then
    if tg_op = 'UPDATE' and new.status = 'pending' and old.status is distinct from new.status
       and new.role in ('owner', 'vendor') then
      notification_kind := 'admin_registration';
      notification_text := 'A new vendor registration request is waiting for review.';
      reference_id := new.id;
    end if;
  elsif tg_table_name = 'equipment' then
    if (tg_op = 'INSERT' and new.status = 'pending')
       or (tg_op = 'UPDATE' and new.status = 'pending' and old.status is distinct from new.status) then
      if not coalesce(new.added_by_admin, false) then
        notification_kind := 'admin_machine';
        notification_text := 'A new machine request is waiting for review.';
        reference_id := new.id;
      end if;
    end if;
  elsif tg_table_name = 'technician_requests' and tg_op = 'INSERT' then
    notification_kind := 'admin_technician';
    notification_text := 'A new technician request is waiting for review.';
    reference_id := new.id;
  elsif tg_table_name = 'operator_requests' and tg_op = 'INSERT' then
    notification_kind := 'admin_operator';
    notification_text := 'A new operator request is waiting for review.';
    reference_id := new.id;
  elsif tg_table_name = 'parking_requests' and tg_op = 'INSERT' then
    notification_kind := 'admin_parking';
    notification_text := 'A new parking request is waiting for review.';
    reference_id := new.id;
  end if;

  if notification_kind is not null then
    insert into public.notifications (user_id, kind, ref_id, text)
    select distinct p.id, notification_kind, reference_id, notification_text
    from public.profiles p
    where p.role in ('admin', 'super_admin')
      and p.status = 'approved'
      and exists (
        select 1
        from auth.sessions s
        where s.user_id = p.id
          and public.rigr_session_deadline(p.id, s.id) > clock_timestamp()
      )
      and not exists (
        select 1 from public.notifications n
        where n.user_id = p.id
          and n.kind = notification_kind
          and n.ref_id = reference_id
      );
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists admin_request_notification on public.profiles;
create trigger admin_request_notification
after update of status on public.profiles
for each row execute function public.notify_staff_of_new_request();

drop trigger if exists admin_machine_notification on public.equipment;
create trigger admin_machine_notification
after insert or update of status on public.equipment
for each row execute function public.notify_staff_of_new_request();

drop trigger if exists admin_technician_notification on public.technician_requests;
create trigger admin_technician_notification
after insert on public.technician_requests
for each row execute function public.notify_staff_of_new_request();

drop trigger if exists admin_operator_notification on public.operator_requests;
create trigger admin_operator_notification
after insert on public.operator_requests
for each row execute function public.notify_staff_of_new_request();

drop trigger if exists admin_parking_notification on public.parking_requests;
create trigger admin_parking_notification
after insert on public.parking_requests
for each row execute function public.notify_staff_of_new_request();

revoke all on function public.notify_staff_of_new_request() from public, anon, authenticated;

notify pgrst, 'reload schema';
