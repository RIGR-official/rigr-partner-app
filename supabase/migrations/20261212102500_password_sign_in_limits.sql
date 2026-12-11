-- Shared lockout for the RIGR email/password login endpoint.
create table if not exists public.rigr_password_attempts (
  subject_key text primary key,
  failures integer not null default 0,
  updated_at timestamptz not null default clock_timestamp(),
  locked_until timestamptz,
  active_attempt uuid,
  active_until timestamptz
);
alter table public.rigr_password_attempts enable row level security;
revoke all on public.rigr_password_attempts from public, anon, authenticated;
grant select, delete on public.rigr_password_attempts to service_role;
create index if not exists rigr_password_attempts_updated_at_idx on public.rigr_password_attempts(updated_at);

create or replace function public.rigr_password_attempt(
  p_subject text, p_attempt uuid, p_result text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  attempt public.rigr_password_attempts%rowtype;
  checked_at timestamptz;
  failure_count integer;
begin
  if p_subject is null or p_subject !~ '^[0-9a-f]{64}$' or p_attempt is null
      or p_result is null or p_result not in ('start', 'invalid', 'success', 'cancel') then
    raise exception 'Invalid password attempt';
  end if;

  if p_result = 'start' then
    insert into public.rigr_password_attempts(subject_key) values (p_subject) on conflict do nothing;
  end if;
  select * into attempt from public.rigr_password_attempts where subject_key = p_subject for update;
  checked_at := clock_timestamp();

  if p_result = 'start' then
    if attempt.locked_until > checked_at then
      return jsonb_build_object('retry_after', ceil(extract(epoch from attempt.locked_until - checked_at))::integer);
    end if;
    if attempt.active_until > checked_at then
      return jsonb_build_object('in_progress', true);
    end if;
    update public.rigr_password_attempts
      set failures = case when attempt.locked_until is not null
                          or attempt.updated_at <= checked_at - interval '2 minutes'
                          then 0 else attempt.failures end,
          locked_until = null, active_attempt = p_attempt, active_until = checked_at + interval '45 seconds'
      where subject_key = p_subject;
    return jsonb_build_object('allowed', true);
  end if;

  if attempt.active_attempt is distinct from p_attempt then return null; end if;
  if p_result = 'success' then
    update public.rigr_password_attempts
      set failures = 0, updated_at = checked_at, locked_until = null, active_attempt = null, active_until = null
      where subject_key = p_subject;
  elsif p_result = 'invalid' then
    failure_count := attempt.failures + 1;
    update public.rigr_password_attempts
      set failures = failure_count, updated_at = checked_at, active_attempt = null, active_until = null,
          locked_until = case when failure_count >= 5 then checked_at + interval '2 minutes' end
      where subject_key = p_subject;
    return jsonb_build_object('attempts_left', greatest(0, 5 - failure_count), 'retry_after', case when failure_count >= 5 then 120 else 0 end);
  else
    update public.rigr_password_attempts set active_attempt = null, active_until = null where subject_key = p_subject;
  end if;
  return jsonb_build_object('recorded', true);
end $$;

revoke execute on function public.rigr_password_attempt(text, uuid, text) from public, anon, authenticated;
grant execute on function public.rigr_password_attempt(text, uuid, text) to service_role;
notify pgrst, 'reload schema';
