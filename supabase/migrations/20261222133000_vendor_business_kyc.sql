alter table public.profiles
  add column business_type text check (business_type in ('proprietor','company','llp','partnership')),
  add column representative_role text check (representative_role in ('principal','authorized')),
  add column representative_name text check (representative_name = btrim(representative_name) and char_length(representative_name) between 1 and 150);

alter table public.kyc_documents drop constraint if exists kyc_documents_kind_check;
alter table public.kyc_documents add constraint kyc_documents_kind_check
  check (kind in ('pan','gst','cheque','address','authority'));
alter table public.kyc_documents add constraint kyc_authority_owner_path
  check (kind <> 'authority' or (split_part(path,'/',1) = owner_id::text and strpos(path,'..') = 0));

create or replace function public.guard_vendor_representative()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') and not public.is_staff(array['admin','kyc'])
      and old.status not in ('draft','rejected') then
    new.business_type := old.business_type;
    new.representative_role := old.representative_role;
    new.representative_name := old.representative_name;
  end if;
  if new.status = 'approved' and old.status is distinct from new.status
      and new.business_type is not null
      and (new.business_type <> 'proprietor' or new.representative_role is distinct from 'principal')
      and not exists (
        select from public.kyc_documents d join storage.objects o on o.bucket_id = 'owner-docs' and o.name = d.path
        where d.owner_id = new.id and d.kind = 'authority'
          and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,10}$'
            then (o.metadata->>'size')::bigint between 1 and 1048576 else false end
      ) then
    raise exception 'Signing authority proof is required before approval.';
  end if;
  return new;
end $$;

create trigger vendor_representative_guard
before update on public.profiles for each row execute function public.guard_vendor_representative();

