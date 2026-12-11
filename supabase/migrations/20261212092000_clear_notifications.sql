alter table public.notifications enable row level security;
revoke delete on public.notifications from public, anon;
grant delete on public.notifications to authenticated;

drop policy if exists n_own_delete on public.notifications;
create policy n_own_delete on public.notifications
  for delete to authenticated
  using (user_id = (select auth.uid()));

notify pgrst, 'reload schema';
