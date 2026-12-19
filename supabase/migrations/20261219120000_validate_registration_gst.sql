-- GST submissions must be validated by the backend against the saved GSTIN/PAN.
-- Replace the old signature to avoid an ambiguous PostgREST RPC overload.
drop function if exists public.begin_vendor_review(uuid);

create or replace function public.begin_vendor_review(
  p_owner uuid, p_verified_gstin text default null, p_verified_pan text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles%rowtype;
  identifiers text[];
  repeat_submission boolean;
  attempt uuid;
  checked_at timestamptz;
  latest_attempt timestamptz;
  previous_attempt timestamptz;
  contact_fingerprints text[];
  required_kinds text[];
begin
  perform pg_advisory_xact_lock(171072, 1);
  select * into p from public.profiles where id = p_owner for update;
  if not found or p.role not in ('owner', 'vendor') then return jsonb_build_object('mode', 'unavailable'); end if;
  if p.status in ('approved', 'pending') then return jsonb_build_object('mode', p.status); end if;
  if p.status not in ('draft', 'rejected') then return jsonb_build_object('mode', 'unavailable'); end if;

  -- Only the backend can provide this proof, after checking the live provider.
  -- Compare under the profile lock so an edit during the HTTP lookup cannot pass.
  if coalesce(trim(p.gstin), '') <> '' and (
      p_verified_gstin is null or p_verified_pan is null
      or upper(regexp_replace(p.gstin, '\s', '', 'g')) <> p_verified_gstin
      or upper(regexp_replace(coalesce(p.pan, ''), '\s', '', 'g')) <> p_verified_pan
  ) then return jsonb_build_object('mode', 'gst_changed'); end if;

  required_kinds := case when coalesce(trim(p.gstin), '') <> ''
    then array['pan', 'gst', 'cheque'] else array['pan', 'cheque', 'address'] end;
  if coalesce(trim(p.business_name), '') = ''
      or coalesce(trim(coalesce(p.contact_mobile, p.mobile)), '') = '' or p.alias_id is null
      or exists (
        select 1 from unnest(required_kinds) as required(kind)
        where not exists (select 1 from public.kyc_documents d where d.owner_id = p.id and d.kind = required.kind)
      ) then
    return jsonb_build_object('mode', 'incomplete');
  end if;

  checked_at := clock_timestamp();
  contact_fingerprints := public.vendor_review_fingerprints(p.email, coalesce(p.contact_mobile, p.mobile), null, null);
  select max(recent.submitted_at), min(recent.submitted_at)
    into latest_attempt, previous_attempt
    from (
      select a.submitted_at
      from public.vendor_review_attempts a
      where a.submitted_at > checked_at - interval '2 hours'
        and (a.owner_id = p.id or a.fingerprints && contact_fingerprints)
      order by a.submitted_at desc
      limit 2
    ) recent
    having count(*) = 2;
  if latest_attempt > checked_at - interval '1 hour'
     and previous_attempt > latest_attempt - interval '1 hour' then
    return jsonb_build_object('mode', 'rate_limited', 'retry_after',
      ceil(extract(epoch from latest_attempt + interval '1 hour' - checked_at))::integer);
  end if;

  identifiers := public.vendor_review_fingerprints(p.email, coalesce(p.contact_mobile, p.mobile), p.pan, p.gstin);
  repeat_submission := p.status = 'rejected'
    or exists (select 1 from public.vendor_review_attempts a where a.owner_id = p.id or a.fingerprints && identifiers)
    or exists (
      select 1 from public.profiles other
      where other.id <> p.id and other.status in ('pending', 'approved', 'rejected', 'suspended')
        and other.role in ('owner', 'vendor')
        and public.vendor_review_fingerprints(other.email, coalesce(other.contact_mobile, other.mobile), other.pan, other.gstin) && identifiers
    );

  insert into public.vendor_review_attempts(owner_id, fingerprints) values (p.id, identifiers) returning id into attempt;
  update public.profiles set status = 'pending', reject_reason = null, rejection_source = null,
    reviewed_by = null, reviewed_at = null where id = p.id;
  if repeat_submission then return jsonb_build_object('mode', 'manual'); end if;
  return jsonb_build_object('mode', 'ai', 'attempt_id', attempt);
end $$;

revoke all on function public.begin_vendor_review(uuid, text, text) from public, anon, authenticated;
grant execute on function public.begin_vendor_review(uuid, text, text) to service_role;

create or replace function public.submit_owner_for_review() returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p public.profiles%rowtype;
  required_kinds text[];
begin
  if me is null then raise exception 'Sign in to submit your application'; end if;
  select * into p from public.profiles where id = me for update;
  if not found then raise exception 'Your vendor profile could not be found'; end if;
  if p.status not in ('draft', 'rejected') then raise exception 'This application has already been submitted'; end if;
  if coalesce(trim(p.gstin), '') <> '' then
    raise exception 'Submit through the application to validate your GST number before review';
  end if;
  required_kinds := case when coalesce(trim(p.gstin), '') <> ''
    then array['pan', 'gst', 'cheque'] else array['pan', 'cheque', 'address'] end;
  if coalesce(trim(p.business_name), '') = '' or p.alias_id is null then
    raise exception 'Complete your business details and choose a community name before submitting';
  end if;
  if exists (
    select 1 from unnest(required_kinds) kind
    where not exists (select 1 from public.kyc_documents d where d.owner_id = me and d.kind = kind)
  ) then raise exception 'Upload all required business documents before submitting'; end if;
  update public.profiles set status = 'pending', reject_reason = null, rejection_source = null,
    reviewed_by = null, reviewed_at = null where id = me;
end $$;

revoke all on function public.submit_owner_for_review() from public, anon, authenticated;
grant execute on function public.submit_owner_for_review() to authenticated;

notify pgrst, 'reload schema';
