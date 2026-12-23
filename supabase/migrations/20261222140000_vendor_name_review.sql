-- Keep the decision, recovery claim and queue transition in the same transaction.
alter table public.kyc_document_extractions
  add column if not exists cache_hit boolean not null default false,
  add column if not exists read_count integer not null default 1;

create table if not exists public.vendor_pan_reads (
  owner_id uuid references public.profiles(id) on delete cascade,
  content_hash text, model text, holder_name text, state text not null default 'reserved',
  primary key(owner_id,content_hash,model)
);
alter table public.vendor_pan_reads enable row level security;
revoke all on public.vendor_pan_reads from public, anon, authenticated;
grant select,insert,update,delete on public.vendor_pan_reads to service_role;
grant select on public.vendor_pan_reads to authenticated;
drop policy if exists pan_reads_staff on public.vendor_pan_reads;
create policy pan_reads_staff on public.vendor_pan_reads for select to authenticated
  using (public.is_staff(array['admin','kyc']));

-- Bind writes to the current file, even when replacement races a provider response.
create or replace function public.guard_current_kyc_extraction() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  perform 1 from public.kyc_documents where id=new.document_id and owner_id=new.owner_id
    and path=new.source_path for share;
  if not found then raise exception 'Document changed during extraction'; end if;
  if tg_op='UPDATE' and old.source_path=new.source_path and old.content_hash=new.content_hash
      and old.model=new.model then
    -- Concurrent first reads must not silently swap the evidence after a decision.
    if old.extracted is distinct from new.extracted then
      new.extracted := old.extracted;
      new.checks := old.checks;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists current_extraction_only on public.kyc_document_extractions;
create trigger current_extraction_only before insert or update on public.kyc_document_extractions
  for each row execute function public.guard_current_kyc_extraction();

grant select(attempts) on public.vendor_verification_retries to authenticated;
create or replace function public.claim_vendor_verification_retries(p_limit integer default 2)
returns setof public.vendor_verification_retries
language sql security definer set search_path = public as $$
  with due as (
    select owner_id from public.vendor_verification_retries where retry_at <= clock_timestamp() and attempts < 4
    order by retry_at limit least(greatest(coalesce(p_limit, 2), 1), 10) for update skip locked
  )
  update public.vendor_verification_retries retry set attempts = retry.attempts + 1,
    retry_at = clock_timestamp() + interval '10 minutes' * power(2, retry.attempts)
  from due where retry.owner_id = due.owner_id returning retry.*
