-- Apply to production too: default is NO simulation authorization.
-- Provision the singleton only on an isolated disposable QA database using SQL-owner credentials.
create table public.document_verification_environment (
 singleton boolean primary key default true check(singleton),
 environment_id text not null check(environment_id ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
 supabase_url text not null
);
create table public.document_simulation_accounts (
 owner_id uuid primary key, environment_id text not null, first_simulated_at timestamptz not null default now()
);
alter table public.document_verification_environment enable row level security;
alter table public.document_simulation_accounts enable row level security;
revoke all on public.document_verification_environment, public.document_simulation_accounts from public,anon,authenticated,service_role;
grant select on public.document_verification_environment, public.document_simulation_accounts to service_role;
create function public.authorize_document_simulation(p_owner uuid,p_environment text,p_url text) returns boolean language plpgsql security definer set search_path=public as $$
begin
 perform 1 from document_verification_environment where singleton and environment_id=p_environment and supabase_url=p_url for share;
 if not found then raise exception 'Document simulation database is not authorized' using errcode='42501'; end if;
 perform 1 from profiles where id=p_owner and role in ('owner','vendor') for update;
 if not found then raise exception 'Document simulation requires a vendor account' using errcode='42501'; end if;
 insert into document_simulation_accounts(owner_id,environment_id) values(p_owner,p_environment) on conflict(owner_id) do nothing;
 if not exists(select 1 from document_simulation_accounts where owner_id=p_owner and environment_id=p_environment) then raise exception 'Simulation environment mismatch' using errcode='42501'; end if;
 return true;
end $$;
revoke all on function public.authorize_document_simulation(uuid,text,text) from public,anon,authenticated;
grant execute on function public.authorize_document_simulation(uuid,text,text) to service_role;
create function public.keep_document_simulation_audit() returns trigger language plpgsql as $$ begin raise exception 'Simulation quarantine is permanent; use a fresh account for real verification' using errcode='42501'; end $$;
create trigger keep_document_simulation_audit before update or delete on public.document_simulation_accounts for each row execute function public.keep_document_simulation_audit();
create function public.mark_document_simulation_result() returns trigger language plpgsql security definer set search_path=public as $$
declare meta jsonb; owner uuid;
begin
 owner=new.owner_id;
 if tg_table_name='kyc_document_extractions' then
  meta=new.extracted->'verification_provenance';
  if new.model like 'document-mock-%' and coalesce((meta->>'simulated')::boolean,false) is not true then raise exception 'Simulated extraction requires provenance' using errcode='42501'; end if;
 elsif tg_table_name='vendor_gst_prechecks' then meta=new.result->'verification_provenance';
 else meta=new.verification_report->'verification_provenance'; end if;
 if meta->>'simulated'='true' then
  perform 1 from document_verification_environment where singleton and environment_id=meta->>'environment' for share;
  if not found then raise exception 'Simulated evidence is forbidden in this database' using errcode='42501'; end if;
  insert into document_simulation_accounts(owner_id,environment_id) values(owner,meta->>'environment') on conflict(owner_id) do nothing;
 end if;
 return new;
end $$;
create trigger mark_document_extraction_simulation before insert or update on public.kyc_document_extractions for each row execute function public.mark_document_simulation_result();
create trigger mark_document_gst_simulation before insert or update on public.vendor_gst_prechecks for each row execute function public.mark_document_simulation_result();
create trigger mark_document_review_simulation before insert or update on public.vendor_review_attempts for each row execute function public.mark_document_simulation_result();
create function public.guard_simulated_vendor_activation() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status='approved' and exists(select 1 from document_simulation_accounts where owner_id=new.id) then
  -- Hold isolation until approval commits; concurrent retirement must wait.
  perform 1 from document_simulation_accounts s join document_verification_environment e on e.environment_id=s.environment_id and e.singleton where s.owner_id=new.id for share of e;
  if not found then raise exception 'Simulated accounts cannot be activated outside their isolated testing database' using errcode='42501'; end if;
 end if;
 return new;
end $$;
create trigger guard_simulated_vendor_activation before insert or update on public.profiles for each row execute function public.guard_simulated_vendor_activation();
-- Removing isolation downgrades test approvals. Evidence quarantine remains permanently.
create function public.retire_document_simulation_environment() returns trigger language plpgsql security definer set search_path=public as $$
begin
 update profiles set status='pending' where status='approved' and id in(select owner_id from document_simulation_accounts where environment_id=old.environment_id);
 if tg_op='DELETE' then return old; end if; return new;
end $$;
create trigger retire_document_simulation_environment after delete or update on public.document_verification_environment for each row execute function public.retire_document_simulation_environment();
