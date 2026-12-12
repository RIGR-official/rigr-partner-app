-- Adds review provenance and submission count to vendor profiles.
-- Safe to run after the base schema or on an existing project.
alter table public.profiles
  add column if not exists rejection_source text,
  add column if not exists reviewed_by uuid references public.profiles(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists created_by uuid references public.profiles(id),
  add column if not exists registration_attempts integer not null default 0;

alter table public.profiles
  drop constraint if exists profiles_rejection_source_check;

alter table public.profiles
  add constraint profiles_rejection_source_check
  check (rejection_source in ('ai', 'admin') or rejection_source is null);

alter table public.profiles
  drop constraint if exists profiles_registration_attempts_check;

alter table public.profiles
  add constraint profiles_registration_attempts_check
  check (registration_attempts >= 0);

update public.profiles p
set registration_attempts = greatest(
  coalesce(p.registration_attempts, 0),
  (select count(*)::integer from public.vendor_review_attempts a where a.owner_id = p.id)
)
where p.registration_attempts = 0
  and p.status in ('pending', 'approved', 'rejected')
  and p.role in ('owner', 'vendor')
  and p.created_by is null;

create index if not exists profiles_reviewed_by_idx on public.profiles(reviewed_by);
create index if not exists profiles_created_by_idx on public.profiles(created_by);

create or replace function public.count_vendor_registration_submission() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' and old.status is distinct from 'pending'
     and new.role in ('owner', 'vendor') and new.created_by is null then
    new.registration_attempts := coalesce(old.registration_attempts, 0) + 1;
  end if;
  return new;
end $$;

drop trigger if exists vendor_review_attempt_count on public.vendor_review_attempts;
drop trigger if exists vendor_registration_submission_count on public.profiles;
create trigger vendor_registration_submission_count
before update of status on public.profiles
for each row execute function public.count_vendor_registration_submission();