$$;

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
  review_document_evidence boolean;
  rechecked_rejection boolean;
  rechecked_bank_extraction boolean;
  prior public.vendor_review_attempts%rowtype;
  name_recovery boolean := false;
  legacy_pair constant text := 'The applicant name differs from the proprietor’s PAN name. The PAN holder name differs from the GST legal name.';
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

  if exists (select 1 from public.kyc_documents where owner_id=p_owner and kind=any(required_kinds)
      group by kind having count(*) > 1) then return jsonb_build_object('mode','incomplete'); end if;
  if p_decision = 'approve' and (coalesce(p_report->'reasonCodes','[]'::jsonb) <> '[]'::jsonb
      or p_report->>'reviewReason' is not null) then return jsonb_build_object('mode','changed'); end if;
  review_document_evidence := has_gst
    and coalesce(p_report->>'reviewReason' = 'document_evidence', false)
    and coalesce(p_report->'checks'->>'gst' = 'active', false)
    and (coalesce(p_report->'checks'->>'pan_document' = 'staff_review_required', false)
      or coalesce(p_report->'checks'->>'gst_address' = 'staff_review_required', false)
      or (coalesce(p_report->>'schemaVersion','') = '2' and p_report->'reasonCodes' ?| array[
        'PAN_NAME_CONFLICT','REGISTRY_NAME_CONFLICT','CERTIFICATE_NAME_CONFLICT','APPLICANT_NAME_VARIATION','BANK_TITLE_AMBIGUOUS']));
  rechecked_rejection := review_document_evidence and vendor.business_type = 'proprietor'
    and vendor.representative_role = 'principal' and coalesce(p_report->>'recheckedRejection' = 'true', false)
    and vendor.status = 'rejected'
    and (vendor.reject_reason like '%The holder name on the PAN card is unreadable, missing or uncertain.%'
      or vendor.reject_reason like '%Required details on the PAN card are unreadable or missing.%')
    and vendor.reject_reason like '%The GST certificate address differs from the GST registry address.%'
    and vendor.reject_reason like '%The bank account holder name differs from the PAN holder and business names.%';
  rechecked_bank_extraction := vendor.status = 'rejected' and p_decision = 'manual'
    and coalesce(p_report->>'recheckedBankExtraction' = 'true', false)
    and coalesce(p_report->'checks'->>'cheque_document' = 'readable', false)
    and (not has_gst or coalesce(p_report->'checks'->>'gst' = 'active', false))
    and coalesce(vendor.reject_reason,'') ~ '(The bank proof has a missing or invalid account number or IFSC|The (account number|IFSC) on the bank proof is missing, unreadable or invalid)\.';
  if has_gst and (review_document_evidence or rechecked_bank_extraction) and (p_gstin is null or substring(p_gstin,3,10) is distinct from upper(btrim(vendor.pan))
      or (coalesce(btrim(vendor.gstin),'') <> '' and upper(btrim(vendor.gstin)) <> p_gstin)) then
    return jsonb_build_object('mode','changed');
  end if;

  -- A rejected application can only transition to staff review, even if a late
  -- automatic result reports success. The snapshot includes the old status.
  if vendor.status = 'rejected' then
    if p_decision <> 'manual' then return jsonb_build_object('mode','changed'); end if;
    select * into prior from public.vendor_review_attempts where owner_id=p_owner order by submitted_at desc,id desc limit 1;
    name_recovery := vendor.rejection_source='ai' and vendor.reviewed_by is null and not authority_required
      and has_gst and p_report->>'requestNameReview'='true'
      and prior.verification_report->>'outcome'='rejected'
      and prior.verification_report->>'application_fingerprint'=application_fingerprint
      and prior.verification_report->>'reason'=vendor.reject_reason
      and vendor.reject_reason in (legacy_pair, legacy_pair || ' The bank account holder name differs from the PAN holder and business names.')
      and prior.verification_report->>'schemaVersion' is null;
    if name_recovery and (coalesce(nullif(p_gstin,''),nullif(vendor.gstin,'')) is null
        or substring(upper(coalesce(p_gstin,vendor.gstin)),3,10) is distinct from upper(vendor.pan)) then
      return jsonb_build_object('mode','unchanged');
    end if;
    if name_recovery then
      p_report := p_report || jsonb_build_object('reasonCodes',array['LEGACY_NAME_REVIEW'],'previousAttempt',prior.id);
    end if;
    if vendor.rejection_source='admin' and prior.verification_report->>'review_fingerprint'=application_fingerprint then
      return jsonb_build_object('mode','unchanged');
    end if;
    if name_recovery is not true and rechecked_rejection is not true and rechecked_bank_extraction is not true and exists (select from public.vendor_review_attempts a where a.owner_id = p_owner
      and a.verification_report->>'outcome' = 'rejected'
      and a.verification_report->>'application_fingerprint' = application_fingerprint) then
      return jsonb_build_object('mode','unchanged');
    end if;
    if vendor.rejection_source='ai' and p_report->>'requestNameReview'='true' and
        prior.verification_report->>'application_fingerprint' is null then
      return jsonb_build_object('mode','unchanged');
    end if;
    outcome := 'manual';
    old_reason := vendor.reject_reason;
  elsif p_decision = 'retry' then
    insert into public.vendor_verification_retries(owner_id,snapshot) values (p_owner,snapshot)
    on conflict (owner_id) do update set snapshot = excluded.snapshot, attempts = 0, retry_at = excluded.retry_at
    where vendor_verification_retries.snapshot is distinct from excluded.snapshot;
    if exists (select from public.vendor_verification_retries where owner_id=p_owner and attempts>=4) then
      return jsonb_build_object('mode','exhausted');
    end if;
    return jsonb_build_object('mode','retry');
  elsif p_decision = 'reject' then
    if coalesce(cardinality(p_reasons),0) = 0 then raise exception 'Missing rejection reasons'; end if;
    reason := array_to_string(p_reasons,' ');
    outcome := 'rejected';
  elsif p_decision = 'manual' and (authority_required or not has_gst or review_document_evidence) then
    if has_gst and (p_gstin is null or substring(p_gstin,3,10) is distinct from upper(btrim(vendor.pan))
      or (coalesce(btrim(vendor.gstin),'') <> '' and upper(btrim(vendor.gstin)) <> p_gstin)) then
      return jsonb_build_object('mode','changed');
    end if;
    outcome := 'manual';
  elsif p_decision = 'approve' then
    if authority_required or not has_gst or review_document_evidence then return jsonb_build_object('mode','changed'); end if;
    if has_gst and (p_gstin is null or substring(p_gstin,3,10) is distinct from upper(btrim(vendor.pan))
      or (coalesce(btrim(vendor.gstin),'') <> '' and upper(btrim(vendor.gstin)) <> p_gstin)) then
      return jsonb_build_object('mode','changed');
    end if;
    outcome := 'approved';
  else
    return jsonb_build_object('mode','unavailable');
  end if;

  if (vendor.status = 'draft' or name_recovery is true) and outcome in ('approved','manual') and exists (
    select from public.profiles other where other.id <> p_owner and other.role in ('owner','vendor')
      and other.status in ('approved','pending') and (
        (has_gst and upper(btrim(other.gstin)) = coalesce(p_gstin,upper(btrim(vendor.gstin))))
        or (not has_gst and upper(btrim(other.pan)) = upper(btrim(vendor.pan)))
      )
  ) then
    if name_recovery is true then return jsonb_build_object('mode','unchanged'); end if;
    reason := case when has_gst then 'This GSTIN is already associated with another registration.'
      else 'This PAN is already associated with another registration.' end;
    p_report := p_report || jsonb_build_object('reasonCodes',array['DUPLICATE_REGISTRATION']);
    p_reasons := array[reason];
    outcome := 'rejected';
  end if;

  if outcome in ('approved','manual') and exists (
    select from public.kyc_documents d left join storage.objects o on o.bucket_id = 'owner-docs' and o.name = d.path
    where d.owner_id = p_owner and (case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,10}$'
      then (o.metadata->>'size')::bigint not between 1 and 1048576 else true end)
  ) then return jsonb_build_object('mode','invalid_file_size'); end if;

  if prior.id is not null then p_report := p_report || jsonb_build_object('previousAttempt', prior.id); end if;
  if outcome='manual' then
    -- Include the inferred GSTIN persisted below in the staff review fingerprint.
    snapshot := (snapshot - 'status') || jsonb_build_object('gstin',case when has_gst then coalesce(p_gstin,vendor.gstin) else vendor.gstin end);
    p_report := p_report || jsonb_build_object('review_fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'));
  end if;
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
-- The staff UI must reference the exact pending attempt it inspected.
create or replace function public.finish_vendor_review(p_owner uuid,p_attempt uuid,p_approve boolean,p_note text)
returns void language plpgsql security definer set search_path=public as $$
declare
  vendor public.profiles%rowtype;
  latest public.vendor_review_attempts%rowtype;
  snapshot jsonb;
