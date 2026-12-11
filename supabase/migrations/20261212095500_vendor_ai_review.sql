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

create or replace function public.begin_vendor_review(p_owner uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p public.profiles%rowtype;
  identifiers text[];
  repeat_submission boolean;
  attempt uuid;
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
revoke all on function public.begin_vendor_review(uuid) from public, anon, authenticated;
grant execute on function public.begin_vendor_review(uuid) to service_role;


create or replace function public.finish_vendor_ai_review(p_owner uuid, p_attempt uuid, p_approved boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.profiles%rowtype;
  latest_attempt uuid;
  applied boolean := false;
begin
  select * into p from public.profiles where id = p_owner for update;
  if not found then return null; end if;
  select id into latest_attempt from public.vendor_review_attempts
    where owner_id = p_owner order by submitted_at desc, id desc limit 1;
  if p.status = 'pending' and latest_attempt = p_attempt then
    update public.profiles set
      status = case when p_approved then 'approved' else 'rejected' end,
      role = case when p_approved then 'vendor' else p.role end,
      reject_reason = case when p_approved then null else p_reason end
    where id = p_owner returning * into p;
    applied := true;
  end if;
  return jsonb_build_object('status', p.status, 'reject_reason', p.reject_reason, 'applied', applied);
end $$;
revoke all on function public.finish_vendor_ai_review(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.finish_vendor_ai_review(uuid, uuid, boolean, text) to service_role;

notify pgrst, 'reload schema';
