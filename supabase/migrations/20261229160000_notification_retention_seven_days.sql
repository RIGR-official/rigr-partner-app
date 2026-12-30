begin;

-- Keep read and unread notifications for seven days; check expiry every minute.
-- Replace the previous 48-hour job so both policies cannot run together.
create extension if not exists pg_cron;

create index if not exists notifications_created_at_idx
  on public.notifications (created_at);

do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'rigr-delete-expired-notifications';
end;
$$;

select cron.schedule(
  'rigr-delete-expired-notifications',
  '* * * * *',
  $cleanup$delete from public.notifications where created_at <= now() - interval '7 days'$cleanup$
);

commit;
