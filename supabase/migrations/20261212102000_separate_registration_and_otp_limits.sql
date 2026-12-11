-- Keep the registration lock and OTP resend cooldown independent.
create or replace function public.rigr_reserve_auth_attempt(
  p_scope text, p_keys text[], p_request uuid, p_limit integer, p_cooldown integer
) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  subject text;
  earliest timestamptz;
  latest timestamptz;
  attempts integer;
  wait_seconds integer := 0;
  checked_at timestamptz;
begin
  if p_scope is null or p_scope not in ('email_otp', 'email_notice', 'whatsapp_otp', 'whatsapp_verify_ip', 'vendor_registration')
     or coalesce(cardinality(p_keys), 0) not between 1 and 2
     or exists (select 1 from unnest(p_keys) k where k is null or k !~ '^[0-9a-f]{64}$')
     or p_request is null or (p_limit is not null and p_limit not between 1 and 600)
     or coalesce(p_cooldown, -1) not between 0 and 3600 then
    raise exception 'Invalid auth attempt';
  end if;

  -- Lock in a stable order so an email and a phone can share a single decision.
  for subject in select distinct k from unnest(p_keys) k order by k loop
    perform pg_advisory_xact_lock(hashtextextended(p_scope || ':' || subject, 0));
  end loop;
  checked_at := clock_timestamp();

  for subject in select distinct k from unnest(p_keys) k loop
    if exists (select 1 from public.rigr_auth_attempts a
               where a.scope = p_scope and a.subject_key = subject and a.request_key = p_request
                 and a.attempted_at > checked_at - interval '1 hour') then
      return -1;
    end if;

    select count(*), min(a.attempted_at), max(a.attempted_at) into attempts, earliest, latest
      from public.rigr_auth_attempts a
      where a.scope = p_scope and a.subject_key = subject and a.attempted_at > checked_at - interval '1 hour';
    if p_limit is not null and attempts >= p_limit then
      wait_seconds := greatest(wait_seconds, ceil(extract(epoch from earliest + interval '1 hour' - checked_at))::integer);
    elsif latest is not null and p_cooldown > 0 then
      wait_seconds := greatest(wait_seconds, ceil(extract(epoch from latest + make_interval(secs => p_cooldown) - checked_at))::integer);
    end if;
  end loop;

  if wait_seconds > 0 then return wait_seconds; end if;
  insert into public.rigr_auth_attempts (scope, subject_key, request_key, attempted_at)
    select p_scope, k, p_request, checked_at from (select distinct k from unnest(p_keys) k) keys;
  return 0;
end $$;

create or replace function public.begin_vendor_review(p_owner uuid) returns jsonb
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
begin
  -- Serialize review submissions so overlapping identities cannot both be first.
  perform pg_advisory_xact_lock(171072, 1);
  select * into p from public.profiles where id = p_owner for update;
  if not found or p.role not in ('owner', 'vendor') then return jsonb_build_object('mode', 'unavailable'); end if;
  if p.status in ('approved', 'pending') then return jsonb_build_object('mode', p.status); end if;
  if p.status not in ('draft', 'rejected') then return jsonb_build_object('mode', 'unavailable'); end if;

  if coalesce(trim(p.business_name), '') = '' or coalesce(trim(p.email), '') = ''
      or coalesce(trim(coalesce(p.contact_mobile, p.mobile)), '') = '' or p.alias_id is null
      or exists (
        select 1 from unnest(array['pan', 'gst', 'cheque', 'address']) as required(kind)
        where not exists (
          select 1 from public.kyc_documents d
          where d.owner_id = p.id and d.kind = required.kind
        )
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
    or exists (
      select 1 from public.vendor_review_attempts a
      where a.owner_id = p.id or a.fingerprints && identifiers
    )
    or exists (
      select 1 from public.profiles other
      where other.id <> p.id and other.status in ('pending','approved','rejected','suspended')
      and other.role in ('owner', 'vendor')
      and public.vendor_review_fingerprints(other.email, coalesce(other.contact_mobile, other.mobile), other.pan, other.gstin) && identifiers
    );

  insert into public.vendor_review_attempts(owner_id, fingerprints) values (p.id, identifiers) returning id into attempt;
  update public.profiles set status = 'pending', reject_reason = null where id = p.id;
  if repeat_submission then return jsonb_build_object('mode', 'manual'); end if;
  return jsonb_build_object('mode', 'ai', 'attempt_id', attempt);
end $$;

create or replace function public.guard_profile_update() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if is_staff(array['admin','kyc']) then
    if not is_super_admin() then new.role := old.role; end if;
    return new;
  end if;
  new.role := old.role;
  new.strikes := old.strikes;
  new.muted_until := old.muted_until;
  new.reject_reason := old.reject_reason;
  new.alias_id := old.alias_id;
  new.alias_refreshes := old.alias_refreshes;
  new.mobile := old.mobile;                      -- the login number can never be changed from the app
  if old.status in ('pending','approved','suspended') then   -- identity details are frozen once submitted
    new.business_name := old.business_name; new.pan := old.pan; new.gstin := old.gstin;
    new.contact_mobile := old.contact_mobile;
  end if;
  new.status := old.status;                      -- vendor review starts through the rate-limited backend
  return new;
end $$;

do $$
begin
  if to_regprocedure('public.submit_owner_for_review()') is not null then
    revoke execute on function public.submit_owner_for_review() from public, anon, authenticated;
  end if;
end $$;

notify pgrst, 'reload schema';
