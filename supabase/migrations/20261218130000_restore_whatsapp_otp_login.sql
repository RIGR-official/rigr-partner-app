-- Restore vendor WhatsApp OTP login. Existing Auth accounts and passwords are preserved.
-- Node generates a six-digit code and stores only HMAC-SHA256(mobile:code, OTP_PEPPER).
begin;
create table if not exists public.otp_codes (
  mobile text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  sent_at timestamptz[] not null default '{}'
);
alter table public.otp_codes enable row level security;
revoke all on public.otp_codes from public, anon, authenticated;
grant select, insert, update, delete on public.otp_codes to service_role;
comment on column public.otp_codes.code_hash is 'Server-generated HMAC-SHA256 digest; never a plaintext OTP.';
create table if not exists public.rigr_auth_attempts (
  scope text not null, subject_key text not null, request_key uuid not null,
  attempted_at timestamptz not null, primary key (scope, subject_key, request_key)
);
alter table public.rigr_auth_attempts enable row level security;
revoke all on public.rigr_auth_attempts from public, anon, authenticated;
grant select, insert, delete on public.rigr_auth_attempts to service_role;
create index if not exists rigr_auth_attempts_subject_time_idx on public.rigr_auth_attempts(scope, subject_key, attempted_at desc);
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
  if p_scope is null or p_scope not in ('email_otp', 'email_notice', 'sms_otp', 'sms_verify_ip', 'whatsapp_otp', 'whatsapp_verify_ip', 'vendor_registration')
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
revoke all on function public.rigr_reserve_auth_attempt(text, text[], uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.rigr_reserve_auth_attempt(text, text[], uuid, integer, integer) to service_role;
create or replace function public.rigr_verify_whatsapp_code(p_mobile text, p_code_hash text)
returns text language plpgsql security invoker set search_path = '' as $$
declare challenge public.otp_codes%rowtype;
begin
  if p_mobile is null or p_mobile !~ '^91[6-9][0-9]{9}$'
     or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  select * into challenge from public.otp_codes where mobile = p_mobile for update;
  if not found then return 'invalid'; end if;
  if challenge.expires_at <= clock_timestamp() then
    delete from public.otp_codes where mobile = p_mobile;
    return 'invalid';
  end if;
  if challenge.attempts >= 5 then return 'locked'; end if;
  if challenge.code_hash is distinct from p_code_hash then
    update public.otp_codes set attempts = attempts + 1 where mobile = p_mobile;
    if challenge.attempts + 1 >= 5 then return 'locked'; end if;
    return 'invalid';
  end if;
  delete from public.otp_codes where mobile = p_mobile;
  return 'verified';
end $$;
revoke all on function public.rigr_verify_whatsapp_code(text, text) from public, anon, authenticated;
grant execute on function public.rigr_verify_whatsapp_code(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
