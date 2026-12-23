-- Record document-level corrections for either registration path. A second
-- wrong upload remains editable and does not consume another submission.
create or replace function public.record_vendor_document_correction(
  p_owner uuid, p_snapshot jsonb, p_report jsonb, p_reason text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  vendor public.profiles%rowtype;
  snapshot jsonb;
  attempt uuid;
  notification uuid;
begin
  perform pg_advisory_xact_lock(171072, 1);
  select * into vendor from public.profiles where id = p_owner for update;
  if not found or vendor.role not in ('owner','vendor') then return jsonb_build_object('mode', 'unavailable'); end if;
  if vendor.status in ('pending','approved') then return jsonb_build_object('mode', vendor.status); end if;
  if vendor.status not in ('draft','rejected') then return jsonb_build_object('mode', 'unavailable'); end if;
  if coalesce(btrim(p_reason), '') = '' or length(p_reason) > 600 then raise exception 'Invalid document correction'; end if;

  select jsonb_build_object('pan', vendor.pan, 'gstin', vendor.gstin, 'business_name', vendor.business_name,
    'mobile', coalesce(vendor.contact_mobile, vendor.mobile), 'verified_mobile', vendor.mobile,
    'alias_id', vendor.alias_id, 'status', vendor.status,
    'documents', coalesce(jsonb_object_agg(d.id, jsonb_build_object('kind', d.kind, 'path', d.path)), '{}'::jsonb))
  into snapshot from public.kyc_documents d where d.owner_id = p_owner;
  if snapshot is distinct from p_snapshot then return jsonb_build_object('mode', 'changed'); end if;

  if vendor.status = 'draft' then
    insert into public.vendor_review_attempts(owner_id, fingerprints, verification_report)
    values (p_owner, public.vendor_review_fingerprints(vendor.email, coalesce(vendor.contact_mobile, vendor.mobile), vendor.pan, vendor.gstin),
      coalesce(p_report, '{}'::jsonb) || jsonb_build_object('outcome','correction','reason',p_reason)) returning id into attempt;
  end if;
  if vendor.status = 'draft' or vendor.reject_reason is distinct from p_reason then
    update public.profiles set status = 'rejected', reject_reason = p_reason, rejection_source = 'ai', reviewed_by = null,
      reviewed_at = clock_timestamp(), registration_attempts = vendor.registration_attempts + case when attempt is not null then 1 else 0 end
    where id = p_owner;
    insert into public.notifications(user_id, kind, ref_id, text)
    values (p_owner, 'registration_correction', attempt, p_reason) returning id into notification;
  end if;
  delete from public.vendor_verification_retries where owner_id = p_owner;
  return jsonb_build_object('mode', 'correction', 'reason', p_reason, 'step', 2, 'notification_id', notification);
end $$;
revoke all on function public.record_vendor_document_correction(uuid,jsonb,jsonb,text) from public, anon, authenticated;
grant execute on function public.record_vendor_document_correction(uuid,jsonb,jsonb,text) to service_role;
notify pgrst, 'reload schema';
