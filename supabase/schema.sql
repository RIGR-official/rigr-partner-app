-- RIGR Owners app: database schema, row-level security, and helper functions.
-- Run this once in the Supabase SQL editor of the NEW project created for this app.
-- Safe to re-run: every object uses "if not exists" or "create or replace".
-- NOT yet tested against a live Supabase project. Run it on a fresh project first.

create extension if not exists pgcrypto;

-- ============================================================ people
create table if not exists admin_users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  mobile text not null,
  role text not null default 'admin' check (role in ('admin', 'super_admin')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
alter table admin_users enable row level security;

create table if not exists alias_pool (
  id uuid primary key default gen_random_uuid(),
  alias text not null unique,
  status text not null default 'free' check (status in ('free','held','taken')),
  held_by uuid,
  held_until timestamptz,
  offered_at timestamptz,
  taken_by uuid
);

-- Names are unique ignoring capital letters, and a name that has been taken is final (see the trigger below).
create unique index if not exists alias_pool_alias_ci on alias_pool (lower(alias));

create or replace function alias_taken_is_final() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'A community name that was taken can never be removed or reused'; end if;
  if old.status = 'taken' and (new.status is distinct from 'taken' or new.alias is distinct from old.alias or new.taken_by is distinct from old.taken_by) then
    raise exception 'A community name that was taken can never be reused';
  end if;
  return new;
end $$;
drop trigger if exists alias_final on alias_pool;
create trigger alias_final before update or delete on alias_pool for each row when (old.status = 'taken') execute function alias_taken_is_final();

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  mobile text not null unique,
  contact_mobile text,
  registration_consent_at timestamptz,
  city text,
  business_name text,
  pan text,
  gstin text,
  email text,
  alias_id uuid references alias_pool(id),
  alias_refreshes int not null default 0,
  status text not null default 'draft' check (status in ('draft','pending','approved','rejected','suspended')),
  reject_reason text,
  rejection_source text check (rejection_source in ('ai','admin') or rejection_source is null),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_by uuid references profiles(id),
  registration_attempts integer not null default 0 check (registration_attempts >= 0),
  role text not null default 'owner' check (role in ('owner','vendor','admin','super_admin','kyc','moderator','expert')),
  lang text not null default 'en' check (lang in ('en','hi')),
  digest_opt_in boolean not null default true,
  created_at timestamptz not null default now()
);

-- Vendors authenticate by mobile and WhatsApp OTP. Contact email is optional
-- and may be shared by multiple vendor businesses.
alter table public.profiles alter column email drop not null;
comment on column public.profiles.email is 'Optional contact email. Vendor authentication uses the registered mobile number and WhatsApp OTP.';
drop index if exists public.profiles_vendor_email_lower_uidx;
create index if not exists profiles_vendor_contact_email_idx
  on public.profiles (lower(btrim(email)))
  where role in ('owner', 'vendor')
    and email is not null
    and btrim(email) <> '';

-- (the `authors` view is created further down, after the helper functions it uses)

create table if not exists kyc_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('pan','gst','cheque','address')),
  path text not null,
  original_name text,
  created_at timestamptz not null default now()
);

-- ============================================================ role helpers
create or replace function my_role() returns text language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

-- Staff roles must be signed in with two-step verification (aal2).
create or replace function is_staff(roles text[]) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and (role = any(roles) or role = 'super_admin'))
         and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create or replace function is_super_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'super_admin')
         and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create or replace function is_approved() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'approved')
$$;

-- Other owners may only ever see the alias, never the profile row.
create or replace view authors as
  select p.id, a.alias, (p.role = 'expert') as is_expert, (p.role in ('admin','super_admin')) as is_staff
  from profiles p join alias_pool a on a.id = p.alias_id
  where is_approved() or is_staff(array['admin','moderator','expert']);

-- ============================================================ equipment
create table if not exists equipment (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  type text not null,
  make_model text not null,
  capacity numeric,
  capacity_unit text,
  year int,
  city text,
  state text,
  monthly_rate numeric,               -- one monthly rate; diesel, driver stay and transport are excluded
  available boolean not null default true,
  disabled_by_admin boolean not null default false,
  disabled_by_owner boolean not null default false,
  status text not null default 'draft' check (status in ('draft','pending','live','rejected')),
  reject_reason text,
  review_note text,
  added_by_admin boolean not null default false,
  reg_number text,
  serial_number text,
  insurance_expiry date,
  fitness_expiry date,
  created_at timestamptz not null default now()
);