begin
  if auth.uid() is null or public.is_staff(array['admin','kyc']) is not true then raise exception 'Staff access required'; end if;
  if p_approve is null or coalesce(length(btrim(p_note)),0) not between 1 and 500 then raise exception 'Enter a review reason'; end if;
  perform pg_advisory_xact_lock(171072, 1);
  select * into vendor from public.profiles where id=p_owner for update;
  if not found or vendor.status <> 'pending' or vendor.role not in ('owner','vendor') then raise exception 'Review is no longer pending'; end if;
  select * into latest from public.vendor_review_attempts where owner_id=p_owner order by submitted_at desc,id desc limit 1;
  if latest.id is null or latest.id is distinct from p_attempt then raise exception 'Refresh the review before deciding'; end if;
  select jsonb_build_object('pan',vendor.pan,'gstin',vendor.gstin,'business_name',vendor.business_name,
    'business_type',vendor.business_type,'representative_name',vendor.representative_name,'representative_role',vendor.representative_role,
    'mobile',coalesce(vendor.contact_mobile,vendor.mobile),'verified_mobile',vendor.mobile,'alias_id',vendor.alias_id,
    'documents',coalesce(jsonb_object_agg(d.id,jsonb_build_object('kind',d.kind,'path',d.path)),'{}'::jsonb))
    into snapshot from public.kyc_documents d where d.owner_id=p_owner;
  if latest.verification_report ? 'review_fingerprint' and
     latest.verification_report->>'review_fingerprint' is distinct from encode(sha256(convert_to(snapshot::text,'UTF8')),'hex') then
    raise exception 'Application changed. Refresh the review before deciding';
  end if;
  if p_approve and latest.verification_report ? 'review_fingerprint' then
    if exists (select from public.kyc_documents where owner_id=p_owner and kind='gst')
       and (coalesce(vendor.gstin,'')='' or substring(upper(vendor.gstin),3,10) is distinct from upper(vendor.pan)) then
      raise exception 'Confirm the GSTIN and PAN before approving. Request corrected details if missing.';
    end if;
    if exists (select from public.kyc_documents d left join storage.objects o on o.bucket_id='owner-docs' and o.name=d.path
      where d.owner_id=p_owner and (case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,10}$'
        then (o.metadata->>'size')::bigint not between 1 and 1048576 else true end)) then raise exception 'Check all original documents'; end if;
    if exists (select from public.profiles other where other.id<>p_owner and other.status in ('approved','pending')
        and other.role in ('owner','vendor') and (case when coalesce(vendor.gstin,'')<>'' then upper(other.gstin)=upper(vendor.gstin)
        else upper(other.pan)=upper(vendor.pan) end)) then raise exception 'Resolve duplicate registration before approval'; end if;
  end if;
  update public.vendor_review_attempts set verification_report=coalesce(verification_report,'{}'::jsonb) ||
    jsonb_build_object('staffDecision',case when p_approve then 'approved' else 'rejected' end,
      'staffReason',btrim(p_note),'reviewedBy',auth.uid(),'reviewedAt',clock_timestamp()) where id=p_attempt;
  update public.profiles set status=case when p_approve then 'approved' else 'rejected' end,
    role=case when p_approve then 'vendor' else role end, reviewed_by=auth.uid(),reviewed_at=clock_timestamp(),
    reject_reason=case when not p_approve then btrim(p_note) end,
    rejection_source=case when not p_approve then 'admin' end where id=p_owner;
end $$;
revoke all on function public.finish_vendor_review(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.finish_vendor_review(uuid,uuid,boolean,text) to authenticated;
-- Keep decision metadata authoritative and prevent a direct client update
-- from skipping the reviewed-attempt check on new self-service submissions.
create or replace function public.guard_vendor_review_metadata() returns trigger
language plpgsql set search_path=public as $$
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if public.is_staff(array['admin','kyc']) then
    if old.status='pending' and new.status in ('approved','rejected') and old.created_by is null
        and old.business_type is not null and exists (select from public.vendor_review_attempts
          where owner_id=old.id and verification_report ? 'review_fingerprint') then
      raise exception 'Open verification checks and finish the current review';
    end if;
  else
    new.rejection_source := old.rejection_source;
    new.reviewed_at := old.reviewed_at;
    new.reviewed_by := old.reviewed_by;
    new.registration_attempts := old.registration_attempts;
    new.created_by := old.created_by;
  end if;
  return new;
end $$;
drop trigger if exists vendor_review_metadata on public.profiles;
create trigger vendor_review_metadata before update on public.profiles
  for each row execute function public.guard_vendor_review_metadata();
notify pgrst, 'reload schema';
