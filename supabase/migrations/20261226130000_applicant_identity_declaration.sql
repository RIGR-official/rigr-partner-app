-- Personal identity is separate from entity PAN and the paused signing-authority feature.
alter table public.kyc_documents drop constraint if exists kyc_documents_kind_check;
alter table public.kyc_documents add constraint kyc_documents_kind_check check (kind in ('pan','gst','cheque','address','authority','personal_id','declaration'));
alter table public.kyc_documents add constraint kyc_applicant_owner_path check (kind not in ('personal_id','declaration') or (split_part(path,'/',1)=owner_id::text and array_length(string_to_array(path,'/'),1)=2 and strpos(path,'..')=0));
create table public.vendor_identity_declarations (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(id) on delete cascade,
 version text not null check(version='applicant-role-v1'), declaration_text text not null, context jsonb not null, context_hash text not null,
 accepted_at timestamptz not null default now(), unique(owner_id,version,context_hash)
);
alter table public.vendor_identity_declarations enable row level security;
revoke all on public.vendor_identity_declarations from public,anon,authenticated;
grant select on public.vendor_identity_declarations to authenticated;
grant all on public.vendor_identity_declarations to service_role;
create policy identity_declaration_read on public.vendor_identity_declarations for select to authenticated using(owner_id=auth.uid() or public.is_staff(array['admin','kyc']));

create function public.registration_identity_context(p_owner uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype; docs jsonb;
begin
 select * into p from public.profiles where id=p_owner;
 if not found or p.business_type is null or p.business_type not in ('company','llp','partnership') or p.representative_role is distinct from 'principal' then return null; end if;
 if (select count(*) from public.kyc_documents where owner_id=p_owner and kind='personal_id')<>1 or (select count(*) from public.kyc_documents where owner_id=p_owner and kind='declaration')<>1 then return null; end if;
 select jsonb_object_agg(id::text,jsonb_build_object('kind',kind,'path',path)) into docs from public.kyc_documents where owner_id=p_owner and kind<>'authority';
 return jsonb_build_object('business_type',p.business_type,'business_name',btrim(p.business_name),'representative_name',btrim(p.representative_name),'representative_role',p.representative_role,'business_pan',upper(btrim(p.pan)),'gstin',nullif(upper(btrim(p.gstin)),''),'documents',docs);
end $$;
revoke all on function public.registration_identity_context(uuid) from public,anon,authenticated,service_role;

create function public.accept_registration_identity_declaration(p_version text,p_expected_context jsonb) returns boolean language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype; ctx jsonb;
begin
 select * into p from public.profiles where id=auth.uid() for update;
 if not found or p.role not in ('owner','vendor') or p.status not in ('draft','rejected') then raise exception 'This registration cannot accept a declaration.' using errcode='42501'; end if;
 if p_version is distinct from 'applicant-role-v1' then raise exception 'Reload the current declaration.' using errcode='22023'; end if;
 perform 1 from public.kyc_documents where owner_id=p.id for update;
 ctx:=public.registration_identity_context(p.id);
 if ctx is null or ctx is distinct from p_expected_context then raise exception 'Your details or uploads changed. Review and confirm the declaration again.' using errcode='22023'; end if;
 insert into public.vendor_identity_declarations(owner_id,version,declaration_text,context,context_hash) values(p.id,p_version,'I confirm my role and authority to register this business, and that these details and documents are correct.',ctx,encode(sha256(convert_to(ctx::text,'UTF8')),'hex')) on conflict do nothing;
 return true;
end $$;
revoke all on function public.accept_registration_identity_declaration(text,jsonb) from public,anon;
grant execute on function public.accept_registration_identity_declaration(text,jsonb) to authenticated;

create function public.registration_identity_status(p_owner uuid) returns boolean language plpgsql security definer set search_path=public as $$
declare ctx jsonb;
begin
 if auth.role() is distinct from 'service_role' and auth.uid() is distinct from p_owner and not public.is_staff(array['admin','kyc']) then raise exception 'Not allowed.' using errcode='42501'; end if;
 ctx:=public.registration_identity_context(p_owner);
 return ctx is not null and exists(select 1 from public.vendor_identity_declarations where owner_id=p_owner and version='applicant-role-v1' and context=ctx);
end $$;
revoke all on function public.registration_identity_status(uuid) from public,anon;
grant execute on function public.registration_identity_status(uuid) to authenticated,service_role;

alter function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) rename to decide_vendor_registration_before_identity;
revoke all on function public.decide_vendor_registration_before_identity(uuid,jsonb,text,jsonb,text[],text) from public,anon,authenticated,service_role;
create function public.decide_vendor_registration(p_owner uuid,p_snapshot jsonb,p_decision text,p_report jsonb,p_reasons text[] default array[]::text[],p_gstin text default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype;
begin
 select * into p from public.profiles where id=p_owner for update;
 if p.status in ('draft','rejected','pending') and p.business_type in ('company','llp','partnership') then
  perform 1 from public.kyc_documents where owner_id=p_owner for update;
  if not public.registration_identity_status(p_owner) then return jsonb_build_object('mode','incomplete','reason','Upload your personal ID and signed self-declaration, then confirm the declaration.'); end if;
  if p_decision='approve' and (p_report->>'applicantIdentityPolicy' is distinct from 'applicant-role-v1' or p_report->'checks'->>'personal_id_document' is distinct from 'readable' or p_report->'checks'->>'declaration_document' is distinct from 'readable') then return jsonb_build_object('mode','incomplete','reason','Complete the personal identity and signed declaration checks.'); end if;
 end if;
 return public.decide_vendor_registration_before_identity(p_owner,p_snapshot,p_decision,p_report,p_reasons,p_gstin);
end $$;
revoke all on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) from public,anon,authenticated;
grant execute on function public.decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text) to service_role;

-- Staff retain their review permissions and can send missing evidence back for correction.
alter function public.finish_vendor_review(uuid,uuid,boolean,text) rename to finish_vendor_review_before_identity;
revoke all on function public.finish_vendor_review_before_identity(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
create function public.finish_vendor_review(p_owner uuid,p_attempt uuid,p_approve boolean,p_note text) returns void language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype;
begin
 if auth.uid() is null or public.is_staff(array['admin','kyc']) is not true then raise exception 'Staff access required' using errcode='42501'; end if;
 select * into p from public.profiles where id=p_owner for update;
 if p_approve is true and p.business_type in ('company','llp','partnership') then
  perform 1 from public.kyc_documents where owner_id=p_owner for update;
  if not public.registration_identity_status(p_owner) then raise exception 'Request the personal ID, signed self-declaration and declaration confirmation before approval.' using errcode='22023'; end if;
 end if;
 perform public.finish_vendor_review_before_identity(p_owner,p_attempt,p_approve,p_note);
end $$;
revoke all on function public.finish_vendor_review(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.finish_vendor_review(uuid,uuid,boolean,text) to authenticated;
