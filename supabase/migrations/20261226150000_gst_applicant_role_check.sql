-- Require positive GST Annexure B applicant-role evidence for automated entity approval.
-- Keep the existing personal ID/checkbox and staff-correction rules.
do $$
begin
 if to_regclass('public.vendor_identity_declarations') is null or not exists(select 1 from pg_constraint where conrelid=to_regclass('public.vendor_identity_declarations') and conname='vendor_identity_declarations_version_check' and pg_get_constraintdef(oid) like '%applicant-checkbox-v2%') then
  raise exception 'Applicant checkbox setup is missing.' using errcode='55000',hint='Apply 20261226130000_applicant_identity_declaration.sql and 20261226140000_applicant_checkbox_only.sql before this migration.';
 end if;
end;
$$;
create or replace function public.decide_vendor_registration(p_owner uuid,p_snapshot jsonb,p_decision text,p_report jsonb,p_reasons text[] default array[]::text[],p_gstin text default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype;
begin
 select * into p from public.profiles where id=p_owner for update;
 if p.status in ('draft','rejected','pending') and p.business_type in ('company','llp','partnership') then
  perform 1 from public.kyc_documents where owner_id=p_owner for update;
  if not public.registration_identity_status(p_owner) then return jsonb_build_object('mode','incomplete','reason','Upload the applicant ID and confirm the declaration checkbox.'); end if;
  if p_decision='approve' and (nullif(btrim(p.gstin),'') is not null or exists(select 1 from public.kyc_documents where owner_id=p_owner and kind='gst')) and (p_report->>'gstApplicantPolicy' is distinct from 'gst-annexure-person-role-v1' or p_report->'checks'->>'gst_applicant_role' is distinct from 'listed_role_match') then
    return jsonb_build_object('mode','incomplete','reason','Complete the applicant name and role check against GST Annexure B.');
  end if;
  if p_decision='approve' and (p_report->>'applicantIdentityPolicy' is distinct from 'applicant-checkbox-v2' or p_report->'checks'->>'personal_id_document' is distinct from 'readable') then return jsonb_build_object('mode','incomplete','reason','Complete the applicant identity check and declaration checkbox.'); end if;
 end if;
 return public.decide_vendor_registration_before_identity(p_owner,p_snapshot,p_decision,p_report,p_reasons,p_gstin);
end $$;
revoke all on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) from public,anon,authenticated;
grant execute on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) to service_role;
