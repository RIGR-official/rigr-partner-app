-- Technician tracking: database-authorized transitions, private conversations,
-- vendor-confirmed closure, immutable updates, and scoped private attachments.
begin;
alter table public.technician_requests
  add column if not exists tracking_version integer not null default 0,
  add column if not exists technician_phone text,
  add column if not exists visit_start timestamptz,
  add column if not exists visit_end timestamptz,
  add column if not exists arrived_at timestamptz,
  add column if not exists work_outcome text,
  add column if not exists work_summary text,
  add column if not exists confirmed_at timestamptz,
  add column if not exists feedback_rating integer check(feedback_rating between 1 and 5),
  add column if not exists feedback_comment text,
  add column if not exists feedback_at timestamptz,
  add column if not exists decision_reason text,
  add column if not exists updated_at timestamptz;
alter table public.technician_requests drop constraint if exists technician_requests_status_check;
alter table public.technician_requests add constraint technician_requests_status_check
  check(status in ('requested','assigned','scheduled','on_site','awaiting_confirmation','visited','closed','declined','cancelled'));
alter table public.technician_requests drop constraint if exists technician_visit_window_check;
alter table public.technician_requests add constraint technician_visit_window_check check(visit_end is null or (visit_start is not null and visit_end > visit_start));
alter table public.technician_requests drop constraint if exists technician_outcome_check;
alter table public.technician_requests add constraint technician_outcome_check check(work_outcome is null or work_outcome in ('resolved','parts_required','revisit','unable','follow_up'));

