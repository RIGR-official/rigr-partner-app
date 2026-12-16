-- Keep browser and installed-app session lifetimes separate.
create table if not exists public.rigr_session_policies (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_type text not null check (client_type in ('browser', 'installed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rigr_session_policies enable row level security;
revoke all on public.rigr_session_policies from public, anon, authenticated;

create or replace function public.rigr_session_deadline(p_user uuid, p_session uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select case
    when sp.client_type = 'installed' then s.created_at + interval '10 years'
    when p.role in ('admin', 'super_admin') then s.created_at + interval '2 days'
    when p.role in ('kyc', 'moderator', 'expert') then s.created_at + interval '24 hours'
    else s.created_at + interval '72 hours'
  end
  from auth.sessions s
  left join public.profiles p on p.id = s.user_id
  left join public.rigr_session_policies sp on sp.session_id = s.id and sp.user_id = p_user
  where s.id = p_session and s.user_id = p_user;
$$;

revoke all on function public.rigr_session_deadline(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rigr_session_deadline(uuid, uuid) to service_role;
notify pgrst, 'reload schema';
