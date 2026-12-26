-- Replace the signed-file prerequisite with applicant ID plus the declaration checkbox.
-- Keep prior signed uploads and versioned acceptance records for audit; do not delete them.
-- Apply the complete identity setup first; creating the table alone is insufficient.
do $$
begin
  if to_regclass('public.vendor_identity_declarations') is null
     or to_regprocedure('public.decide_vendor_registration_before_identity(uuid,jsonb,text,jsonb,text[],text)') is null
     or to_regprocedure('public.finish_vendor_review_before_identity(uuid,uuid,boolean,text)') is null then
    raise exception 'Applicant identity setup is missing or incomplete.'
      using errcode = '55000',
      hint = 'Apply the complete 20261226130000_applicant_identity_declaration.sql migration in this Supabase project, then run 20261226140000_applicant_checkbox_only.sql. Do not create only the table manually.';
  end if;
end;
$$;

alter table public.vendor_identity_declarations drop constraint if exists vendor_identity_declarations_version_check;
alter table public.vendor_identity_declarations add constraint vendor_identity_declarations_version_check check(version in ('applicant-role-v1','applicant-checkbox-v2'));
create or replace function public.registration_identity_context(p_owner uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype; docs jsonb;
begin
 select * into p from public.profiles where id=p_owner;
 if not found or p.business_type is null or p.business_type not in ('company','llp','partnership') or p.representative_role is distinct from 'principal' then return null; end if;
 if (select count(*) from public.kyc_documents where owner_id=p_owner and kind='personal_id')<>1 then return null; end if;
 select jsonb_object_agg(id::text,jsonb_build_object('kind',kind,'path',path)) into docs from public.kyc_documents where owner_id=p_owner and kind not in ('authority','declaration');
 return jsonb_build_object('business_type',p.business_type,'business_name',btrim(p.business_name),'representative_name',btrim(p.representative_name),'representative_role',p.representative_role,'business_pan',upper(btrim(p.pan)),'gstin',nullif(upper(btrim(p.gstin)),''),'documents',docs);
end $$;
revoke all on function public.registration_identity_context(uuid) from public,anon,authenticated,service_role;

create or replace function public.accept_registration_identity_declaration(p_version text,p_expected_context jsonb) returns boolean language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype; ctx jsonb;
begin
 select * into p from public.profiles where id=auth.uid() for update;
 if not found or p.role not in ('owner','vendor') or p.status not in ('draft','rejected') then raise exception 'This registration cannot accept a declaration.' using errcode='42501'; end if;
 if p_version is distinct from 'applicant-checkbox-v2' then raise exception 'Reload the current declaration.' using errcode='22023'; end if;
 perform 1 from public.kyc_documents where owner_id=p.id for update;
 ctx:=public.registration_identity_context(p.id);
 if ctx is null or ctx is distinct from p_expected_context then raise exception 'Your details or uploads changed. Review and confirm the declaration again.' using errcode='22023'; end if;
 insert into public.vendor_identity_declarations(owner_id,version,declaration_text,context,context_hash) values(p.id,p_version,'I confirm my role and authority to register this business, and that these details and documents are correct.',ctx,encode(sha256(convert_to(ctx::text,'UTF8')),'hex')) on conflict do nothing;
 return true;
end $$;
revoke all on function public.accept_registration_identity_declaration(text,jsonb) from public,anon;
grant execute on function public.accept_registration_identity_declaration(text,jsonb) to authenticated;

create or replace function public.registration_identity_status(p_owner uuid) returns boolean language plpgsql security definer set search_path=public as $$
declare ctx jsonb;
begin
 if auth.role() is distinct from 'service_role' and auth.uid() is distinct from p_owner and not public.is_staff(array['admin','kyc']) then raise exception 'Not allowed.' using errcode='42501'; end if;
 ctx:=public.registration_identity_context(p_owner);
 return ctx is not null and exists(select 1 from public.vendor_identity_declarations where owner_id=p_owner and version='applicant-checkbox-v2' and context=ctx);
end $$;
revoke all on function public.registration_identity_status(uuid) from public,anon;
grant execute on function public.registration_identity_status(uuid) to authenticated,service_role;

revoke all on function public.decide_vendor_registration_before_identity(uuid,jsonb,text,jsonb,text[],text) from public,anon,authenticated,service_role;
create or replace function public.decide_vendor_registration(p_owner uuid,p_snapshot jsonb,p_decision text,p_report jsonb,p_reasons text[] default array[]::text[],p_gstin text default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype;
begin
 select * into p from public.profiles where id=p_owner for update;
 if p.status in ('draft','rejected','pending') and p.business_type in ('company','llp','partnership') then
  perform 1 from public.kyc_documents where owner_id=p_owner for update;
  if not public.registration_identity_status(p_owner) then return jsonb_build_object('mode','incomplete','reason','Upload the applicant ID and confirm the declaration checkbox.'); end if;
  if p_decision='approve' and (p_report->>'applicantIdentityPolicy' is distinct from 'applicant-checkbox-v2' or p_report->'checks'->>'personal_id_document' is distinct from 'readable') then return jsonb_build_object('mode','incomplete','reason','Complete the applicant identity check and declaration checkbox.'); end if;
 end if;
 return public.decide_vendor_registration_before_identity(p_owner,p_snapshot,p_decision,p_report,p_reasons,p_gstin);
end $$;
revoke all on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) from public,anon,authenticated;
grant execute on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) to service_role;

-- Staff retain their review permissions and can send missing evidence back for correction.
revoke all on function public.finish_vendor_review_before_identity(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
create or replace function public.finish_vendor_review(p_owner uuid,p_attempt uuid,p_approve boolean,p_note text) returns void language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype;
begin
 if auth.uid() is null or public.is_staff(array['admin','kyc']) is not true then raise exception 'Staff access required' using errcode='42501'; end if;
 select * into p from public.profiles where id=p_owner for update;
 if p_approve is true and p.business_type in ('company','llp','partnership') then
  perform 1 from public.kyc_documents where owner_id=p_owner for update;
  if not public.registration_identity_status(p_owner) then raise exception 'Request the applicant ID and declaration confirmation before approval.' using errcode='22023'; end if;
 end if;
 perform public.finish_vendor_review_before_identity(p_owner,p_attempt,p_approve,p_note);
end $$;
revoke all on function public.finish_vendor_review(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.finish_vendor_review(uuid,uuid,boolean,text) to authenticated;
