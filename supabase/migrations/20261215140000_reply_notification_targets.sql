-- Reply notifications keep both the thread and exact message target.
alter table public.notifications add column if not exists message_id uuid;

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  ref_id uuid,
  message_id uuid,
  text text not null,
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists notification_outbox_pending_idx
  on public.notification_outbox (next_attempt_at, created_at) where sent_at is null;
alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from public, anon, authenticated;

create or replace function public.claim_notification_outbox(p_limit int default 50)
returns setof public.notification_outbox
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with candidates as (
    select o.id
    from public.notification_outbox o
    where o.sent_at is null
      and o.next_attempt_at <= now()
      and (o.locked_at is null or o.locked_at < now() - interval '5 minutes')
    order by o.created_at
    limit greatest(1, least(coalesce(p_limit, 50), 100))
    for update skip locked
  ), claimed as (
    update public.notification_outbox o
       set locked_at = now(), attempts = o.attempts + 1
      from candidates c
     where o.id = c.id
    returning o.*
  )
  select * from claimed;
end;
$$;

revoke all on function public.claim_notification_outbox(int) from public, anon, authenticated;
grant execute on function public.claim_notification_outbox(int) to service_role;
