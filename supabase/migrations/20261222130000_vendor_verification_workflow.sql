alter table public.vendor_review_attempts add column if not exists verification_report jsonb;

-- Evidence from an independent identity/authorization check, issued by a trusted backend.
create table if not exists public.vendor_authority_evidence (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  application_snapshot jsonb not null,
  expires_at timestamptz not null
);
alter table public.vendor_authority_evidence enable row level security;
revoke all on public.vendor_authority_evidence from public, anon, authenticated;
grant select, insert, update, delete on public.vendor_authority_evidence to service_role;

create table if not exists public.vendor_verification_retries (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  snapshot jsonb not null,
  attempts integer not null default 0,
  retry_at timestamptz not null default clock_timestamp() + interval '5 minutes'
);
alter table public.vendor_verification_retries enable row level security;
revoke all on public.vendor_verification_retries from public, anon, authenticated;
grant select (owner_id, retry_at) on public.vendor_verification_retries to authenticated;
grant all on public.vendor_verification_retries to service_role;
drop policy if exists vendor_read_verification_retry on public.vendor_verification_retries;
create policy vendor_read_verification_retry on public.vendor_verification_retries for select to authenticated
  using (owner_id = auth.uid());

create or replace function public.claim_vendor_verification_retries(p_limit integer default 2)
returns setof public.vendor_verification_retries
language sql security definer set search_path = public as $$
  with due as (
    select owner_id from public.vendor_verification_retries where retry_at <= clock_timestamp()
    order by retry_at limit least(greatest(coalesce(p_limit, 2), 1), 10) for update skip locked
  )
  update public.vendor_verification_retries retry set attempts = retry.attempts + 1,
    retry_at = clock_timestamp() + interval '15 minutes'
  from due where retry.owner_id = due.owner_id returning retry.*
$$;
revoke all on function public.claim_vendor_verification_retries(integer) from public, anon, authenticated;
grant execute on function public.claim_vendor_verification_retries(integer) to service_role;

grant select (id, owner_id, submitted_at, verification_report) on public.vendor_review_attempts to authenticated;
drop policy if exists vendor_verification_staff_read on public.vendor_review_attempts;
create policy vendor_verification_staff_read on public.vendor_review_attempts for select to authenticated
  using (public.is_staff(array['admin','kyc']));

-- Serialize uploaded document changes with the submission check.
create or replace function public.guard_registration_document_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  owner uuid := case when tg_op = 'DELETE' then old.owner_id else new.owner_id end;
  application_status text;
begin
  if auth.uid() is null or public.is_staff(array['admin','kyc']) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.owner_id is distinct from new.owner_id then
    raise exception 'A document cannot be moved to another application';
  end if;
  select status into application_status from public.profiles where id = owner for update;
  if application_status not in ('draft','rejected') then
    raise exception 'Documents cannot be changed while the application is under review or approved';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if split_part(new.path, '/', 1) <> owner::text then raise exception 'Invalid application document path'; end if;
  return new;
end $$;
drop trigger if exists registration_document_change on public.kyc_documents;
create trigger registration_document_change before insert or update or delete on public.kyc_documents
for each row execute function public.guard_registration_document_change();