create table if not exists equipment_photos (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references equipment(id) on delete cascade,
  path text not null,
  original_name text,
  flagged boolean not null default false,
  flag_reason text,
  locked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table equipment_photos add column if not exists locked boolean not null default false;

create table if not exists equipment_proofs (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references equipment(id) on delete cascade,
  kind text not null check (kind in ('rc','insurance','invoice','rc_pending','insurance_pending','invoice_pending')),
  path text not null,
  original_name text,
  created_at timestamptz not null default now()
);
alter table equipment_proofs add column if not exists ai_decision text check (ai_decision in ('ACCEPT','REJECT'));
alter table equipment_proofs add column if not exists ai_reason text;
alter table equipment_proofs add column if not exists backend_verification_required boolean not null default false;
alter table equipment_proofs add column if not exists ai_checked_at timestamptz;
alter table equipment_proofs drop constraint if exists equipment_proofs_kind_check;
alter table equipment_proofs add constraint equipment_proofs_kind_check
  check (kind in ('rc','insurance','invoice','rc_pending','insurance_pending','invoice_pending'));

-- Go-live rule: at least 3 photos, a rate, and proof of ownership
-- (registration certificate, or current insurance plus the purchase invoice).
create or replace function equipment_ready(eid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select
    (select count(*) from equipment_photos where equipment_id = eid) >= 3
    and coalesce((select monthly_rate from equipment where id = eid), 0) > 0
    and (
      exists (select 1 from equipment_proofs where equipment_id = eid and kind = 'rc')
      or (exists (select 1 from equipment_proofs where equipment_id = eid and kind = 'insurance')
          and exists (select 1 from equipment_proofs where equipment_id = eid and kind = 'invoice'))
    )
$$;

create or replace function enforce_equipment_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- RIGR-created machines do not enter the owner approval queue. Once the
  -- required files are present, a pending legacy/admin submission is live.
  if coalesce(new.added_by_admin, false) and new.status = 'pending' then
    new.status := 'live';
    new.review_note := null;
  end if;
  if new.status in ('live','pending') and not equipment_ready(new.id) then
    raise exception 'A machine needs 3 photos, a rate and proof of ownership first';
  end if;
  return new;
end $$;

drop trigger if exists equipment_rules on equipment;
create trigger equipment_rules before update on equipment
  for each row when (new.status is distinct from old.status and new.status in ('live','pending'))
  execute function enforce_equipment_rules();

-- ============================================================ orders
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  equipment_id uuid references equipment(id) on delete set null,
  order_no text not null,
  erp_ref text,                        -- ERPNext document name, filled when the ERPNext link is switched on
  site_city text,
  site_type text,
  start_date date,
  end_date date,
  amount numeric,
  order_status text not null default 'confirmed' check (order_status in ('confirmed','in_progress','completed','cancelled')),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid')),
  advice_path text,
  advice_original_name text,
  created_at timestamptz not null default now()
);

-- ============================================================ requests
create table if not exists technician_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  equipment_id uuid references equipment(id) on delete cascade,
  problem_type text not null,
  details text,
  urgency text not null default 'planned',
  city text,
  preferred_time text,
  status text not null default 'requested' check (status in ('requested','assigned','visited','closed','declined','cancelled')),
  technician_name text,
  ack_due timestamptz,
  visit_due timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists operator_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  equipment_id uuid not null references equipment(id) on delete cascade,
  skill text,
  shift text,
  start_date date,
  duration text,
  city text,
  language text,
  notes text,
  show_success boolean not null default false,
  success_posted boolean not null default false,
  status text not null default 'requested' check (status in ('requested','matching','provided','closed','declined','cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists parking_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  map_url text,
  slots int not null default 0,
  max_days int not null default 7,
  active boolean not null default true
);

create table if not exists parking_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  equipment_id uuid references equipment(id) on delete set null,
  location_id uuid not null references parking_locations(id),
  from_date date not null,
  to_date date not null,
  status text not null default 'requested' check (status in ('requested','approved','declined','cancelled')),
  admin_note text,
  created_at timestamptz not null default now()
);

-- ============================================================ community
create table if not exists rooms (
  id text primary key,
  name text not null,
  description text,
  sort int not null default 0
);

create table if not exists threads (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references rooms(id),
  author_id uuid references profiles(id),          -- null for posts written by RIGR itself
  title text not null,
  body text not null,
  kind text not null default 'post' check (kind in ('post','expert','alert','success')),
  pinned boolean not null default false,
  replies_locked boolean not null default false,
  status text not null default 'ok' check (status in ('ok','held')),
  reply_count int not null default 0,
  last_activity timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists thread_mutes (
  user_id uuid references profiles(id) on delete cascade,
  thread_id uuid references threads(id) on delete cascade,
  primary key (user_id, thread_id)
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads(id) on delete cascade,
  parent_id uuid references messages(id) on delete set null,
  author_id uuid not null references profiles(id),
  body text not null,
  status text not null default 'ok' check (status in ('ok','held')),
  solved boolean not null default false,
  helpful_count int not null default 0,
  tagged uuid[] not null default '{}',
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists helpful_marks (
  message_id uuid references messages(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  primary key (message_id, user_id)
);

create table if not exists blocks (
  blocker_id uuid references profiles(id) on delete cascade,
  blocked_id uuid references profiles(id) on delete cascade,
  primary key (blocker_id, blocked_id)
);

-- Blocked messages keep a masked copy for general audit data and the original text for Admin/Super Admin review only.
create table if not exists moderation_events (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references profiles(id),
  masked_text text,
  original_text text,
  verdict text not null check (verdict in ('allow','hold','block')),
  category text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists moderation_events_recent_blocks_idx
  on public.moderation_events (author_id, created_at desc) where verdict = 'block';

create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references messages(id) on delete cascade,
  reporter_id uuid references profiles(id),
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null,
  ref_id uuid,
  message_id uuid,
  text text not null,                   -- generic wording only, never message text, rates or names
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists notification_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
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
  on notification_outbox (next_attempt_at, created_at) where sent_at is null;
alter table notification_outbox enable row level security;
revoke all on notification_outbox from public, anon, authenticated;

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique,
  keys jsonb not null,
  created_at timestamptz not null default now()
);

-- Real weekly enquiry counts by machine type. Filled by the admin, or later synced from ERPNext / the website forms.
create table if not exists enquiry_weekly (
  category text not null,
  week_start date not null,
  total int not null default 0,
  primary key (category, week_start)
);

create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  target text,
  created_at timestamptz not null default now()
);

-- ============================================================ server-only tables (no policies: only the service role can touch them)
create table if not exists otp_codes (
  mobile text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  sent_at timestamptz[] not null default '{}'
);
alter table otp_codes enable row level security;
revoke all on public.otp_codes from public, anon, authenticated;
grant select, insert, update, delete on public.otp_codes to service_role;
comment on column public.otp_codes.code_hash is 'Server-generated HMAC-SHA256 digest; never a plaintext OTP.';

create table if not exists usage_counter (
  month text primary key,
  calls int not null default 0
);
alter table usage_counter enable row level security;

create table if not exists job_runs (
  name text primary key,
  last_run timestamptz not null default 'epoch'
);
alter table job_runs enable row level security;

create table if not exists post_log (
  user_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists post_log_user_at on post_log(user_id, at desc);
alter table post_log enable row level security;

-- ============================================================ community name offers
-- First call reserves five available names; confirmation finalizes one atomically.
-- Offers are held for 24 hours so two owners never get the same name.
create or replace function public.offer_aliases() returns setof public.alias_pool
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); current_alias uuid; current_status text;
begin
  if me is null then raise exception 'Sign in before choosing a community name'; end if;
  select alias_id, status into current_alias, current_status from public.profiles where id = me for update;
  if not found then raise exception 'Your profile is not ready'; end if;
  if current_alias is not null then
    return query select * from public.alias_pool where id = current_alias and taken_by = me;
    return;
  end if;
  if current_status not in ('draft','rejected') then raise exception 'Your community name can no longer be changed'; end if;
  update public.alias_pool set status='free', held_by=null, held_until=null, offered_at=null
    where status='held' and held_until <= now();
  if not exists (select 1 from public.alias_pool where held_by=me and status='held' and held_until > now()) then
    update public.alias_pool set status='held', held_by=me, held_until=now()+interval '24 hours', offered_at=now()
      where id in (select id from public.alias_pool where status='free' order by random() limit 5 for update skip locked);
  end if;
  return query select * from public.alias_pool where held_by=me and status='held' and held_until > now() order by alias;
end $$;

create or replace function more_aliases() returns setof alias_pool language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); used int;
begin
  select alias_refreshes into used from profiles where id = me;
  if used < 2 then
    update alias_pool set status='held', held_by=me, held_until=now()+interval '24 hours', offered_at=now()
    where id in (select id from alias_pool where status='free' order by random() limit 5 for update skip locked);
    update profiles set alias_refreshes = alias_refreshes + 1 where id = me;
  end if;
  return query select * from alias_pool where held_by = me and status = 'held' order by offered_at desc, alias;
end $$;

create or replace function choose_alias(pick uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update alias_pool set status='taken', taken_by=auth.uid(), held_until=null
   where id = pick and held_by = auth.uid() and status='held';
  if not found then raise exception 'That name is no longer available'; end if;
  update profiles set alias_id = pick where id = auth.uid();
  update alias_pool set status='free', held_by=null, held_until=null, offered_at=null where held_by = auth.uid() and status='held';
end $$;

create or replace function public.claim_alias_by_name(p_alias text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); selected_id uuid; current_alias uuid; current_status text;
begin
  if me is null then raise exception 'Sign in before choosing a community name'; end if;
  select alias_id, status into current_alias, current_status from public.profiles where id=me for update;
  if not found then raise exception 'Your profile is not ready'; end if;
  if current_alias is not null then
    if exists (select 1 from public.alias_pool where id=current_alias and taken_by=me and lower(alias)=lower(trim(p_alias))) then return; end if;
    raise exception 'Your confirmed community name cannot be changed';
  end if;
  if current_status not in ('draft','rejected') then raise exception 'Your community name can no longer be changed'; end if;
  select id into selected_id from public.alias_pool
    where lower(alias)=lower(trim(p_alias)) and status='held' and held_by=me and held_until > now()
    for update;
  if selected_id is null then raise exception 'That community name is no longer available. Choose another.'; end if;
  update public.alias_pool set status='taken', taken_by=me, held_by=null, held_until=null where id=selected_id;
  update public.profiles set alias_id=selected_id where id=me;
  update public.alias_pool set status='free', held_by=null, held_until=null, offered_at=null where held_by=me and status='held';
end $$;
revoke all on function claim_alias_by_name(text) from public, anon;
grant execute on function claim_alias_by_name(text) to authenticated;
revoke all on function public.offer_aliases() from public, anon;
grant execute on function public.offer_aliases() to authenticated;

-- A vendor application is only added to the admin approval queue after all
-- required profile details, a community name, and the applicable KYC documents exist.
create or replace function submit_owner_for_review() returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  p profiles%rowtype;
  required_kinds text[];
begin
  if me is null then raise exception 'Sign in to submit your application'; end if;
  select * into p from profiles where id = me for update;
  if not found then raise exception 'Your vendor profile could not be found'; end if;
  if p.status not in ('draft','rejected') then raise exception 'This application has already been submitted'; end if;
  if coalesce(trim(p.gstin), '') <> '' then
    raise exception 'Submit through the application to validate your GST number before review';
  end if;
  required_kinds := case when coalesce(trim(p.gstin), '') <> ''
    then array['pan','gst','cheque'] else array['pan','cheque','address'] end;
  if coalesce(trim(p.business_name),'') = '' or p.alias_id is null then
    raise exception 'Complete your business details and choose a community name before submitting';
  end if;
  if exists (
    select 1 from unnest(required_kinds) kind
    where not exists (select 1 from kyc_documents d where d.owner_id = me and d.kind = kind)
  ) then raise exception 'Upload all required business documents before submitting'; end if;
  update profiles set status = 'pending', reject_reason = null, rejection_source = null,
    reviewed_by = null, reviewed_at = null where id = me;
end $$;
revoke all on function submit_owner_for_review() from public, anon, authenticated;

create or replace function owns_live_machine(eid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from equipment where id = eid and owner_id = auth.uid() and status = 'live')
$$;

create or replace function has_open_request(tbl text, eid uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
declare r boolean;
begin
  if tbl = 'technician_requests' then
    select exists (select 1 from technician_requests where equipment_id = eid and status in ('requested','assigned','visited')) into r;
  else
    select exists (select 1 from operator_requests where equipment_id = eid and status in ('requested','matching')) into r;
  end if;
  return r;
end $$;

-- ============================================================ row-level security
alter table alias_pool enable row level security;
alter table profiles enable row level security;
alter table kyc_documents enable row level security;
alter table equipment enable row level security;
alter table equipment_photos enable row level security;
alter table equipment_proofs enable row level security;
alter table orders enable row level security;
alter table technician_requests enable row level security;
alter table operator_requests enable row level security;
alter table parking_locations enable row level security;
alter table parking_requests enable row level security;
alter table rooms enable row level security;
alter table threads enable row level security;
alter table messages enable row level security;
alter table helpful_marks enable row level security;
alter table blocks enable row level security;
alter table moderation_events enable row level security;
alter table reports enable row level security;
alter table notifications enable row level security;
alter table push_subscriptions enable row level security;
alter table enquiry_weekly enable row level security;
alter table audit_log enable row level security;

-- Anonymous visitors get NOTHING from any table. The teaser comes from a server function.

drop policy if exists admin_users_super_only on admin_users;
create policy admin_users_super_only on admin_users for all using (is_super_admin()) with check (is_super_admin());

-- profiles: own row, and staff
drop policy if exists p_self_read on profiles;
create policy p_self_read on profiles for select using (id = auth.uid() or is_staff(array['admin','kyc','moderator']));
drop policy if exists p_self_insert on profiles;
create policy p_self_insert on profiles for insert with check (id = auth.uid() and role = 'owner' and status = 'draft');
drop policy if exists p_self_update on profiles;
create policy p_self_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Owners may change only their own details. Role and status are staff-only.
-- Runs as the caller (not the definer) so trusted server code and the alias functions pass through, while app users are held to the rules.
create or replace function guard_profile_update() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if is_staff(array['admin','kyc']) then
    if not is_super_admin() then new.role := old.role; end if;
    return new;
  end if;
  new.role := old.role;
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
drop trigger if exists profile_guard on profiles;
create trigger profile_guard before update on profiles for each row execute function guard_profile_update();

drop policy if exists p_staff_update on profiles;
create policy p_staff_update on profiles for update using (is_staff(array['admin','kyc'])) with check (is_staff(array['admin','kyc']));

drop policy if exists alias_read_own on alias_pool;
create policy alias_read_own on alias_pool for select using (held_by = auth.uid() or taken_by = auth.uid() or is_staff(array['admin','moderator']));
drop policy if exists alias_admin_all on alias_pool;
create policy alias_admin_all on alias_pool for all using (is_staff(array['admin'])) with check (is_staff(array['admin']));

drop policy if exists kyc_own on kyc_documents;
create policy kyc_own on kyc_documents for all using (owner_id = auth.uid() or is_staff(array['admin','kyc'])) with check (owner_id = auth.uid() or is_staff(array['admin','kyc']));

-- equipment: owner and admin only. Owners can create and edit, but never set 'live' (the trigger plus this check).
drop policy if exists eq_read on equipment;
create policy eq_read on equipment for select using (owner_id = auth.uid() or is_staff(array['admin']));
drop policy if exists eq_insert on equipment;
create policy eq_insert on equipment for insert with check ((owner_id = auth.uid() and status = 'draft' and not added_by_admin and is_approved()) or is_staff(array['admin']));
drop policy if exists eq_update on equipment;
create policy eq_update on equipment for update using (owner_id = auth.uid() or is_staff(array['admin']))
  with check (owner_id = auth.uid() or is_staff(array['admin']));
drop policy if exists eq_delete on equipment;
create policy eq_delete on equipment for delete using (owner_id = auth.uid() or is_staff(array['admin']));

-- Owners can switch availability freely. Any other edit to a live machine sends it back to review.
-- Only staff can mark a machine live, rejected, or change who owns it.
create or replace function guard_equipment_update() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if is_staff(array['admin']) or auth.role() = 'service_role' then return new; end if;
  new.owner_id := old.owner_id;
  new.added_by_admin := old.added_by_admin;
  new.reject_reason := old.reject_reason;
  if new.status in ('live','rejected') and new.status is distinct from old.status then new.status := old.status; end if;
  if old.status = 'live' and new.status = 'live' and (
       new.type is distinct from old.type or new.make_model is distinct from old.make_model
    or new.capacity is distinct from old.capacity or new.year is distinct from old.year
    or new.city is distinct from old.city or new.monthly_rate is distinct from old.monthly_rate) then
    new.status := 'pending';
  end if;
  return new;
end $$;
drop trigger if exists equipment_guard on equipment;
create trigger equipment_guard before update on equipment for each row execute function guard_equipment_update();

alter table equipment add column if not exists disabled_by_admin boolean not null default false;
alter table equipment add column if not exists disabled_by_owner boolean not null default false;
alter table equipment add column if not exists next_available_date date;
create or replace function guard_equipment_availability() returns trigger
language plpgsql security definer set search_path = public as $$
declare staff boolean := is_staff(array['admin']) or coalesce(auth.role() = 'service_role', false);
begin
  if not staff then
    if tg_op = 'INSERT' then
      if new.disabled_by_admin then raise exception 'Only RIGR can change an administrative disable'; end if;
    else
      if new.disabled_by_admin is distinct from old.disabled_by_admin then
        raise exception 'Only RIGR can change an administrative disable';
      end if;
      if old.disabled_by_admin and (new.available or new.disabled_by_owner is distinct from old.disabled_by_owner) then
        raise exception 'This machine is disabled by RIGR. Please contact RIGR support.';
      end if;
    end if;
  end if;
  if new.disabled_by_admin or new.disabled_by_owner then new.available := false; end if;
  return new;
end $$;
drop trigger if exists equipment_availability_guard on equipment;
create trigger equipment_availability_guard before insert or update on equipment
for each row execute function guard_equipment_availability();

create or replace function guard_equipment_delete() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if is_staff(array['admin']) or auth.role() = 'service_role' then return old; end if;
  if old.status <> 'draft' or old.added_by_admin then raise exception 'Listed or approved machines cannot be deleted'; end if;
  return old;
end $$;
drop trigger if exists equipment_delete_guard on equipment;
create trigger equipment_delete_guard before delete on equipment for each row execute function guard_equipment_delete();

create or replace function guard_equipment_identifiers() returns trigger language plpgsql security definer set search_path = public as $$
declare normalized_reg text := nullif(regexp_replace(lower(trim(coalesce(new.reg_number, ''))), '[^a-z0-9]', '', 'g'), '');
        normalized_serial text := nullif(regexp_replace(lower(trim(coalesce(new.serial_number, ''))), '[^a-z0-9]', '', 'g'), '');
begin
  if normalized_reg is not null and exists (select 1 from equipment e where e.id <> new.id and nullif(regexp_replace(lower(trim(coalesce(e.reg_number, ''))), '[^a-z0-9]', '', 'g'), '') = normalized_reg) then
    raise exception 'This registration number is already used on another machine';
  end if;
  if normalized_serial is not null and exists (select 1 from equipment e where e.id <> new.id and nullif(regexp_replace(lower(trim(coalesce(e.serial_number, ''))), '[^a-z0-9]', '', 'g'), '') = normalized_serial) then
    raise exception 'This serial number is already used on another machine';
  end if;
  return new;
end $$;
drop trigger if exists equipment_identifier_guard on equipment;
create trigger equipment_identifier_guard before insert or update of reg_number, serial_number on equipment for each row execute function guard_equipment_identifiers();

drop policy if exists eqp_all on equipment_photos;
create policy eqp_all on equipment_photos for all
  using (exists (select 1 from equipment e where e.id = equipment_id and (e.owner_id = auth.uid() or is_staff(array['admin']))))
  with check (exists (select 1 from equipment e where e.id = equipment_id and (e.owner_id = auth.uid() or is_staff(array['admin']))));
drop policy if exists eqpr_all on equipment_proofs;
grant select, insert, update, delete on public.equipment_proofs to authenticated;
create policy eqpr_all on equipment_proofs for all
  using (exists (select 1 from equipment e where e.id = equipment_id and (e.owner_id = auth.uid() or is_staff(array['admin']))))
  with check (exists (select 1 from equipment e where e.id = equipment_id and (e.owner_id = auth.uid() or is_staff(array['admin']))));

-- orders: owner reads; staff manages
drop policy if exists ord_read on orders;
create policy ord_read on orders for select using (owner_id = auth.uid() or is_staff(array['admin']));
drop policy if exists ord_admin on orders;
create policy ord_admin on orders for all using (is_staff(array['admin'])) with check (is_staff(array['admin']));

-- requests: owner creates and reads own; admin manages. Requests only for Live machines of the owner.
drop policy if exists tr_read on technician_requests;
create policy tr_read on technician_requests for select using (owner_id = auth.uid() or is_staff(array['admin']));
drop policy if exists tr_insert on technician_requests;
create policy tr_insert on technician_requests for insert with check (
  owner_id = auth.uid() and is_approved() and (
    equipment_id is null
    or (owns_live_machine(equipment_id) and not has_open_request('technician_requests', equipment_id))
  )
);
drop policy if exists tr_admin on technician_requests;
create policy tr_admin on technician_requests for update using (is_staff(array['admin'])) with check (is_staff(array['admin']));

drop policy if exists or_read on operator_requests;
create policy or_read on operator_requests for select using (owner_id = auth.uid() or is_staff(array['admin']));
drop policy if exists or_insert on operator_requests;
create policy or_insert on operator_requests for insert with check (
  owner_id = auth.uid() and owns_live_machine(equipment_id) and not has_open_request('operator_requests', equipment_id));
drop policy if exists or_admin on operator_requests;
create policy or_admin on operator_requests for update using (is_staff(array['admin'])) with check (is_staff(array['admin']));

drop policy if exists pl_read on parking_locations;
create policy pl_read on parking_locations for select using (is_approved() or is_staff(array['admin']));
drop policy if exists pl_admin on parking_locations;
create policy pl_admin on parking_locations for all using (is_staff(array['admin'])) with check (is_staff(array['admin']));

drop policy if exists pr_read on parking_requests;
create policy pr_read on parking_requests for select using (owner_id = auth.uid() or is_staff(array['admin']));
drop policy if exists pr_insert on parking_requests;
create policy pr_insert on parking_requests for insert with check (owner_id = auth.uid() and is_approved());
drop policy if exists pr_update on parking_requests;
create policy pr_update on parking_requests for update using ((owner_id = auth.uid() and status = 'requested') or is_staff(array['admin']))
  with check ((owner_id = auth.uid() and status in ('requested','cancelled')) or is_staff(array['admin']));

-- community: approved owners read; writes go through the server function (service role), which runs moderation first
drop policy if exists rooms_read on rooms;
create policy rooms_read on rooms for select using (is_approved() or is_staff(array['admin','moderator']));
drop policy if exists rooms_admin on rooms;
create policy rooms_admin on rooms for all using (is_staff(array['admin'])) with check (is_staff(array['admin']));

drop policy if exists thr_read on threads;
create policy thr_read on threads for select using ((is_approved() and (status = 'ok' or author_id = auth.uid())) or is_staff(array['admin','moderator','expert']));
drop policy if exists msg_read on messages;
create policy msg_read on messages for select using (
  (is_approved() and (status = 'ok' or author_id = auth.uid())
    and not exists (select 1 from blocks b where b.blocker_id = auth.uid() and b.blocked_id = messages.author_id))
  or is_staff(array['admin','moderator','expert']));
drop policy if exists msg_staff on messages;
create policy msg_staff on messages for update using (is_staff(array['admin','moderator'])) with check (is_staff(array['admin','moderator']));
drop policy if exists thr_staff on threads;
create policy thr_staff on threads for all using (is_staff(array['admin','moderator'])) with check (is_staff(array['admin','moderator']));

-- Message text is writable only by the server after moderation.
drop policy if exists msg_update_own on messages;
alter table public.messages add column if not exists edited_at timestamptz;
revoke update on public.messages from public, anon, authenticated;
revoke update (body, edited_at) on public.messages from public, anon, authenticated;
grant update (status) on public.messages to authenticated;
grant update on public.messages to service_role;

create or replace function guard_message_update() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.body is distinct from old.body or new.edited_at is distinct from old.edited_at) then
    raise exception 'Message edits must go through moderation' using errcode = '42501';
  end if;
  if is_staff(array['admin','moderator']) or auth.role() = 'service_role' then return new; end if;
  new.thread_id := old.thread_id;
  -- The foreign-key trigger clears the reference when the parent is deleted.
  if not (pg_trigger_depth() > 1 and current_user not in ('anon', 'authenticated') and new.parent_id is null) then
    new.parent_id := old.parent_id;
  end if;
  new.author_id := old.author_id;
  new.status := old.status;
  new.solved := old.solved;
  if current_user in ('anon', 'authenticated') then
    new.helpful_count := old.helpful_count;
  end if;
  new.tagged := old.tagged;
  return new;
end $$;
drop trigger if exists msg_update_guard on messages;
create trigger msg_update_guard before update on messages for each row execute function guard_message_update();
drop policy if exists msg_delete_own on messages;
create policy msg_delete_own on messages for delete using (author_id = auth.uid());
drop policy if exists thr_delete_own on threads;
create policy thr_delete_own on threads for delete using (author_id = auth.uid());

create or replace function guard_thread_lock_update() returns trigger language plpgsql set search_path = public as $$
begin
  if is_staff(array['admin','moderator']) or auth.role() = 'service_role' then return new; end if;
  new.room_id := old.room_id;
  new.author_id := old.author_id;
  new.title := old.title;
  new.body := old.body;
  new.kind := old.kind;
  new.pinned := old.pinned;
  new.status := old.status;
  new.reply_count := old.reply_count;
  new.last_activity := old.last_activity;
  return new;
end $$;
drop policy if exists thr_update_own on threads;
create policy thr_update_own on threads for update using (author_id = auth.uid()) with check (author_id = auth.uid());
drop trigger if exists thr_lock_guard on threads;
create trigger thr_lock_guard before update on threads for each row execute function guard_thread_lock_update();

-- Audit log: every staff action and every document view is recorded. Only the super admin can read it.
drop policy if exists audit_insert on audit_log;
create policy audit_insert on audit_log for insert with check (actor_id = auth.uid() and is_staff(array['admin','kyc','moderator','expert']));
drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select using (is_staff(array['admin']));

alter table thread_mutes enable row level security;
drop policy if exists tm_own on thread_mutes;
create policy tm_own on thread_mutes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Keep reply counts on the thread so lists stay light.
create or replace function sync_reply_count() returns trigger language plpgsql security definer set search_path = public as $$
declare tid uuid := coalesce(new.thread_id, old.thread_id);
begin
  update threads set
    reply_count = (select count(*) from messages where thread_id = tid and status = 'ok'),
    last_activity = now()
  where id = tid;
  return null;
end $$;
drop trigger if exists reply_count_trg on messages;
create trigger reply_count_trg after insert or delete or update of status on messages for each row execute function sync_reply_count();

drop policy if exists hm_own on helpful_marks;
create policy hm_own on helpful_marks for all using (user_id = auth.uid()) with check (user_id = auth.uid() and is_approved());
drop policy if exists blk_own on blocks;
create policy blk_own on blocks for all using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

drop policy if exists mod_staff on moderation_events;
create policy mod_staff on moderation_events for select using (is_staff(array['admin']));
drop policy if exists rep_insert on reports;
create policy rep_insert on reports for insert with check (reporter_id = auth.uid() and is_approved());
drop policy if exists rep_staff on reports;
create policy rep_staff on reports for select using (is_staff(array['admin','moderator']));

drop policy if exists n_own on notifications;
create policy n_own on notifications for select using (user_id = auth.uid());
drop policy if exists n_own_update on notifications;
create policy n_own_update on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke delete on public.notifications from public, anon;
grant delete on public.notifications to authenticated;
drop policy if exists n_own_delete on public.notifications;
create policy n_own_delete on public.notifications for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists ps_own on push_subscriptions;
create policy ps_own on push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index if not exists push_subscriptions_user_id_idx on push_subscriptions (user_id);
revoke all on push_subscriptions from public, anon;
grant select, insert, update, delete on push_subscriptions to authenticated;
grant select, delete on push_subscriptions to service_role;

drop policy if exists enq_admin on enquiry_weekly;
create policy enq_admin on enquiry_weekly for all using (is_staff(array['admin'])) with check (is_staff(array['admin']));
drop policy if exists audit_admin on audit_log;
create policy audit_admin on audit_log for select using (is_staff(array['admin']));

-- authors view and rooms are readable by approved owners
grant select on authors to authenticated;
grant execute on function offer_aliases() to authenticated;
grant execute on function more_aliases() to authenticated;
grant execute on function choose_alias(uuid) to authenticated;

-- helpful marks keep a running count on the message
create or replace function bump_helpful() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then update messages set helpful_count = helpful_count + 1 where id = new.message_id;
  else update messages set helpful_count = greatest(helpful_count - 1, 0) where id = old.message_id; end if;
  return null;
end $$;
drop trigger if exists helpful_count_trg on helpful_marks;
create trigger helpful_count_trg after insert or delete on helpful_marks for each row execute function bump_helpful();

-- the thread's author (or an expert) can mark an answer as solved
create or replace function mark_solved(msg uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update messages m set solved = true
   where m.id = msg and exists (select 1 from threads t where t.id = m.thread_id and (t.author_id = auth.uid() or my_role() in ('expert','admin')));
  if not found then raise exception 'Not allowed'; end if;
end $$;
grant execute on function mark_solved(uuid) to authenticated;

-- ============================================================ storage buckets
-- Run in the SQL editor. Paths are '<owner_id>/...' so each owner can only reach their own files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('owner-docs','owner-docs', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf']),
  ('machine-photos','machine-photos', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists machine_upload_insert on storage.objects;
create policy machine_upload_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'machine-photos' and exists (
    select 1 from public.equipment e
    where e.id::text = (storage.foldername(name))[2]
      and e.owner_id::text = (storage.foldername(name))[1]
      and (e.owner_id = auth.uid() or public.is_staff(array['admin']))
  ));

drop policy if exists "owner files read" on storage.objects;
create policy "owner files read" on storage.objects for select
  using (bucket_id in ('owner-docs','machine-photos') and ((storage.foldername(name))[1] = auth.uid()::text or is_staff(array['admin','kyc'])));
drop policy if exists "owner files write" on storage.objects;
create policy "owner files write" on storage.objects for insert
  with check (bucket_id in ('owner-docs','machine-photos') and ((storage.foldername(name))[1] = auth.uid()::text or is_staff(array['admin'])));
drop policy if exists "owner files delete" on storage.objects;
create policy "owner files delete" on storage.objects for delete
  using (bucket_id = 'machine-photos' and (is_staff(array['admin']) or exists (
    select 1 from public.equipment e
    where e.id::text = (storage.foldername(name))[2] and e.owner_id = auth.uid()
  )));

-- ============================================================ seed data
insert into rooms (id, name, description, sort) values
  ('general','General','Open conversation for all owners',1),
  ('delhi-ncr','Delhi NCR','Local conditions, restrictions and sites',2),
  ('breakdown-support','Breakdown Support','Ask an expert, fix a breakdown',3),
  ('excavator-technical','Excavator - Technical','Technical questions on excavators',4)
on conflict (id) do nothing;

-- After the first admin signs in and enrols two-step verification, promote them once, by hand:
--   update profiles set role = 'admin', status = 'approved' where mobile = '91XXXXXXXXXX';

-- ============================================================ owners can only change what they are allowed to change
-- These triggers run as the caller. Trusted server code (service role) and staff pass through; app users are held to the rules.
create or replace function guard_owner_writes() returns trigger language plpgsql set search_path = public as $$
declare ns text; nread boolean; own uuid;
begin
  if current_user not in ('authenticated','anon') then return coalesce(new, old); end if;
  if is_staff(array['admin','kyc']) then return coalesce(new, old); end if;

  if tg_table_name = 'technician_requests' then
    if tg_op = 'INSERT' then new.status := 'requested'; new.technician_name := null; new.ack_due := null; new.visit_due := null; new.owner_id := auth.uid(); end if;
    return new;
  elsif tg_table_name = 'operator_requests' then
    if tg_op = 'INSERT' then new.status := 'requested'; new.success_posted := false; new.owner_id := auth.uid(); end if;
    return new;
  elsif tg_table_name = 'parking_requests' then
    if tg_op = 'INSERT' then new.status := 'requested'; new.admin_note := null; new.owner_id := auth.uid(); return new; end if;
    ns := new.status; new := old;                                  -- the only thing an owner may do: cancel their own waiting request
    if old.status = 'requested' and ns = 'cancelled' then new.status := 'cancelled'; end if;
    return new;
  elsif tg_table_name = 'notifications' then
    nread := new.read; new := old; new.read := nread;               -- only the read tick can change
    return new;
  elsif tg_table_name = 'equipment_photos' then
    select owner_id into own from equipment where id = coalesce(new.equipment_id, old.equipment_id);
    if tg_op = 'INSERT' then
      if new.path not like own::text || '/%' then raise exception 'That file does not belong to you'; end if;
      new.flagged := false; new.flag_reason := null; return new;
    end if;
    new.equipment_id := old.equipment_id; new.path := old.path; new.flagged := old.flagged; new.flag_reason := old.flag_reason; return new;
  elsif tg_table_name = 'equipment_proofs' then
    select owner_id into own from equipment where id = coalesce(new.equipment_id, old.equipment_id);
    if tg_op = 'INSERT' then
      if new.path not like own::text || '/%' then raise exception 'That file does not belong to you'; end if;
      return new;
    end if;
    new := old; return new;
  elsif tg_table_name = 'kyc_documents' then
    -- documents are locked once the account is sent for review
    if coalesce((select status from profiles where id = auth.uid()), '') not in ('draft','rejected') then raise exception 'Your documents are locked while RIGR reviews them'; end if;
    if tg_op = 'DELETE' then return old; end if;
    if new.path not like auth.uid()::text || '/%' then raise exception 'That file does not belong to you'; end if;
    new.owner_id := auth.uid();
    return new;
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['technician_requests','operator_requests','parking_requests','notifications','equipment_photos','equipment_proofs','kyc_documents'] loop
    execute format('drop trigger if exists owner_guard on %I', t);
    execute format('create trigger owner_guard before insert or update or delete on %I for each row execute function guard_owner_writes()', t);
  end loop;
end $$;

-- Changing the photos or proof of a LIVE machine sends it back for review.
create or replace function public.machine_files_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  eid uuid;
  pending_proof boolean := false;
begin
  if tg_op = 'DELETE' then eid := old.equipment_id;
  else eid := new.equipment_id; end if;

  -- These trigger tables have different row types. Access photo-only columns
  -- inside a separate branch; SQL AND expressions do not guarantee that a
  -- missing record field will be skipped.
  if tg_table_name = 'equipment_photos' then
    if tg_op = 'DELETE' then
      if old.locked and not (is_staff(array['admin']) or auth.role() = 'service_role') then
        raise exception 'Approved machine photos cannot be removed';
      end if;
    end if;
  elsif tg_table_name = 'equipment_proofs' then
    if tg_op = 'DELETE' then pending_proof := old.kind like '%_pending';
    else pending_proof := new.kind like '%_pending'; end if;
  else
    raise exception 'Unsupported machine file table';
  end if;

  if auth.role() = 'service_role' or is_staff(array['admin']) then return null; end if;
  if pending_proof then return null; end if;
  if tg_table_name = 'equipment_photos' and tg_op in ('INSERT', 'DELETE')
     and exists (select 1 from equipment where id = eid and status = 'live') then
    insert into notifications (user_id, kind, ref_id, text)
      select owner_id, 'status', eid, 'Sent to RIGR for review.'
      from equipment where id = eid;
  end if;
  update equipment set status = 'pending',
    review_note = case
      when tg_table_name = 'equipment_proofs' then 'Ownership documents changed. Your machine was sent to RIGR for document review.'
      when tg_op = 'INSERT' then 'New machine photos added. Your machine was sent to RIGR for photo review.'
      else 'A machine photo was removed. Your machine was sent to RIGR for photo review.'
    end
    where id = eid and status = 'live';
  return null;
end $$;
drop trigger if exists photos_changed on equipment_photos;
create trigger photos_changed after insert or update or delete on equipment_photos for each row execute function machine_files_changed();
drop trigger if exists proofs_changed on equipment_proofs;
create trigger proofs_changed after insert or update or delete on equipment_proofs for each row execute function machine_files_changed();

-- Photos present at approval become permanent. Later uploads remain removable
-- until the next approval, when they are locked too.
create or replace function lock_approved_machine_photos() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'live' and old.status is distinct from new.status then
    update equipment_photos set locked = true where equipment_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists lock_approved_photos on equipment;
create trigger lock_approved_photos after update of status on equipment for each row execute function lock_approved_machine_photos();

-- ============================================================ capacity checks for the admin panel
create table if not exists app_settings (key text primary key, value text not null);
alter table app_settings enable row level security;
drop policy if exists as_admin on app_settings;
create policy as_admin on app_settings for all using (is_staff(array['admin'])) with check (is_staff(array['admin']));
insert into app_settings(key, value) values ('storage_limit_mb','1024'),('db_limit_mb','500'),('ai_monthly_cap','200000'),('names_warn','40'),('names_critical','15') on conflict do nothing;

create or replace function admin_health() returns json language plpgsql security definer set search_path = public, storage as $$
begin
  if not is_staff(array['admin','kyc','moderator']) then raise exception 'Not allowed'; end if;
  return json_build_object(
    'names_free',   (select count(*) from alias_pool where status = 'free'),
    'names_taken',  (select count(*) from alias_pool where status = 'taken'),
    'storage_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects), 0),
    'db_bytes',     pg_database_size(current_database()),
    'owners_total', (select count(*) from profiles where role = 'owner'),
    'owners_pending', (select count(*) from profiles where status = 'pending'),
    'oldest_pending_hours', coalesce((select extract(epoch from now() - min(created_at)) / 3600 from profiles where status = 'pending'), 0),
    'tech_overdue', (select count(*) from technician_requests where status = 'requested' and created_at < now() - interval '4 hours'),
    'ai_calls',     coalesce((select calls from usage_counter where month = to_char(now(), 'YYYY-MM')), 0),
    'held_items',   (select count(*) from threads where status = 'held') + (select count(*) from messages where status = 'held'),
    'flagged_photos', (select count(*) from equipment_photos where flagged),
    'parking_old',  (select count(*) from parking_requests where status = 'requested' and created_at < now() - interval '2 days')
  );
end $$;

-- Used by the daily alert function (service role only).
create or replace function storage_and_db_bytes() returns json language sql security definer set search_path = public, storage as $$
  select json_build_object('storage_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects), 0), 'db_bytes', pg_database_size(current_database()))
$$;
revoke execute on function storage_and_db_bytes() from public, anon, authenticated;
grant execute on function storage_and_db_bytes() to service_role;

-- ============================================================ realtime (screens update by themselves; Supabase applies the row rules to these too)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['profiles','equipment','equipment_photos','equipment_proofs','orders','technician_requests','operator_requests','parking_locations','parking_requests','rooms','threads','messages','helpful_marks','blocks','thread_mutes','reports','moderation_events','notifications','kyc_documents','alias_pool','enquiry_weekly','app_settings'] loop
      begin execute format('alter publication supabase_realtime add table %I', t); exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;

-- ============================================================ lock the front door
-- Anonymous visitors get no table, view or function access at all (the teaser comes from a server function).
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_role(), public.is_staff(text[]), public.is_super_admin(),
  public.is_approved(), public.owns_live_machine(uuid), public.has_open_request(text, uuid),
  public.admin_health() to authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon;
-- Server-only tables are not reachable by signed-in users either.
revoke all on otp_codes, usage_counter, post_log, job_runs from anon, authenticated;

-- Server-only, rolling auth limits shared by every Vercel instance.
create table if not exists public.rigr_auth_attempts (
  scope text not null,
  subject_key text not null,
  request_key uuid not null,
  attempted_at timestamptz not null,
  primary key (scope, subject_key, request_key)
);
alter table public.rigr_auth_attempts enable row level security;
revoke all on public.rigr_auth_attempts from public, anon, authenticated;
grant select, insert, delete on public.rigr_auth_attempts to service_role;
create index if not exists rigr_auth_attempts_subject_time_idx
  on public.rigr_auth_attempts (scope, subject_key, attempted_at desc);
create index if not exists rigr_auth_attempts_time_idx on public.rigr_auth_attempts (attempted_at);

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

create or replace function public.rigr_verify_sms_code(p_mobile text, p_code_hash text)
returns text language plpgsql security invoker set search_path = '' as $$
declare challenge public.otp_codes%rowtype;
begin
  select * into challenge from public.otp_codes where mobile = p_mobile for update;
  if not found or challenge.expires_at <= clock_timestamp() then return 'invalid'; end if;
  if challenge.attempts >= 5 then return 'locked'; end if;
  if challenge.code_hash is distinct from p_code_hash then
    update public.otp_codes set attempts = attempts + 1 where mobile = p_mobile;
    return 'invalid';
  end if;
  delete from public.otp_codes where mobile = p_mobile;
  return 'verified';
end $$;

revoke execute on function public.rigr_reserve_auth_attempt(text, text[], uuid, integer, integer),
  public.rigr_verify_sms_code(text, text) from public, anon, authenticated;
grant execute on function public.rigr_reserve_auth_attempt(text, text[], uuid, integer, integer),
  public.rigr_verify_sms_code(text, text) to service_role;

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

-- ============================================================ fast community loading & search (200-300+ users)
create extension if not exists pg_trgm;
create index if not exists idx_threads_room_activity on threads (room_id, last_activity desc);
create index if not exists idx_messages_thread_created on messages (thread_id, created_at asc);
create index if not exists idx_messages_author_created on messages (author_id, created_at desc);
create index if not exists idx_threads_title_trgm on threads using gin (title gin_trgm_ops);
create index if not exists idx_threads_body_trgm on threads using gin (body gin_trgm_ops);
create index if not exists idx_messages_body_trgm on messages using gin (body gin_trgm_ops);

-- ============================================================ per-community dedicated tables
-- Each community room has its own threads & messages tables so queries, sorting,
-- inserts, edits, and deletes only hit that community's tables.
create or replace function sync_community_reply_count() returns trigger language plpgsql security definer set search_path = public as $$
declare
  tid uuid := coalesce(new.thread_id, old.thread_id);
  slug text := replace(replace(tg_table_name, 'community_', ''), '_messages', '');
  thr_tbl text := 'community_' || slug || '_threads';
begin
  execute format(
    'update %I set reply_count = (select count(*) from %I where thread_id = $1 and status = ''ok''), last_activity = now() where id = $1',
    thr_tbl, tg_table_name
  ) using tid;
  return null;
end $$;

do $$
declare
  slug text;
  thr text;
  msg text;
begin
  foreach slug in array array['general', 'delhi_ncr', 'breakdown_support', 'excavator_technical'] loop
    thr := 'community_' || slug || '_threads';
    msg := 'community_' || slug || '_messages';

    execute format('
      create table if not exists %I (
        id uuid primary key default gen_random_uuid(),
        room_id text not null references rooms(id),
        author_id uuid references profiles(id),
        title text not null,
        body text not null,
        kind text not null default ''post'' check (kind in (''post'',''expert'',''alert'',''success'')),
        pinned boolean not null default false,
        replies_locked boolean not null default false,
        status text not null default ''ok'' check (status in (''ok'',''held'')),
        reply_count int not null default 0,
        last_activity timestamptz not null default now(),
        created_at timestamptz not null default now()
      )', thr);

    execute format('
      create table if not exists %I (
        id uuid primary key default gen_random_uuid(),
        thread_id uuid not null references %I(id) on delete cascade,
        parent_id uuid references %I(id) on delete set null,
        author_id uuid not null references profiles(id),
        body text not null,
        status text not null default ''ok'' check (status in (''ok'',''held'')),
        solved boolean not null default false,
        helpful_count int not null default 0,
        tagged uuid[] not null default ''{}'',
        edited_at timestamptz,
        created_at timestamptz not null default now()
      )', msg, thr, msg);

    execute format('alter table %I enable row level security', thr);
    execute format('alter table %I enable row level security', msg);

    execute format('drop policy if exists thr_read on %I', thr);
    execute format('create policy thr_read on %I for select using ((is_approved() and (status = ''ok'' or author_id = auth.uid())) or is_staff(array[''admin'',''moderator'',''expert'']))', thr);
    execute format('drop policy if exists thr_staff on %I', thr);
    execute format('create policy thr_staff on %I for all using (is_staff(array[''admin'',''moderator''])) with check (is_staff(array[''admin'',''moderator'']))', thr);
    execute format('drop policy if exists thr_delete_own on %I', thr);
    execute format('create policy thr_delete_own on %I for delete using (author_id = auth.uid())', thr);
    execute format('drop policy if exists thr_update_own on %I', thr);
    execute format('create policy thr_update_own on %I for update using (author_id = auth.uid()) with check (author_id = auth.uid())', thr);
    execute format('drop trigger if exists thr_lock_guard on %I', thr);
    execute format('create trigger thr_lock_guard before update on %I for each row execute function guard_thread_lock_update()', thr);

    execute format('drop policy if exists msg_read on %I', msg);
    execute format('create policy msg_read on %I for select using ((is_approved() and (status = ''ok'' or author_id = auth.uid()) and not exists (select 1 from blocks b where b.blocker_id = auth.uid() and b.blocked_id = %I.author_id)) or is_staff(array[''admin'',''moderator'',''expert'']))', msg, msg);
    execute format('drop policy if exists msg_staff on %I', msg);
    execute format('create policy msg_staff on %I for update using (is_staff(array[''admin'',''moderator''])) with check (is_staff(array[''admin'',''moderator'']))', msg);
    execute format('drop policy if exists msg_update_own on %I', msg);
    execute format('alter table public.%I add column if not exists edited_at timestamptz', msg);
    execute format('revoke update on public.%I from public, anon, authenticated', msg);
    execute format('revoke update (body, edited_at) on public.%I from public, anon, authenticated', msg);
    execute format('grant update (status) on public.%I to authenticated', msg);
    execute format('grant update on public.%I to service_role', msg);
    execute format('drop trigger if exists msg_update_guard on %I', msg);
    execute format('create trigger msg_update_guard before update on %I for each row execute function guard_message_update()', msg);
    execute format('drop policy if exists msg_delete_own on %I', msg);
    execute format('create policy msg_delete_own on %I for delete using (author_id = auth.uid())', msg);

    execute format('drop trigger if exists reply_count_trg on %I', msg);
    execute format('create trigger reply_count_trg after insert or delete or update of status on %I for each row execute function sync_community_reply_count()', msg);

    execute format('create index if not exists %I on %I (last_activity desc)', 'idx_' || thr || '_activity', thr);
    execute format('create index if not exists %I on %I (thread_id, created_at asc)', 'idx_' || msg || '_thread_created', msg);
    execute format('create index if not exists %I on %I (thread_id, helpful_count desc)', 'idx_' || msg || '_thread_helpful', msg);
    execute format('create index if not exists %I on %I (author_id, created_at desc)', 'idx_' || msg || '_author_created', msg);

    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      begin execute format('alter publication supabase_realtime add table %I', thr); exception when duplicate_object then null; end;
      begin execute format('alter publication supabase_realtime add table %I', msg); exception when duplicate_object then null; end;
    end if;
  end loop;
end $$;

create or replace function public.bump_community_helpful() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  message_table text := tg_argv[0];
  target_id uuid;
  delta integer;
begin
  if message_table not in (
    'community_general_messages', 'community_delhi_ncr_messages',
    'community_breakdown_support_messages', 'community_excavator_technical_messages'
  ) then raise exception 'Unknown community message table'; end if;
  if tg_op = 'INSERT' then target_id := new.message_id; delta := 1;
  else target_id := old.message_id; delta := -1; end if;
  execute format('update public.%I set helpful_count = greatest(0, helpful_count + $1) where id = $2', message_table)
    using delta, target_id;
  return null;
end $$;
revoke all on function public.bump_community_helpful() from public, anon, authenticated;

do $$
declare
  slug text;
  msg text;
  marks text;
begin
  foreach slug in array array['general', 'delhi_ncr', 'breakdown_support', 'excavator_technical'] loop
    msg := 'community_' || slug || '_messages';
    marks := 'community_' || slug || '_helpful_marks';
    execute format('create table if not exists public.%I (
      message_id uuid not null references public.%I(id) on delete cascade,
      user_id uuid not null references public.profiles(id) on delete cascade,
      primary key (message_id, user_id)
    )', marks, msg);
    execute format('alter table public.%I enable row level security', marks);
    execute format('revoke all on public.%I from public, anon, authenticated', marks);
    execute format('grant select, insert, delete on public.%I to authenticated', marks);
    execute format('grant all on public.%I to service_role', marks);
    execute format('drop policy if exists helpful_read on public.%I', marks);
    execute format('create policy helpful_read on public.%I for select to authenticated using (user_id = auth.uid())', marks);
    execute format('drop policy if exists helpful_insert on public.%I', marks);
    execute format('create policy helpful_insert on public.%I for insert to authenticated with check (
      user_id = auth.uid() and public.is_approved()
      and exists (select 1 from public.%I m where m.id = message_id and m.status = ''ok'')
    )', marks, msg);
    execute format('drop policy if exists helpful_delete on public.%I', marks);
    execute format('create policy helpful_delete on public.%I for delete to authenticated using (user_id = auth.uid())', marks);
    execute format('drop trigger if exists helpful_count_trg on public.%I', marks);
    execute format('create trigger helpful_count_trg after insert or delete on public.%I
      for each row execute function public.bump_community_helpful(%L)', marks, msg);
    -- Reconcile any pre-existing rows if this migration is applied again.
    execute format('update public.%I m set helpful_count = (
      select count(*)::integer from public.%I v where v.message_id = m.id
    )', msg, marks);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- Save blocked-message feedback without returning a Staff-only report row.
alter table public.reports add column if not exists message_body text;
alter table public.reports add column if not exists author_id uuid;

create or replace function public.submit_blocked_message_feedback(p_text text)
returns void language plpgsql security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  feedback text := trim(coalesce(p_text, ''));
begin
  if caller is null or not coalesce(is_approved(), false) then
    raise exception 'Sign in with an approved account to send feedback.';
  end if;
  if char_length(feedback) not between 1 and 526 then
    raise exception 'Feedback must be between 1 and 526 characters.';
  end if;
  insert into public.reports (reporter_id, author_id, reason, message_body)
  values (caller, caller, 'blocked_word_feedback', feedback);
end $$;
revoke all on function public.submit_blocked_message_feedback(text) from public;
grant execute on function public.submit_blocked_message_feedback(text) to authenticated;

-- Atomic monthly AI call counter increment
alter table public.reports add column if not exists room_id text;
alter table public.reports add column if not exists message_body text;
alter table public.reports add column if not exists author_id uuid;
alter table public.reports drop constraint if exists reports_message_id_fkey;

-- Authenticate the reporter and copy the actual target from its room table.
create or replace function public.report_community_message(p_room text, p_message uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  target_table text := case p_room
    when 'general' then 'community_general_messages'
    when 'delhi-ncr' then 'community_delhi_ncr_messages'
    when 'breakdown-support' then 'community_breakdown_support_messages'
    when 'excavator-technical' then 'community_excavator_technical_messages'
  end;
  target_author uuid;
  target_body text;
begin
  if auth.uid() is null or not (is_approved() or is_staff(array['admin'])) then
    raise exception 'Sign in with an approved account to report a message.';
  end if;
  if target_table is null then raise exception 'Unknown community room.'; end if;
  execute format('select author_id, body from public.%I where id = $1 and status = ''ok''', target_table)
    into target_author, target_body using p_message;
  if target_author is null or target_author = auth.uid() then
    raise exception 'Only other members’ visible messages can be reported.';
  end if;
  insert into public.reports (message_id, reporter_id, reason, room_id, author_id, message_body)
  values (p_message, auth.uid(), 'reported', p_room, target_author, target_body);
end $$;
revoke all on function public.report_community_message(text, uuid) from public;
grant execute on function public.report_community_message(text, uuid) to authenticated;

drop policy if exists rep_insert on public.reports;
create policy rep_insert on public.reports for insert with check (
  reporter_id = auth.uid() and is_approved() and message_id is null and room_id is null
  and reason = 'blocked_word_feedback'
);
drop policy if exists rep_admin_delete on public.reports;
create policy rep_admin_delete on public.reports for delete using (is_staff(array['admin']));

do $$
declare target_table text;
begin
  foreach target_table in array array['messages', 'community_general_messages', 'community_delhi_ncr_messages', 'community_breakdown_support_messages', 'community_excavator_technical_messages'] loop
    execute format('drop policy if exists msg_delete_own on public.%I', target_table);
    execute format('create policy msg_delete_own on public.%I for delete using (author_id = auth.uid() or is_staff(array[''admin'']))', target_table);
  end loop;
end $$;

create or replace function increment_usage_counter(p_month text, p_cap int) returns boolean
language plpgsql security definer set search_path = public as $$
declare new_calls int;
begin
  insert into usage_counter(month, calls) values (p_month, 1)
  on conflict (month) do update set calls = usage_counter.calls + 1
  where usage_counter.calls < p_cap
  returning calls into new_calls;
  return new_calls is not null;
end $$;

-- O(1) indexed lookup for auth user id by email (used on OTP creation race recovery)
create or replace function auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = auth, public as $$
  select id from auth.users where email = lower(p_email) limit 1;
$$;

revoke execute on function public.increment_usage_counter(text, integer),
  public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.increment_usage_counter(text, integer),
  public.auth_user_id_by_email(text) to service_role;

-- Assigned usernames for the staff machine assignment picker.
create or replace function public.machine_vendor_usernames(page_offset integer default 0)
returns table (id uuid, username text)
language sql stable security invoker set search_path = ''
as $$
  select p.id, ltrim(trim(a.alias), '@')
  from public.profiles p
  join public.alias_pool a on a.id = p.alias_id
  where public.is_staff(array['admin'])
    and p.role in ('owner', 'vendor')
    and p.status = 'approved'
    and ltrim(trim(a.alias), '@') <> ''
  order by lower(a.alias), p.id
  limit 500 offset greatest(coalesce(page_offset, 0), 0);
$$;

revoke all on function public.machine_vendor_usernames(integer) from public, anon;
grant execute on function public.machine_vendor_usernames(integer) to authenticated;
notify pgrst, 'reload schema';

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

create or replace function public.rigr_current_session_deadline()
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select public.rigr_session_deadline(auth.uid(), nullif(auth.jwt() ->> 'session_id', '')::uuid);
$$;
revoke all on function public.rigr_current_session_deadline() from public, anon;
grant execute on function public.rigr_current_session_deadline() to authenticated;

-- Apply the deadline to authenticated PostgREST table and RPC calls.
create or replace function public.rigr_check_session()
returns void
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if auth.role() = 'authenticated'
    and not coalesce(public.rigr_current_session_deadline() > statement_timestamp(), false) then
    raise sqlstate 'PT401' using message = 'RIGR session expired. Sign in again.';
  end if;
end;
$$;
revoke all on function public.rigr_check_session() from public, anon, authenticated;
grant execute on function public.rigr_check_session() to anon, authenticated, service_role;
do $$
begin
  if exists (
    select 1
    from pg_db_role_setting s
    cross join lateral unnest(s.setconfig) as config(setting)
    where s.setrole = 'authenticator'::regrole
      and s.setdatabase in (0, (select oid from pg_database where datname = current_database()))
      and config.setting like 'pgrst.db_pre_request=%'
      and config.setting <> 'pgrst.db_pre_request=public.rigr_check_session'
  ) then
    raise exception 'Combine the existing PostgREST pre-request hook with public.rigr_check_session before applying this migration.';
  end if;
end $$;
alter role authenticator set pgrst.db_pre_request = 'public.rigr_check_session';

-- Storage and Realtime use their own request paths.
drop policy if exists rigr_storage_session on storage.objects;
create policy rigr_storage_session on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('owner-docs', 'machine-photos') or public.rigr_current_session_deadline() > statement_timestamp())
  with check (bucket_id not in ('owner-docs', 'machine-photos') or public.rigr_current_session_deadline() > statement_timestamp());

do $$
declare
  table_name text;
begin
  for table_name in
    select tablename from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
  loop
    execute format('drop policy if exists rigr_realtime_session on public.%I', table_name);
    execute format(
      'create policy rigr_realtime_session on public.%I as restrictive for select to authenticated using ((select public.rigr_current_session_deadline()) > statement_timestamp())',
      table_name
    );
  end loop;
end $$;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';

alter table public.operator_requests
  add column if not exists operator_count integer not null default 1
    check (operator_count between 1 and 10);

-- Vendors can cancel their own waiting requests without permission to edit request details.
create or replace function public.cancel_benefit_request(request_kind text, request_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  requester uuid := auth.uid();
begin
  if requester is null then return false; end if;
  case request_kind
    when 'operator' then
      update public.operator_requests set status = 'cancelled'
      where id = request_id and owner_id = requester and status in ('requested', 'matching');
      return found or exists (
        select 1 from public.operator_requests where id = request_id and owner_id = requester and status = 'cancelled'
      );
    when 'technician' then
      update public.technician_requests set status = 'cancelled'
      where id = request_id and owner_id = requester and status in ('requested', 'assigned');
      return found or exists (
        select 1 from public.technician_requests where id = request_id and owner_id = requester and status = 'cancelled'
      );
    when 'parking' then
      update public.parking_requests set status = 'cancelled'
      where id = request_id and owner_id = requester and status = 'requested';
      return found or exists (
        select 1 from public.parking_requests where id = request_id and owner_id = requester and status = 'cancelled'
      );
    else
      return false;
  end case;
end;
$$;

revoke all on function public.cancel_benefit_request(text, uuid) from public, anon;
grant execute on function public.cancel_benefit_request(text, uuid) to authenticated;
notify pgrst, 'reload schema';

alter table public.parking_requests
  add column if not exists state text,
  add column if not exists pincode text,
  add column if not exists assigned_at timestamptz,
  alter column location_id drop not null;

create or replace function public.validate_parking_request_location()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.location_id is not null then
    new.state := null;
    new.pincode := null;
  else
    new.state := nullif(trim(new.state), '');
    new.pincode := nullif(trim(new.pincode), '');
    if new.state is null or char_length(new.state) > 60
       or new.pincode is null or new.pincode !~ '^[0-9]{6}$' then
      raise exception using errcode = '23514',
        message = 'Enter a state and a valid 6-digit pincode for a city parking request.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists parking_request_location_guard on public.parking_requests;
create trigger parking_request_location_guard
before insert or update of location_id, state, pincode on public.parking_requests
for each row execute function public.validate_parking_request_location();

-- Keep read and unread notifications for seven days; check expiry every minute.
-- Replace the previous 48-hour job so both policies cannot run together.
create extension if not exists pg_cron;

create index if not exists notifications_created_at_idx
  on public.notifications (created_at);

do $
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'rigr-delete-expired-notifications';
end;
$;

select cron.schedule(
  'rigr-delete-expired-notifications',
  '* * * * *',
  $cleanup$delete from public.notifications where created_at <= now() - interval '7 days'$cleanup$
);

notify pgrst, 'reload schema';

create table if not exists public.vendor_review_attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  fingerprints text[] not null,
  submitted_at timestamptz not null default clock_timestamp()
);

alter table public.vendor_review_attempts enable row level security;
revoke all on public.vendor_review_attempts from public, anon, authenticated;
create index if not exists vendor_review_attempts_fingerprints_idx
  on public.vendor_review_attempts using gin (fingerprints);
create index if not exists vendor_review_attempts_owner_idx
  on public.vendor_review_attempts (owner_id, submitted_at desc);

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

create or replace function public.vendor_review_fingerprints(
  p_email text, p_mobile text, p_pan text, p_gstin text
) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(md5(kind || ':' || value) order by kind), array[]::text[])
  from (values
    ('email', lower(trim(p_email))),
    ('mobile', right(regexp_replace(p_mobile, '[^0-9]', '', 'g'), 10)),
    ('pan', upper(regexp_replace(p_pan, '\s', '', 'g'))),
    ('gstin', upper(regexp_replace(p_gstin, '\s', '', 'g')))
  ) as identifiers(kind, value)
  where value <> ''
$$;
revoke all on function public.vendor_review_fingerprints(text, text, text, text) from public, anon, authenticated;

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
  -- Serialize review submissions so overlapping identities cannot both be first.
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
  update public.profiles set status = 'pending', reject_reason = null, rejection_source = null,
    reviewed_by = null, reviewed_at = null where id = p.id;
  if repeat_submission then return jsonb_build_object('mode', 'manual'); end if;
  return jsonb_build_object('mode', 'ai', 'attempt_id', attempt);
end $$;
revoke all on function public.begin_vendor_review(uuid, text, text) from public, anon, authenticated;
grant execute on function public.begin_vendor_review(uuid, text, text) to service_role;


notify pgrst, 'reload schema';

-- Machine request submission timestamps.
alter table public.equipment
  add column if not exists review_submitted_at timestamptz;

create or replace function public.record_equipment_review_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.review_submitted_at := null;
    if new.status = 'pending' then
      new.review_submitted_at := clock_timestamp();
    end if;
  elsif new.status = 'pending' and old.status is distinct from new.status then
    new.review_submitted_at := clock_timestamp();
  else
    new.review_submitted_at := old.review_submitted_at;
  end if;
  return new;
end;
$$;

drop trigger if exists equipment_z_review_timestamp on public.equipment;
create trigger equipment_z_review_timestamp
  before insert or update on public.equipment
  for each row execute function public.record_equipment_review_submission();

-- Require a location without assigning a city to legacy machines.
create or replace function public.require_equipment_city()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.city is not distinct from old.city
       and not (new.status in ('live', 'pending') and new.status is distinct from old.status) then
      return new;
    end if;
  end if;
  if nullif(btrim(new.city), '') is null then
    raise exception 'Select a city for this machine.' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists equipment_z_require_city on public.equipment;
create trigger equipment_z_require_city
  before insert or update on public.equipment
  for each row execute function public.require_equipment_city();

-- Document extraction (not identity approval)
-- Extracted fields are sensitive. Only server code writes; MFA staff review.
create table if not exists public.kyc_document_extractions (
  document_id uuid primary key references public.kyc_documents(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source_path text not null,
  content_hash text not null,
  model text not null,
  extracted jsonb not null,
  checks jsonb not null,
  checked_at timestamptz not null default now()
);
create index if not exists kyc_extractions_owner on public.kyc_document_extractions(owner_id);
alter table public.kyc_document_extractions enable row level security;
revoke all on public.kyc_document_extractions from anon, authenticated;
grant select on public.kyc_document_extractions to authenticated;
grant all on public.kyc_document_extractions to service_role;
drop policy if exists kyc_extraction_staff_read on public.kyc_document_extractions;
create policy kyc_extraction_staff_read on public.kyc_document_extractions for select to authenticated
  using (public.is_staff(array['admin','kyc']));

create table if not exists public.kyc_extraction_attempts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index if not exists kyc_extraction_attempts_recent on public.kyc_extraction_attempts(owner_id, attempted_at desc);
alter table public.kyc_extraction_attempts enable row level security;
revoke all on public.kyc_extraction_attempts from anon, authenticated;
grant all on public.kyc_extraction_attempts to service_role;

create or replace function public.reserve_kyc_extraction(p_owner uuid, p_document uuid) returns boolean
language plpgsql security definer set search_path=public as $$
declare current_status text;
begin
  select status into current_status from public.profiles where id=p_owner for update;
  if not found or current_status not in ('draft','rejected') then return false; end if;
  if not exists (select 1 from public.kyc_documents where id=p_document and owner_id=p_owner) then return false; end if;
  if (select count(*) from public.kyc_extraction_attempts where owner_id=p_owner and attempted_at > now()-interval '1 hour') >= 12 then return false; end if;
  insert into public.kyc_extraction_attempts(owner_id) values (p_owner);
  return true;
end $$;
revoke all on function public.reserve_kyc_extraction(uuid,uuid) from public, anon, authenticated;
grant execute on function public.reserve_kyc_extraction(uuid,uuid) to service_role;

create index if not exists parking_requests_owner_history_idx on public.parking_requests (owner_id, created_at desc, id desc);
create index if not exists operator_requests_owner_history_idx on public.operator_requests (owner_id, created_at desc, id desc);
create index if not exists technician_requests_owner_history_idx on public.technician_requests (owner_id, created_at desc, id desc);

-- Draft uploads do not enter review until an explicit, atomic submission.
-- Existing files retain their prior behaviour/state; no existing file is removed.
alter table public.equipment_photos add column if not exists is_draft boolean not null default false;
alter table public.equipment_proofs add column if not exists is_draft boolean not null default false;

create or replace function public.guard_machine_file_draft() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' or is_staff(array['admin']) then return case when tg_op = 'DELETE' then old else new end; end if;
  if current_setting('rigr.submitting_machine', true) = 'yes' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'UPDATE' then
    if new.is_draft is distinct from old.is_draft or new.equipment_id is distinct from old.equipment_id then
      raise exception 'Use Send for review to submit draft files';
    end if;
    if not old.is_draft then raise exception 'Submitted files cannot be changed. Upload a replacement.'; end if;
  end if;
  if tg_op = 'DELETE' then
    if tg_table_name = 'equipment_photos' then
      if old.locked then raise exception 'Approved machine photos cannot be removed'; end if;
    elsif not old.is_draft and old.kind not like '%_pending'
      and exists(select 1 from equipment where id=old.equipment_id and status in ('live','pending')) then
      raise exception 'Keep the existing ownership proof until its replacement is approved';
    end if;
    return old;
  end if;
  return new;
end $$;
drop trigger if exists machine_photo_draft_guard on public.equipment_photos;
create trigger machine_photo_draft_guard before update or delete on public.equipment_photos for each row execute function public.guard_machine_file_draft();
drop trigger if exists machine_proof_draft_guard on public.equipment_proofs;
create trigger machine_proof_draft_guard before update or delete on public.equipment_proofs for each row execute function public.guard_machine_file_draft();

-- File changes cannot alter machine status or notify reviewers. Submission is explicit.
create or replace function public.machine_files_changed() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  -- Status is changed only by submission, never by upload/removal.
  return null;
end $$;
drop trigger if exists photos_changed on public.equipment_photos;
create trigger photos_changed after insert or update or delete on public.equipment_photos for each row execute function public.machine_files_changed();
drop trigger if exists proofs_changed on public.equipment_proofs;
create trigger proofs_changed after insert or update or delete on public.equipment_proofs for each row execute function public.machine_files_changed();

create or replace function public.equipment_ready(eid uuid) returns boolean
language sql stable set search_path=public as $$
  select (select count(*) from equipment_photos where equipment_id=eid and not is_draft)>=3
    and exists(select 1 from equipment where id=eid and monthly_rate>0)
    and (exists(select 1 from equipment_proofs where equipment_id=eid and not is_draft and kind in ('rc','rc_pending'))
      or (exists(select 1 from equipment_proofs where equipment_id=eid and not is_draft and kind in ('insurance','insurance_pending'))
      and exists(select 1 from equipment_proofs where equipment_id=eid and not is_draft and kind in ('invoice','invoice_pending'))));
$$;

create or replace function public.lock_approved_machine_photos() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.status='live' and old.status is distinct from new.status then
    update equipment_photos set locked=true where equipment_id=new.id and not is_draft;
  end if;
  return new;
end $$;

create or replace function public.submit_machine_draft(machine_id uuid, approve boolean default false)
returns public.equipment language plpgsql security definer set search_path=public as $$
declare m public.equipment; result public.equipment; replacement record;
begin
  select * into m from equipment where id=machine_id for update;
  if not found or auth.uid() is null or not (m.owner_id=auth.uid() or is_staff(array['admin'])) then
    raise exception 'You cannot submit this machine';
  end if;
  if approve and not (is_staff(array['admin']) and m.added_by_admin) then
    raise exception 'Only RIGR can approve its assigned machines';
  end if;
  if m.status in ('pending','live') and not exists(select 1 from equipment_photos where equipment_id=machine_id and is_draft)
     and not exists(select 1 from equipment_proofs where equipment_id=machine_id and is_draft) then
    return m; -- Retry after an interrupted response must not submit twice.
  end if;
  perform set_config('rigr.submitting_machine','yes',true);
  update equipment_photos set is_draft=false where equipment_id=machine_id and is_draft;
  -- A failed cleanup or ambiguous upload response can leave two saved drafts.
  -- Submit only the newest choice for each document kind; never remove originals.
  delete from equipment_proofs where id in (
    select id from (select id,row_number() over(partition by kind order by created_at desc,id desc) position
      from equipment_proofs where equipment_id=machine_id and is_draft) choices where position>1
  );
  update equipment_proofs set is_draft=false where equipment_id=machine_id and is_draft;
  if not equipment_ready(machine_id) then raise exception 'Add at least 3 photos, a rental rate and ownership proof before sending for review'; end if;
  if approve then
    -- Explicit staff approval also handles revisions to an already-live machine.
    for replacement in select distinct on (kind) id,kind from equipment_proofs
      where equipment_id=machine_id and not is_draft and kind like '%_pending'
      order by kind,created_at desc,id desc loop
      delete from equipment_proofs where equipment_id=machine_id
        and kind in (replace(replacement.kind,'_pending',''),replacement.kind)
        and id<>replacement.id and not is_draft;
      update equipment_proofs set kind=replace(kind,'_pending','') where id=replacement.id;
    end loop;
    update equipment_photos set locked=true where equipment_id=machine_id and not is_draft;
  end if;
  update equipment set status=case when approve then 'live' else 'pending' end,
    review_note=case when approve then null else 'Machine files submitted for RIGR review.' end
    where id=machine_id returning * into result;
  perform set_config('rigr.submitting_machine','',true);
  return result;
end $$;
revoke all on function public.submit_machine_draft(uuid,boolean) from public;
grant execute on function public.submit_machine_draft(uuid,boolean) to authenticated;
notify pgrst, 'reload schema';

-- Query access paths for lists, ownership checks, file lookups and cleanup.
-- Additive indexes only. No policy, ownership, permission or vendor-data changes.
-- Deploy through the normal migration process during a quiet period.
set lock_timeout = '3s';
set statement_timeout = '60s';
create index if not exists profiles_review_status_role_id_idx on public.profiles (status, role, id);
create index if not exists equipment_owner_created_id_idx on public.equipment (owner_id, created_at desc, id desc);
create index if not exists equipment_status_id_idx on public.equipment (status, id);
create index if not exists equipment_photos_equipment_created_idx on public.equipment_photos (equipment_id, created_at desc, id desc);
create index if not exists equipment_proofs_equipment_created_idx on public.equipment_proofs (equipment_id, created_at desc, id desc);
create index if not exists kyc_documents_owner_kind_idx on public.kyc_documents (owner_id, kind);
create index if not exists notifications_user_created_id_idx on public.notifications (user_id, created_at desc, id desc);
create index if not exists parking_requests_status_id_idx on public.parking_requests (status, id);
create index if not exists technician_requests_status_id_idx on public.technician_requests (status, id);
create index if not exists operator_requests_status_id_idx on public.operator_requests (status, id);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
create index if not exists reports_author_idx on public.reports (author_id);
reset lock_timeout;
reset statement_timeout;

-- Technician service tracking (20261230140000).
-- Technician tracking: database-authorized transitions, private conversations,
-- vendor-confirmed closure, immutable updates, and scoped private attachments.
begin;
alter table public.technician_requests
  add column if not exists tracking_version integer not null default 0,
  add column if not exists technician_phone text,
  add column if not exists visit_start timestamptz,
  add column if not exists visit_end timestamptz,
  add column if not exists arrived_at timestamptz,
  add column if not exists work_outcome text,
  add column if not exists work_summary text,
  add column if not exists confirmed_at timestamptz,
  add column if not exists feedback_rating integer check(feedback_rating between 1 and 5),
  add column if not exists feedback_comment text,
  add column if not exists feedback_at timestamptz,
  add column if not exists decision_reason text,
  add column if not exists updated_at timestamptz;
alter table public.technician_requests drop constraint if exists technician_requests_status_check;
alter table public.technician_requests add constraint technician_requests_status_check
  check(status in ('requested','assigned','scheduled','on_site','awaiting_confirmation','visited','closed','declined','cancelled'));
alter table public.technician_requests drop constraint if exists technician_visit_window_check;
alter table public.technician_requests add constraint technician_visit_window_check check(visit_end is null or (visit_start is not null and visit_end > visit_start));
alter table public.technician_requests drop constraint if exists technician_outcome_check;
alter table public.technician_requests add constraint technician_outcome_check check(work_outcome is null or work_outcome in ('resolved','parts_required','revisit','unable','follow_up'));

create table if not exists public.technician_request_updates (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.technician_requests(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  author_role text not null check(author_role in ('staff','vendor')),
  command_id uuid not null,
  action text not null,
  visibility text not null default 'public' check(visibility in ('public','staff')),
  body text not null check(length(body) between 1 and 2000),
  from_status text,
  to_status text,
  details jsonb not null default '{}'::jsonb,
  attachments jsonb not null default '[]'::jsonb check(jsonb_typeof(attachments)='array' and jsonb_array_length(attachments)<=3),
  created_at timestamptz not null default now(),
  unique(author_id,command_id)
);
create index if not exists technician_updates_request_time_idx on public.technician_request_updates(request_id,created_at desc,id desc);
alter table public.technician_request_updates enable row level security;

create or replace function public.technician_request_access(request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.technician_requests r
    where r.id=request_id and (r.owner_id=auth.uid() or public.is_staff(array['admin'])));
$$;
revoke all on function public.technician_request_access(uuid) from public,anon;
grant execute on function public.technician_request_access(uuid) to authenticated;
drop policy if exists technician_updates_read on public.technician_request_updates;
create policy technician_updates_read on public.technician_request_updates for select to authenticated
using(public.technician_request_access(request_id) and (visibility='public' or public.is_staff(array['admin'])));
revoke all on public.technician_request_updates from public,anon,authenticated;
grant select on public.technician_request_updates to authenticated;
-- No direct state/feedback writes: the RPC locks the row and enforces the workflow.
revoke insert,update,delete on public.technician_requests from public,anon,authenticated;
grant insert(owner_id,equipment_id,problem_type,details,urgency,city,preferred_time) on public.technician_requests to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('technician-request-files','technician-request-files',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create or replace function public.technician_file_access(file_path text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare parts text[]; rid uuid;
begin
  parts:=string_to_array(file_path,'/');
  begin rid:=parts[1]::uuid; exception when invalid_text_representation then return false; end;
  if not public.technician_request_access(rid) then return false; end if;
  return parts[2]=auth.uid()::text or public.is_staff(array['admin']) or exists(
    select 1 from public.technician_request_updates u where u.request_id=rid and u.visibility='public'
      and u.attachments @> jsonb_build_array(jsonb_build_object('path',file_path)));
end $$;
revoke all on function public.technician_file_access(text) from public,anon;
grant execute on function public.technician_file_access(text) to authenticated;
drop policy if exists technician_files_read on storage.objects;
create policy technician_files_read on storage.objects for select to authenticated
using(bucket_id='technician-request-files' and public.technician_file_access(name));
drop policy if exists technician_files_insert on storage.objects;
create policy technician_files_insert on storage.objects for insert to authenticated with check(
  bucket_id='technician-request-files' and (storage.foldername(name))[2]=auth.uid()::text
  and (public.is_staff(array['admin']) or exists(select 1 from public.profiles where id=auth.uid() and status='approved'))
  and public.technician_file_access(name)
  and exists(select 1 from public.technician_requests r where r.id::text=(storage.foldername(name))[1]
    and r.status in ('requested','assigned','scheduled','on_site','awaiting_confirmation')));
drop policy if exists technician_files_remove_unattached on storage.objects;
create policy technician_files_remove_unattached on storage.objects for delete to authenticated using(
  bucket_id='technician-request-files' and (storage.foldername(name))[2]=auth.uid()::text
  and public.technician_file_access(name)
  and not exists(select 1 from public.technician_request_updates u where u.attachments @> jsonb_build_array(jsonb_build_object('path',name))));

create or replace function public.update_technician_request(p_request_id uuid,p_expected_version integer,p_action text,p_data jsonb,p_command_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); staff boolean:=public.is_staff(array['admin']); r public.technician_requests%rowtype;
  previous_status text; message text; visibility text:='public'; extra jsonb:='{}'; files jsonb:=coalesce(p_data->'attachments','[]'::jsonb);
  file jsonb; file_path text; rating integer; feedback text; event_id uuid; start_time timestamptz; end_time timestamptz;
begin
  if actor is null or p_command_id is null then raise exception 'Sign in to update this request.'; end if;
  select * into r from public.technician_requests where id=p_request_id for update;
  if not found or (not staff and r.owner_id<>actor) then raise exception 'Request unavailable.'; end if;
  if not staff and not exists(select 1 from public.profiles where id=actor and status='approved') then raise exception 'Your account must be approved.'; end if;
  if exists(select 1 from public.technician_request_updates where author_id=actor and command_id=p_command_id and request_id=r.id) then return to_jsonb(r); end if;
  if exists(select 1 from public.technician_request_updates where author_id=actor and command_id=p_command_id) then raise exception 'Use a new update identifier.'; end if;
  if p_action not in ('message','note') and r.tracking_version is distinct from p_expected_version then raise exception 'The request changed. Refresh it before updating.'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or jsonb_typeof(files)<>'array' or jsonb_array_length(files)>3 then raise exception 'Invalid update.'; end if;
  if r.status in ('closed','declined','cancelled','visited') and p_action<>'feedback' then raise exception 'This request is in history and cannot be changed.'; end if;
  if p_action in ('message','note') and (select count(*) from public.technician_request_updates where request_id=r.id and author_id=actor and action in ('message','note') and created_at>clock_timestamp()-interval '1 minute')>=20 then raise exception 'Too many messages. Wait a minute before sending another.';end if;
  previous_status:=r.status;
  if p_action in ('assign','schedule','arrive','outcome','decline','note') and not staff then raise exception 'Only an authorized admin can update the visit.'; end if;
  if p_action in ('confirm','needs_help','feedback','cancel') and actor<>r.owner_id then raise exception 'Only the requesting vendor can confirm or cancel.'; end if;

  case p_action
    when 'assign' then
      if r.status not in ('requested','assigned','scheduled') then raise exception 'Assignment is not available at this stage.'; end if;
      if length(trim(coalesce(p_data->>'name',''))) not between 2 and 120 then raise exception 'Enter the technician name.'; end if;
      if coalesce(p_data->>'phone','')<>'' and (p_data->>'phone') !~ '^\+?[0-9][0-9 ()-]{7,19}$' then raise exception 'Enter a valid technician phone number.'; end if;
      r.technician_name:=trim(p_data->>'name'); r.technician_phone:=nullif(trim(p_data->>'phone'),'');
      -- Reassignment invalidates the old visit window explicitly.
      r.status:='assigned';r.visit_start:=null;r.visit_end:=null;r.arrived_at:=null;r.work_outcome:=null;r.work_summary:=null;
      message:='Technician assigned';extra:=jsonb_build_object('technician_name',r.technician_name);
    when 'schedule' then
      if r.status not in ('assigned','scheduled','on_site') then raise exception 'Assign a technician before scheduling.'; end if;
      if coalesce(trim(r.technician_name),'')='' then raise exception 'Assign a technician before scheduling.';end if;
      start_time:=(p_data->>'start')::timestamptz; end_time:=(p_data->>'end')::timestamptz;
      if start_time is null or end_time is null or end_time<=start_time or start_time<clock_timestamp()-interval '5 minutes' then raise exception 'Choose a future visit window with a later end time.'; end if;
      r.status:='scheduled';r.visit_start:=start_time;r.visit_end:=end_time;r.arrived_at:=null;r.work_outcome:=null;r.work_summary:=null;
      message:='Visit scheduled';extra:=jsonb_build_object('visit_start',start_time,'visit_end',end_time);
    when 'arrive' then
      if r.status<>'scheduled' then raise exception 'Schedule the visit before recording arrival.'; end if;
      r.status:='on_site';r.arrived_at:=clock_timestamp();message:='Technician arrival recorded by RIGR admin';
    when 'outcome' then
      if r.status<>'on_site' then raise exception 'Record arrival before the work outcome.'; end if;
      if coalesce(p_data->>'outcome','') not in ('resolved','parts_required','revisit','unable') then raise exception 'Choose a work outcome.'; end if;
      if length(trim(coalesce(p_data->>'summary',''))) not between 5 and 2000 then raise exception 'Add a clear work summary for the vendor.'; end if;
      r.work_outcome:=p_data->>'outcome';r.work_summary:=trim(p_data->>'summary');
      r.status:=case when r.work_outcome='resolved' then 'awaiting_confirmation' else 'on_site' end;
      message:=r.work_summary;extra:=jsonb_build_object('outcome',r.work_outcome);
    when 'confirm' then
      if r.status<>'awaiting_confirmation' then raise exception 'The work is not awaiting confirmation.'; end if;
      r.status:='closed';r.confirmed_at:=clock_timestamp();message:='Vendor confirmed that the problem is resolved';
    when 'needs_help' then
      if r.status<>'awaiting_confirmation' then raise exception 'The work is not awaiting confirmation.'; end if;
      if length(trim(coalesce(p_data->>'body',''))) not between 5 and 2000 then raise exception 'Explain what still needs attention.'; end if;
      r.status:='on_site';r.work_outcome:='follow_up';message:=trim(p_data->>'body');
    when 'feedback' then
      if r.status<>'closed' or r.confirmed_at is null then raise exception 'Confirm resolution before rating this visit.'; end if;
      if r.feedback_at is not null then raise exception 'Feedback has already been submitted.'; end if;
      message:='Vendor feedback submitted';
    when 'cancel' then
      if r.status not in ('requested','assigned','scheduled') then raise exception 'Contact RIGR to discuss changes after arrival.'; end if;
      r.status:='cancelled';message:='Vendor cancelled this request';
    when 'decline' then
      if r.status not in ('requested','assigned','scheduled') then raise exception 'Record a work outcome for an on-site visit.'; end if;
      if length(trim(coalesce(p_data->>'body',''))) not between 5 and 2000 then raise exception 'Explain why this request is declined.'; end if;
      r.status:='declined';r.decision_reason:=trim(p_data->>'body');message:=r.decision_reason;
    when 'message' then
      if length(trim(coalesce(p_data->>'body',''))) not between 1 and 2000 then raise exception 'Write a message (up to 2000 characters).'; end if;
      message:=trim(p_data->>'body');
    when 'note' then
      if length(trim(coalesce(p_data->>'body',''))) not between 1 and 2000 then raise exception 'Write an internal note (up to 2000 characters).'; end if;
      visibility:='staff';message:=trim(p_data->>'body');
    else raise exception 'Unknown request action.';
  end case;

  if p_action in ('confirm','feedback','needs_help') then
    rating:=(p_data->>'rating')::integer;feedback:=nullif(trim(p_data->>'comment'),'');
    if rating is not null and rating not between 1 and 5 then raise exception 'Choose a rating from 1 to 5.'; end if;
    if length(coalesce(feedback,''))>1000 then raise exception 'Keep feedback under 1000 characters.'; end if;
    if p_action='feedback' and rating is null and feedback is null then raise exception 'Add a rating or a comment.'; end if;
    if rating is not null or feedback is not null then r.feedback_rating:=rating;r.feedback_comment:=feedback;r.feedback_at:=clock_timestamp();extra:=extra||jsonb_build_object('feedback_rating',rating,'feedback_comment',feedback);end if;
  end if;
  if jsonb_array_length(files)>0 and p_action not in ('message','note','outcome') then raise exception 'Files cannot be attached to this action.'; end if;
  for file in select value from jsonb_array_elements(files) loop
    file_path:=file->>'path';
    if coalesce(file_path,'') not like r.id::text||'/'||actor::text||'/%'
      or length(coalesce(file->>'name','')) not between 1 and 200
      or coalesce(file->>'type','') not in ('image/jpeg','image/png','image/webp','application/pdf')
      or coalesce((file->>'size')::bigint,0) not between 1 and 5242880
      or not exists(select 1 from storage.objects where bucket_id='technician-request-files' and name=file_path)
    then raise exception 'The attachment is invalid or not uploaded by you.';end if;
  end loop;
  if p_action not in ('message','note') then
    r.tracking_version:=r.tracking_version+1;r.updated_at:=clock_timestamp();
    update public.technician_requests set status=r.status,tracking_version=r.tracking_version,updated_at=r.updated_at,
      technician_name=r.technician_name,technician_phone=r.technician_phone,visit_start=r.visit_start,visit_end=r.visit_end,
      arrived_at=r.arrived_at,work_outcome=r.work_outcome,work_summary=r.work_summary,confirmed_at=r.confirmed_at,
      feedback_rating=r.feedback_rating,feedback_comment=r.feedback_comment,feedback_at=r.feedback_at,decision_reason=r.decision_reason where id=r.id;
  end if;
  insert into public.technician_request_updates(request_id,author_id,author_role,command_id,action,visibility,body,from_status,to_status,details,attachments)
  values(r.id,actor,case when staff then 'staff' else 'vendor' end,p_command_id,p_action,visibility,message,previous_status,r.status,extra,files) returning id into event_id;
  insert into public.audit_log(actor_id,action,target) values(actor,'technician_'||p_action,r.id::text);
  if visibility='public' then
    if staff then
      with created as (
        insert into public.notifications(user_id,kind,ref_id,text) values(r.owner_id,'request_technician_update',r.id,
          case when p_action='message' then 'RIGR sent a message about your technician request.' else 'Your technician request has a new visit update.' end) returning id,user_id,kind,ref_id,text
      ) insert into public.notification_outbox(notification_id,user_id,kind,ref_id,text) select id,user_id,kind,ref_id,text from created;
    else
      with created as (
        insert into public.notifications(user_id,kind,ref_id,text)
        select id,'admin_technician',r.id,'A vendor updated a technician request.' from public.profiles where role in ('admin','super_admin') and status='approved' and id<>actor returning id,user_id,kind,ref_id,text
      ) insert into public.notification_outbox(notification_id,user_id,kind,ref_id,text) select id,user_id,kind,ref_id,text from created;
    end if;
  end if;
  return to_jsonb(r);
end $$;
revoke all on function public.update_technician_request(uuid,integer,text,jsonb,uuid) from public,anon;
grant execute on function public.update_technician_request(uuid,integer,text,jsonb,uuid) to authenticated;

-- Keep all non-terminal tracking stages in duplicate-open-request protection.
create or replace function public.has_open_request(tbl text,eid uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if tbl='technician_requests' then return exists(select 1 from public.technician_requests where equipment_id=eid and status in ('requested','assigned','scheduled','on_site','awaiting_confirmation'));
  else return exists(select 1 from public.operator_requests where equipment_id=eid and status in ('requested','matching'));end if;
end $$;
-- Preserve the existing cancellation API for old clients, but route technician cancellation through the same state machine.
create or replace function public.cancel_benefit_request(request_kind text,request_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare requester uuid:=auth.uid(); r public.technician_requests%rowtype;
begin
  if requester is null then return false;end if;
  case request_kind
    when 'technician' then
      select * into r from public.technician_requests where id=request_id and owner_id=requester for update;
      if not found then return false;end if;
      if r.status='cancelled' then return true;end if;
      if r.status not in ('requested','assigned','scheduled') then return false;end if;
      perform public.update_technician_request(r.id,r.tracking_version,'cancel','{}',gen_random_uuid());return true;
    when 'operator' then update public.operator_requests set status='cancelled' where id=request_id and owner_id=requester and status in ('requested','matching');
      return found or exists(select 1 from public.operator_requests where id=request_id and owner_id=requester and status='cancelled');
    when 'parking' then update public.parking_requests set status='cancelled' where id=request_id and owner_id=requester and status='requested';
      return found or exists(select 1 from public.parking_requests where id=request_id and owner_id=requester and status='cancelled');
    else return false;
  end case;
end $$;
revoke all on function public.cancel_benefit_request(text,uuid) from public,anon;
grant execute on function public.cancel_benefit_request(text,uuid) to authenticated;
-- Realtime never bypasses RLS. Private notes remain invisible to vendors.
do $$begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.technician_request_updates; exception when duplicate_object then null; end;
  end if;
end $$;
notify pgrst,'reload schema';
commit;

-- Parking capacity: 20270102160000_parking_capacity.sql
-- Approved requests occupy one slot per inclusive calendar date.
create index if not exists parking_requests_approved_capacity_idx
  on public.parking_requests (location_id, from_date, to_date)
  where status = 'approved';

create or replace function public.parking_peak_occupancy(
  p_location uuid, p_from date, p_to date, p_exclude uuid default null
) returns bigint
language sql volatile security definer set search_path = ''
as $$
  with stays as (
    select greatest(r.from_date, p_from) as starts, least(r.to_date, p_to) as ends
    from public.parking_requests r
    where r.location_id = p_location and r.status = 'approved'
      and r.from_date <= p_to and r.to_date >= p_from
      and (p_exclude is null or r.id <> p_exclude)
  ), events as (
    select (starts - date '2000-01-01')::bigint as day, 1::bigint as delta from stays
    union all
    select (ends - date '2000-01-01')::bigint + 1, -1::bigint from stays
  ), daily as (
    select day, sum(delta) as delta from events group by day
  ), occupied as (
    select sum(delta) over (order by day rows unbounded preceding) as total from daily
  )
  select coalesce(max(total), 0)::bigint from occupied;
$$;

revoke all on function public.parking_peak_occupancy(uuid, date, date, uuid)
  from public, anon, authenticated;

create or replace function public.enforce_parking_capacity()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  yard public.parking_locations%rowtype;
  excluded uuid;
begin
  if new.status <> 'approved' then return new; end if;
  if tg_op = 'UPDATE' then
    if row(new.id, new.status, new.location_id, new.from_date, new.to_date)
       is not distinct from row(old.id, old.status, old.location_id, old.from_date, old.to_date) then
      return new;
    end if;
    excluded := old.id;
  else
    excluded := new.id;
  end if;

  if new.location_id is null then
    raise exception using errcode = 'PT400', message = 'Select a listed parking yard before approving this request.';
  end if;
  if new.from_date is null or new.to_date is null
     or not isfinite(new.from_date) or not isfinite(new.to_date) or new.to_date < new.from_date then
    raise exception using errcode = '22023', message = 'Select a valid parking date range.';
  end if;

  -- This row is both the yard mutex and a write conflict for repeatable-read
  -- transactions. A lock alone would not refresh their old occupancy snapshot.
  update public.parking_locations set slots = slots
    where id = new.location_id returning * into yard;
  if not found then
    raise exception using errcode = 'PT400', message = 'Select a listed parking yard before approving this request.';
  end if;
  if not yard.active or yard.slots < 1 then
    raise exception using errcode = 'PT409', message = 'This parking yard is closed or has no available slots.';
  end if;
  if yard.max_days < 1 or (new.to_date - new.from_date)::bigint + 1 > yard.max_days then
    raise exception using errcode = '22023', message = 'The parking stay exceeds this yard''s maximum days.';
  end if;
  if public.parking_peak_occupancy(new.location_id, new.from_date, new.to_date, excluded) >= yard.slots then
    raise exception using errcode = 'PT409', message = 'Parking capacity is full for one or more selected dates.';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_parking_capacity() from public, anon, authenticated;
drop trigger if exists parking_capacity_guard on public.parking_requests;
create trigger parking_capacity_guard
before insert or update on public.parking_requests
for each row execute function public.enforce_parking_capacity();

create or replace function public.enforce_parking_slot_reduction()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.slots < 0 then
    raise exception using errcode = '22023', message = 'Parking slots must be zero or a positive whole number.';
  end if;
  if tg_op = 'UPDATE' and new.slots < old.slots then
    if public.parking_peak_occupancy(new.id, current_date, 'infinity'::date) > new.slots then
      raise exception using errcode = 'PT409', message = 'Parking slots cannot be reduced below approved bookings.';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_parking_slot_reduction() from public, anon, authenticated;
drop trigger if exists parking_slots_guard on public.parking_locations;
create trigger parking_slots_guard
before insert or update of slots on public.parking_locations
for each row execute function public.enforce_parking_slot_reduction();

notify pgrst, 'reload schema';