create or replace function public.decide_vendor_registration(
  p_owner uuid, p_snapshot jsonb, p_decision text, p_report jsonb,
  p_reasons text[] default array[]::text[], p_gstin text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  vendor public.profiles%rowtype;
  snapshot jsonb;
  required_kinds text[];
  has_gst boolean;
  authority_required boolean;
  reason text;
  outcome text;
  old_reason text;
  attempt uuid;
  notification uuid;
  application_fingerprint text;
begin
  perform pg_advisory_xact_lock(171072, 1);
  select * into vendor from public.profiles where id = p_owner for update;
  if not found or vendor.role not in ('owner','vendor') then return jsonb_build_object('mode', 'unavailable'); end if;
  if vendor.status in ('approved','pending') then return jsonb_build_object('mode',vendor.status); end if;
  if vendor.status not in ('draft','rejected') then return jsonb_build_object('mode','unavailable'); end if;
  if p_decision is null or p_decision not in ('approve','reject','manual','retry') then raise exception 'Invalid registration decision'; end if;

  select jsonb_build_object('pan',vendor.pan,'gstin',vendor.gstin,'business_name',vendor.business_name,
    'business_type',vendor.business_type,'representative_name',vendor.representative_name,'representative_role',vendor.representative_role,
    'mobile',coalesce(vendor.contact_mobile,vendor.mobile),'verified_mobile',vendor.mobile,'alias_id',vendor.alias_id,'status',vendor.status,
    'documents',coalesce(jsonb_object_agg(d.id,jsonb_build_object('kind',d.kind,'path',d.path)),'{}'::jsonb))
  into snapshot from public.kyc_documents d where d.owner_id = p_owner;
  if snapshot is distinct from p_snapshot then return jsonb_build_object('mode','changed'); end if;
  application_fingerprint := encode(sha256(convert_to((snapshot - 'status')::text,'UTF8')),'hex');
  has_gst := coalesce(btrim(vendor.gstin),'') <> '' or exists (select from public.kyc_documents where owner_id = p_owner and kind = 'gst');
  required_kinds := case when has_gst then array['pan','gst','cheque'] else array['pan','cheque','address'] end;
  authority_required := vendor.business_type is distinct from 'proprietor' or vendor.representative_role is distinct from 'principal';
  if authority_required then required_kinds := array_append(required_kinds, 'authority'); end if;
  if vendor.business_type is null or vendor.representative_role is null or vendor.representative_name is null
    or coalesce(upper(btrim(vendor.pan)), '') !~ '^[A-Z]{5}[0-9]{4}[A-Z]$'
    or substring(upper(btrim(vendor.pan)), 4, 1) is distinct from
        (case vendor.business_type when 'proprietor' then 'P' when 'company' then 'C' else 'F' end)
    or coalesce(btrim(vendor.business_name),'') = '' or vendor.alias_id is null or coalesce(btrim(coalesce(vendor.contact_mobile,vendor.mobile)),'') = ''
    or exists (select from unnest(required_kinds) required(kind) where not exists (
      select from public.kyc_documents d where d.owner_id = p_owner and d.kind = required.kind)) then
    return jsonb_build_object('mode','incomplete');
  end if;

  -- A rejected application can only transition to staff review, even if a late
  -- automatic result reports success. The snapshot includes the old status.
  if vendor.status = 'rejected' then
    if p_decision <> 'manual' then return jsonb_build_object('mode','changed'); end if;
    if exists (select from public.vendor_review_attempts a where a.owner_id = p_owner
      and a.verification_report->>'outcome' = 'rejected'
      and a.verification_report->>'application_fingerprint' = application_fingerprint) then
      return jsonb_build_object('mode','unchanged');
    end if;
    outcome := 'manual';
    old_reason := vendor.reject_reason;
  elsif p_decision = 'retry' then
    insert into public.vendor_verification_retries(owner_id,snapshot) values (p_owner,snapshot)
    on conflict (owner_id) do update set snapshot = excluded.snapshot, attempts = 0, retry_at = excluded.retry_at
    where vendor_verification_retries.snapshot is distinct from excluded.snapshot;
    return jsonb_build_object('mode','retry');
  elsif p_decision = 'reject' then
    if coalesce(cardinality(p_reasons),0) = 0 then raise exception 'Missing rejection reasons'; end if;
    reason := array_to_string(p_reasons,' ');
    outcome := 'rejected';
  elsif p_decision = 'manual' and (authority_required or not has_gst) then
    if has_gst and (p_gstin is null or substring(p_gstin,3,10) is distinct from upper(btrim(vendor.pan))
      or (coalesce(btrim(vendor.gstin),'') <> '' and upper(btrim(vendor.gstin)) <> p_gstin)) then
      return jsonb_build_object('mode','changed');
    end if;
    outcome := 'manual';
  elsif p_decision = 'approve' then
    if authority_required or not has_gst then return jsonb_build_object('mode','changed'); end if;
    if has_gst and (p_gstin is null or substring(p_gstin,3,10) is distinct from upper(btrim(vendor.pan))
      or (coalesce(btrim(vendor.gstin),'') <> '' and upper(btrim(vendor.gstin)) <> p_gstin)) then
      return jsonb_build_object('mode','changed');
    end if;
    outcome := 'approved';
  else
    return jsonb_build_object('mode','unavailable');
  end if;

  if vendor.status = 'draft' and outcome in ('approved','manual') and exists (
    select from public.profiles other where other.id <> p_owner and other.role in ('owner','vendor')
      and other.status in ('approved','pending') and (
        (has_gst and upper(btrim(other.gstin)) = p_gstin)
        or (not has_gst and upper(btrim(other.pan)) = upper(btrim(vendor.pan)))
      )
  ) then
    reason := case when has_gst then 'This GSTIN is already associated with another registration.'
      else 'This PAN is already associated with another registration.' end;
    p_reasons := array[reason];
    outcome := 'rejected';
  end if;

  if outcome in ('approved','manual') and exists (
    select from public.kyc_documents d left join storage.objects o on o.bucket_id = 'owner-docs' and o.name = d.path
    where d.owner_id = p_owner and (case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,10}$'
      then (o.metadata->>'size')::bigint not between 1 and 1048576 else true end)
  ) then return jsonb_build_object('mode','invalid_file_size'); end if;

  insert into public.vendor_review_attempts(owner_id,fingerprints,verification_report)
  values (p_owner, public.vendor_review_fingerprints(vendor.email,coalesce(vendor.contact_mobile,vendor.mobile),vendor.pan,coalesce(p_gstin,vendor.gstin)),
    coalesce(p_report,'{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object('outcome',outcome,'reason',reason,'previous_issue',old_reason,
      'application_fingerprint',case when outcome = 'rejected' then application_fingerprint end)))
    returning id into attempt;
  update public.profiles set status = case when outcome = 'manual' then 'pending' else outcome end,
    role = case when outcome = 'approved' then 'vendor' else vendor.role end,
    gstin = case when outcome in ('approved','manual') and has_gst then coalesce(p_gstin,vendor.gstin) else vendor.gstin end,
    registration_attempts = vendor.registration_attempts + 1, reject_reason = reason,
    rejection_source = case when outcome = 'rejected' then 'ai' end,
    reviewed_at = case when outcome <> 'manual' then clock_timestamp() end, reviewed_by = null where id = p_owner;
  if outcome = 'rejected' then
    insert into public.notifications(user_id,kind,ref_id,text) values (p_owner,'registration_correction',attempt,'Registration rejected. ' || reason)
      returning id into notification;
  elsif outcome = 'approved' then
    insert into public.notifications(user_id,kind,ref_id,text)
    values (p_owner,'registration_approved',attempt,'Registration approved. You can now log in.');
  end if;
  delete from public.vendor_verification_retries where owner_id = p_owner;
  delete from public.vendor_gst_prechecks where owner_id = p_owner;
  return jsonb_build_object('mode',outcome,'reason',reason,'reasons',p_reasons,'notification_id',notification);
end $$;
revoke all on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) from public, anon, authenticated;
grant execute on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) to service_role;
notify pgrst, 'reload schema';