create or replace function public.submit_vendor_verification(
  p_owner uuid, p_snapshot jsonb, p_decision text, p_report jsonb, p_reason text default null, p_step integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  vendor public.profiles%rowtype;
  snapshot jsonb;
  required_kinds text[];
  identifiers text[];
  repeated boolean;
  attempt uuid;
  notification uuid;
  outcome text;
  latest_attempt timestamptz;
  previous_attempt timestamptz;
  previous_issue text;
begin
  perform pg_advisory_xact_lock(171072, 1);
  select * into vendor from public.profiles where id = p_owner for update;
  if not found or vendor.role not in ('owner','vendor') then return jsonb_build_object('mode', 'unavailable'); end if;
  if vendor.status in ('approved','pending') then return jsonb_build_object('mode', vendor.status); end if;
  if vendor.status not in ('draft','rejected') then return jsonb_build_object('mode', 'unavailable'); end if;
  if p_decision is null or p_decision not in ('eligible','manual','correction','retry') then raise exception 'Invalid verification decision'; end if;

  select jsonb_build_object('pan', vendor.pan, 'gstin', vendor.gstin, 'business_name', vendor.business_name,
    'mobile', coalesce(vendor.contact_mobile, vendor.mobile), 'verified_mobile', vendor.mobile,
    'alias_id', vendor.alias_id, 'status', vendor.status,
    'documents', coalesce(jsonb_object_agg(d.id, jsonb_build_object('kind', d.kind, 'path', d.path)), '{}'::jsonb))
  into snapshot from public.kyc_documents d where d.owner_id = p_owner;
  if snapshot is distinct from p_snapshot then return jsonb_build_object('mode', 'changed'); end if;
  required_kinds := case when coalesce(btrim(vendor.gstin), '') <> ''
    then array['pan','gst','cheque'] else array['pan','cheque','address'] end;
  if coalesce(btrim(vendor.business_name), '') = '' or vendor.alias_id is null
      or coalesce(btrim(coalesce(vendor.contact_mobile, vendor.mobile)), '') = ''
      or exists (select 1 from unnest(required_kinds) as required(kind)
        where not exists (select from public.kyc_documents d where d.owner_id = vendor.id and d.kind = required.kind)) then
    return jsonb_build_object('mode', 'incomplete');
  end if;
  if p_decision = 'retry' then
    insert into public.vendor_verification_retries(owner_id, snapshot) values (p_owner, snapshot)
    on conflict (owner_id) do update set snapshot = excluded.snapshot, attempts = 0, retry_at = excluded.retry_at
    where vendor_verification_retries.snapshot is distinct from excluded.snapshot;
    return jsonb_build_object('mode', 'retry');
  end if;

  identifiers := public.vendor_review_fingerprints(vendor.email, coalesce(vendor.contact_mobile, vendor.mobile), vendor.pan, vendor.gstin);
  select a.verification_report->>'reason' into previous_issue from public.vendor_review_attempts a
    where a.owner_id = p_owner and a.verification_report->>'outcome' = 'correction' order by a.submitted_at desc limit 1;
  repeated := vendor.status = 'rejected' or exists (
    select from public.vendor_review_attempts a where a.owner_id = vendor.id or a.fingerprints && identifiers
  ) or exists (
    select from public.profiles other where other.id <> vendor.id and other.role in ('owner','vendor')
      and other.status in ('pending','approved','rejected','suspended')
      and public.vendor_review_fingerprints(other.email, coalesce(other.contact_mobile, other.mobile), other.pan, other.gstin) && identifiers
  );
  select max(recent.submitted_at), min(recent.submitted_at) into latest_attempt, previous_attempt
  from (select a.submitted_at from public.vendor_review_attempts a
    where a.submitted_at > clock_timestamp() - interval '2 hours' and (a.owner_id = p_owner or a.fingerprints && identifiers)
    order by a.submitted_at desc limit 2) recent having count(*) = 2;
  if latest_attempt > clock_timestamp() - interval '1 hour' and previous_attempt > latest_attempt - interval '1 hour' then
    return jsonb_build_object('mode', 'rate_limited', 'retry_after',
      greatest(1, ceil(extract(epoch from latest_attempt + interval '1 hour' - clock_timestamp()))::integer));
  end if;
  outcome := 'manual';
  if not repeated and coalesce(btrim(vendor.gstin), '') <> '' then
    if p_decision = 'correction' and coalesce(btrim(p_reason), '') <> '' then outcome := 'correction'; end if;
    if p_decision = 'eligible' and exists (select from public.vendor_authority_evidence evidence
      where evidence.owner_id = p_owner and evidence.application_snapshot = snapshot and evidence.expires_at > clock_timestamp()) then
      outcome := 'approved';
    end if;
  end if;

  insert into public.vendor_review_attempts(owner_id, fingerprints, verification_report)
  values (p_owner, identifiers, coalesce(p_report, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
    'outcome', outcome, 'reason', case when outcome = 'correction' then p_reason end, 'previous_issue', previous_issue)))
  returning id into attempt;
  update public.profiles set
    status = case outcome when 'correction' then 'rejected' when 'approved' then 'approved' else 'pending' end,
    role = case when outcome = 'approved' then 'vendor' else vendor.role end,
    registration_attempts = vendor.registration_attempts + 1,
    reject_reason = case when outcome = 'correction' then p_reason end,
    rejection_source = case when outcome = 'correction' then 'ai' end,
    reviewed_at = case when outcome <> 'manual' then clock_timestamp() end,
    reviewed_by = null where id = p_owner;

  if outcome = 'correction' then
    insert into public.notifications(user_id, kind, ref_id, text)
    values (p_owner, 'registration_correction', attempt, p_reason) returning id into notification;
  end if;
  delete from public.vendor_verification_retries where owner_id = p_owner;
  return jsonb_build_object('mode', outcome, 'reason', case when outcome = 'correction' then p_reason end,
    'step', p_step, 'notification_id', notification);
end $$;
revoke all on function public.submit_vendor_verification(uuid,jsonb,text,jsonb,text,integer) from public, anon, authenticated;
grant execute on function public.submit_vendor_verification(uuid,jsonb,text,jsonb,text,integer) to service_role;

-- The legacy client RPC bypassed verification and review attempt recording.
revoke execute on function public.submit_owner_for_review() from authenticated;
notify pgrst, 'reload schema';