create table if not exists public.technician_request_updates (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.technician_requests(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  author_role text not null check(author_role in ('staff','vendor')),
  command_id uuid not null,
  action text not null,
  visibility text not null default 'public' check(visibility in ('public','staff')),
  body text not null check(length(body) between 1 and 2000),
  from_status text,
  to_status text,
  details jsonb not null default '{}'::jsonb,
  attachments jsonb not null default '[]'::jsonb check(jsonb_typeof(attachments)='array' and jsonb_array_length(attachments)<=3),
  created_at timestamptz not null default now(),
  unique(author_id,command_id)
);
create index if not exists technician_updates_request_time_idx on public.technician_request_updates(request_id,created_at desc,id desc);
alter table public.technician_request_updates enable row level security;

create or replace function public.technician_request_access(request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.technician_requests r
    where r.id=request_id and (r.owner_id=auth.uid() or public.is_staff(array['admin'])));
$$;
revoke all on function public.technician_request_access(uuid) from public,anon;
grant execute on function public.technician_request_access(uuid) to authenticated;
drop policy if exists technician_updates_read on public.technician_request_updates;
create policy technician_updates_read on public.technician_request_updates for select to authenticated
using(public.technician_request_access(request_id) and (visibility='public' or public.is_staff(array['admin'])));
revoke all on public.technician_request_updates from public,anon,authenticated;
grant select on public.technician_request_updates to authenticated;
-- No direct state/feedback writes: the RPC locks the row and enforces the workflow.
revoke insert,update,delete on public.technician_requests from public,anon,authenticated;
grant insert(owner_id,equipment_id,problem_type,details,urgency,city,preferred_time) on public.technician_requests to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('technician-request-files','technician-request-files',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create or replace function public.technician_file_access(file_path text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare parts text[]; rid uuid;
begin
  parts:=string_to_array(file_path,'/');
  begin rid:=parts[1]::uuid; exception when invalid_text_representation then return false; end;
  if not public.technician_request_access(rid) then return false; end if;
  return parts[2]=auth.uid()::text or public.is_staff(array['admin']) or exists(
    select 1 from public.technician_request_updates u where u.request_id=rid and u.visibility='public'
      and u.attachments @> jsonb_build_array(jsonb_build_object('path',file_path)));
end $$;
revoke all on function public.technician_file_access(text) from public,anon;
grant execute on function public.technician_file_access(text) to authenticated;
drop policy if exists technician_files_read on storage.objects;
create policy technician_files_read on storage.objects for select to authenticated
using(bucket_id='technician-request-files' and public.technician_file_access(name));
drop policy if exists technician_files_insert on storage.objects;
create policy technician_files_insert on storage.objects for insert to authenticated with check(
  bucket_id='technician-request-files' and (storage.foldername(name))[2]=auth.uid()::text
  and (public.is_staff(array['admin']) or exists(select 1 from public.profiles where id=auth.uid() and status='approved'))
  and public.technician_file_access(name)
  and exists(select 1 from public.technician_requests r where r.id::text=(storage.foldername(name))[1]
    and r.status in ('requested','assigned','scheduled','on_site','awaiting_confirmation')));
drop policy if exists technician_files_remove_unattached on storage.objects;
create policy technician_files_remove_unattached on storage.objects for delete to authenticated using(
  bucket_id='technician-request-files' and (storage.foldername(name))[2]=auth.uid()::text
  and public.technician_file_access(name)
  and not exists(select 1 from public.technician_request_updates u where u.attachments @> jsonb_build_array(jsonb_build_object('path',name))));

create or replace function public.update_technician_request(p_request_id uuid,p_expected_version integer,p_action text,p_data jsonb,p_command_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); staff boolean:=public.is_staff(array['admin']); r public.technician_requests%rowtype;
  previous_status text; message text; visibility text:='public'; extra jsonb:='{}'; files jsonb:=coalesce(p_data->'attachments','[]'::jsonb);
  file jsonb; file_path text; rating integer; feedback text; event_id uuid; start_time timestamptz; end_time timestamptz;
begin
  if actor is null or p_command_id is null then raise exception 'Sign in to update this request.'; end if;
  select * into r from public.technician_requests where id=p_request_id for update;
  if not found or (not staff and r.owner_id<>actor) then raise exception 'Request unavailable.'; end if;
  if not staff and not exists(select 1 from public.profiles where id=actor and status='approved') then raise exception 'Your account must be approved.'; end if;
  if exists(select 1 from public.technician_request_updates where author_id=actor and command_id=p_command_id and request_id=r.id) then return to_jsonb(r); end if;
  if exists(select 1 from public.technician_request_updates where author_id=actor and command_id=p_command_id) then raise exception 'Use a new update identifier.'; end if;
  if p_action not in ('message','note') and r.tracking_version is distinct from p_expected_version then raise exception 'The request changed. Refresh it before updating.'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or jsonb_typeof(files)<>'array' or jsonb_array_length(files)>3 then raise exception 'Invalid update.'; end if;
  if r.status in ('closed','declined','cancelled','visited') and p_action<>'feedback' then raise exception 'This request is in history and cannot be changed.'; end if;
  if p_action in ('message','note') and (select count(*) from public.technician_request_updates where request_id=r.id and author_id=actor and action in ('message','note') and created_at>clock_timestamp()-interval '1 minute')>=20 then raise exception 'Too many messages. Wait a minute before sending another.';end if;
  previous_status:=r.status;
  if p_action in ('assign','schedule','arrive','outcome','decline','note') and not staff then raise exception 'Only an authorized admin can update the visit.'; end if;
  if p_action in ('confirm','needs_help','feedback','cancel') and actor<>r.owner_id then raise exception 'Only the requesting vendor can confirm or cancel.'; end if;

  case p_action
    when 'assign' then
      if r.status not in ('requested','assigned','scheduled') then raise exception 'Assignment is not available at this stage.'; end if;
      if length(trim(coalesce(p_data->>'name',''))) not between 2 and 120 then raise exception 'Enter the technician name.'; end if;
      if coalesce(p_data->>'phone','')<>'' and (p_data->>'phone') !~ '^\+?[0-9][0-9 ()-]{7,19}$' then raise exception 'Enter a valid technician phone number.'; end if;
      r.technician_name:=trim(p_data->>'name'); r.technician_phone:=nullif(trim(p_data->>'phone'),'');
      -- Reassignment invalidates the old visit window explicitly.
      r.status:='assigned';r.visit_start:=null;r.visit_end:=null;r.arrived_at:=null;r.work_outcome:=null;r.work_summary:=null;
      message:='Technician assigned';extra:=jsonb_build_object('technician_name',r.technician_name);
    when 'schedule' then
      if r.status not in ('assigned','scheduled','on_site') then raise exception 'Assign a technician before scheduling.'; end if;
      if coalesce(trim(r.technician_name),'')='' then raise exception 'Assign a technician before scheduling.';end if;
      start_time:=(p_data->>'start')::timestamptz; end_time:=(p_data->>'end')::timestamptz;
      if start_time is null or end_time is null or end_time<=start_time or start_time<clock_timestamp()-interval '5 minutes' then raise exception 'Choose a future visit window with a later end time.'; end if;
      r.status:='scheduled';r.visit_start:=start_time;r.visit_end:=end_time;r.arrived_at:=null;r.work_outcome:=null;r.work_summary:=null;
      message:='Visit scheduled';extra:=jsonb_build_object('visit_start',start_time,'visit_end',end_time);
    when 'arrive' then
      if r.status<>'scheduled' then raise exception 'Schedule the visit before recording arrival.'; end if;
      r.status:='on_site';r.arrived_at:=clock_timestamp();message:='Technician arrival recorded by RIGR admin';
    when 'outcome' then
      if r.status<>'on_site' then raise exception 'Record arrival before the work outcome.'; end if;
      if coalesce(p_data->>'outcome','') not in ('resolved','parts_required','revisit','unable') then raise exception 'Choose a work outcome.'; end if;
      if length(trim(coalesce(p_data->>'summary',''))) not between 5 and 2000 then raise exception 'Add a clear work summary for the vendor.'; end if;
      r.work_outcome:=p_data->>'outcome';r.work_summary:=trim(p_data->>'summary');
      r.status:=case when r.work_outcome='resolved' then 'awaiting_confirmation' else 'on_site' end;
      message:=r.work_summary;extra:=jsonb_build_object('outcome',r.work_outcome);
    when 'confirm' then
      if r.status<>'awaiting_confirmation' then raise exception 'The work is not awaiting confirmation.'; end if;
      r.status:='closed';r.confirmed_at:=clock_timestamp();message:='Vendor confirmed that the problem is resolved';
    when 'needs_help' then
      if r.status<>'awaiting_confirmation' then raise exception 'The work is not awaiting confirmation.'; end if;
      if length(trim(coalesce(p_data->>'body',''))) not between 5 and 2000 then raise exception 'Explain what still needs attention.'; end if;
      r.status:='on_site';r.work_outcome:='follow_up';message:=trim(p_data->>'body');
    when 'feedback' then
      if r.status<>'closed' or r.confirmed_at is null then raise exception 'Confirm resolution before rating this visit.'; end if;
      if r.feedback_at is not null then raise exception 'Feedback has already been submitted.'; end if;
      message:='Vendor feedback submitted';
    when 'cancel' then
      if r.status not in ('requested','assigned','scheduled') then raise exception 'Contact RIGR to discuss changes after arrival.'; end if;
      r.status:='cancelled';message:='Vendor cancelled this request';
    when 'decline' then
      if r.status not in ('requested','assigned','scheduled') then raise exception 'Record a work outcome for an on-site visit.'; end if;
      if length(trim(coalesce(p_data->>'body',''))) not between 5 and 2000 then raise exception 'Explain why this request is declined.'; end if;
      r.status:='declined';r.decision_reason:=trim(p_data->>'body');message:=r.decision_reason;
    when 'message' then
      if length(trim(coalesce(p_data->>'body',''))) not between 1 and 2000 then raise exception 'Write a message (up to 2000 characters).'; end if;
      message:=trim(p_data->>'body');
    when 'note' then
      if length(trim(coalesce(p_data->>'body',''))) not between 1 and 2000 then raise exception 'Write an internal note (up to 2000 characters).'; end if;
      visibility:='staff';message:=trim(p_data->>'body');
    else raise exception 'Unknown request action.';
  end case;

  if p_action in ('confirm','feedback','needs_help') then
    rating:=(p_data->>'rating')::integer;feedback:=nullif(trim(p_data->>'comment'),'');
    if rating is not null and rating not between 1 and 5 then raise exception 'Choose a rating from 1 to 5.'; end if;
    if length(coalesce(feedback,''))>1000 then raise exception 'Keep feedback under 1000 characters.'; end if;
    if p_action='feedback' and rating is null and feedback is null then raise exception 'Add a rating or a comment.'; end if;
    if rating is not null or feedback is not null then r.feedback_rating:=rating;r.feedback_comment:=feedback;r.feedback_at:=clock_timestamp();extra:=extra||jsonb_build_object('feedback_rating',rating,'feedback_comment',feedback);end if;
  end if;
  if jsonb_array_length(files)>0 and p_action not in ('message','note','outcome') then raise exception 'Files cannot be attached to this action.'; end if;
  for file in select value from jsonb_array_elements(files) loop
    file_path:=file->>'path';
    if coalesce(file_path,'') not like r.id::text||'/'||actor::text||'/%'
      or length(coalesce(file->>'name','')) not between 1 and 200
      or coalesce(file->>'type','') not in ('image/jpeg','image/png','image/webp','application/pdf')
      or coalesce((file->>'size')::bigint,0) not between 1 and 5242880
      or not exists(select 1 from storage.objects where bucket_id='technician-request-files' and name=file_path)
    then raise exception 'The attachment is invalid or not uploaded by you.';end if;
  end loop;
  if p_action not in ('message','note') then
    r.tracking_version:=r.tracking_version+1;r.updated_at:=clock_timestamp();
    update public.technician_requests set status=r.status,tracking_version=r.tracking_version,updated_at=r.updated_at,
      technician_name=r.technician_name,technician_phone=r.technician_phone,visit_start=r.visit_start,visit_end=r.visit_end,
      arrived_at=r.arrived_at,work_outcome=r.work_outcome,work_summary=r.work_summary,confirmed_at=r.confirmed_at,
      feedback_rating=r.feedback_rating,feedback_comment=r.feedback_comment,feedback_at=r.feedback_at,decision_reason=r.decision_reason where id=r.id;
  end if;
  insert into public.technician_request_updates(request_id,author_id,author_role,command_id,action,visibility,body,from_status,to_status,details,attachments)
  values(r.id,actor,case when staff then 'staff' else 'vendor' end,p_command_id,p_action,visibility,message,previous_status,r.status,extra,files) returning id into event_id;
  insert into public.audit_log(actor_id,action,target) values(actor,'technician_'||p_action,r.id::text);
  if visibility='public' then
    if staff then
      with created as (
        insert into public.notifications(user_id,kind,ref_id,text) values(r.owner_id,'request_technician_update',r.id,
          case when p_action='message' then 'RIGR sent a message about your technician request.' else 'Your technician request has a new visit update.' end) returning id,user_id,kind,ref_id,text
      ) insert into public.notification_outbox(notification_id,user_id,kind,ref_id,text) select id,user_id,kind,ref_id,text from created;
    else
      with created as (
        insert into public.notifications(user_id,kind,ref_id,text)
        select id,'admin_technician',r.id,'A vendor updated a technician request.' from public.profiles where role in ('admin','super_admin') and status='approved' and id<>actor returning id,user_id,kind,ref_id,text
      ) insert into public.notification_outbox(notification_id,user_id,kind,ref_id,text) select id,user_id,kind,ref_id,text from created;
    end if;
  end if;
  return to_jsonb(r);
end $$;
revoke all on function public.update_technician_request(uuid,integer,text,jsonb,uuid) from public,anon;
grant execute on function public.update_technician_request(uuid,integer,text,jsonb,uuid) to authenticated;

-- Keep all non-terminal tracking stages in duplicate-open-request protection.
create or replace function public.has_open_request(tbl text,eid uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if tbl='technician_requests' then return exists(select 1 from public.technician_requests where equipment_id=eid and status in ('requested','assigned','scheduled','on_site','awaiting_confirmation'));
  else return exists(select 1 from public.operator_requests where equipment_id=eid and status in ('requested','matching'));end if;
end $$;
-- Preserve the existing cancellation API for old clients, but route technician cancellation through the same state machine.
create or replace function public.cancel_benefit_request(request_kind text,request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare requester uuid:=auth.uid(); r public.technician_requests%rowtype;
begin
  if requester is null then return false;end if;
  case request_kind
    when 'technician' then
      select * into r from public.technician_requests where id=request_id and owner_id=requester for update;
      if not found then return false;end if;
      if r.status='cancelled' then return true;end if;
      if r.status not in ('requested','assigned','scheduled') then return false;end if;
      perform public.update_technician_request(r.id,r.tracking_version,'cancel','{}',gen_random_uuid());return true;
    when 'operator' then update public.operator_requests set status='cancelled' where id=request_id and owner_id=requester and status in ('requested','matching');
      return found or exists(select 1 from public.operator_requests where id=request_id and owner_id=requester and status='cancelled');
    when 'parking' then update public.parking_requests set status='cancelled' where id=request_id and owner_id=requester and status='requested';
      return found or exists(select 1 from public.parking_requests where id=request_id and owner_id=requester and status='cancelled');
    else return false;
  end case;
end $$;
revoke all on function public.cancel_benefit_request(text,uuid) from public,anon;
grant execute on function public.cancel_benefit_request(text,uuid) to authenticated;
-- Realtime never bypasses RLS. Private notes remain invisible to vendors.
do $$begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.technician_request_updates; exception when duplicate_object then null; end;
  end if;
end $$;
notify pgrst,'reload schema';
commit;
