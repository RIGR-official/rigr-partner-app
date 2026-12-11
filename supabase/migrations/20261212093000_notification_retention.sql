create extension if not exists pg_cron;

create index if not exists notifications_created_at_idx
  on public.notifications (created_at);

-- Expire each saved notification 48 hours after creation, whether read or unread.
select cron.schedule(
  'rigr-delete-expired-notifications',
  '* * * * *',
  $$delete from public.notifications where created_at <= now() - interval '48 hours'$$
);
