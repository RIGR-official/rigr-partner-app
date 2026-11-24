\set ON_ERROR_STOP off
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;
grant execute on all functions in schema auth, storage to anon, authenticated, service_role;

insert into auth.users(id,email) values
 ('a0000000-0000-0000-0000-00000000000a','a@x'),('b0000000-0000-0000-0000-00000000000b','b@x'),
 ('c0000000-0000-0000-0000-00000000000c','admin@x'),('d0000000-0000-0000-0000-00000000000d','kyc@x'),('e0000000-0000-0000-0000-00000000000e','mod@x');
insert into alias_pool(id,alias,status) values (gen_random_uuid(),'AlphaOne','taken'),(gen_random_uuid(),'BetaTwo','taken'),(gen_random_uuid(),'FreeThree','free'),(gen_random_uuid(),'FreeFour','free'),(gen_random_uuid(),'FreeFive','free'),(gen_random_uuid(),'FreeSix','free');
insert into profiles(id,mobile,business_name,pan,gstin,role,status,alias_id) values
 ('a0000000-0000-0000-0000-00000000000a','919000000001','A Traders','AAAPA1111A','07AAAPA1111A1Z5','owner','approved',(select id from alias_pool where alias='AlphaOne')),
 ('b0000000-0000-0000-0000-00000000000b','919000000002','B Infra','BBBPB2222B','07BBBPB2222B1Z5','owner','approved',(select id from alias_pool where alias='BetaTwo')),
 ('c0000000-0000-0000-0000-00000000000c',null,'Admin',null,null,'admin','approved',null),
 ('d0000000-0000-0000-0000-00000000000d',null,'KYC',null,null,'kyc','approved',null),
 ('e0000000-0000-0000-0000-00000000000e',null,'Mod',null,null,'moderator','approved',null);
insert into kyc_documents(owner_id,kind,path) values ('a0000000-0000-0000-0000-00000000000a','pan','a0000000-0000-0000-0000-00000000000a/pan'),('b0000000-0000-0000-0000-00000000000b','pan','b0000000-0000-0000-0000-00000000000b/pan');
insert into equipment(id,owner_id,type,make_model,monthly_rate,status) values
 ('a1000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-00000000000a','Excavator','A-JCB',100000,'live'),
 ('b1000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-00000000000b','Crane','B-Crane',200000,'live');
insert into orders(owner_id,equipment_id,order_no,amount) values ('a0000000-0000-0000-0000-00000000000a','a1000000-0000-0000-0000-000000000001','A-1',5),('b0000000-0000-0000-0000-00000000000b','b1000000-0000-0000-0000-000000000001','B-1',9);
insert into technician_requests(owner_id,equipment_id,problem_type) values ('b0000000-0000-0000-0000-00000000000b','b1000000-0000-0000-0000-000000000001','Engine');
insert into notifications(user_id,kind,text) values ('a0000000-0000-0000-0000-00000000000a','x','for A'),('b0000000-0000-0000-0000-00000000000b','x','for B');
insert into push_subscriptions(user_id,endpoint,keys) values ('b0000000-0000-0000-0000-00000000000b','https://push/b','{}');
insert into storage.objects(bucket_id,name) values ('owner-docs','a0000000-0000-0000-0000-00000000000a/pan'),('owner-docs','b0000000-0000-0000-0000-00000000000b/pan');
insert into threads(id,room_id,author_id,title,body) select 'f0000000-0000-0000-0000-000000000001',id,'b0000000-0000-0000-0000-00000000000b','t','b' from rooms limit 1;
insert into messages(id,thread_id,author_id,body,status) values ('f1000000-0000-0000-0000-000000000001','f0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-00000000000b','held msg','held'),('f1000000-0000-0000-0000-000000000002','f0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-00000000000b','ok msg','ok');

create or replace function as_user(uid text, aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
  perform set_config('request.jwt.claim.role', case when uid='' then 'anon' else 'authenticated' end, false);
  perform set_config('request.jwt.claims', json_build_object('sub',uid,'aal',aal,'role','authenticated')::text, false);
end $$;
grant execute on function as_user to anon, authenticated;

\echo '=== ANON (not logged in): every table must return 0 rows'
set role anon; select as_user('');
select 'profiles' t, count(*) from profiles union all select 'equipment',count(*) from equipment union all select 'orders',count(*) from orders union all select 'kyc',count(*) from kyc_documents union all select 'threads',count(*) from threads union all select 'messages',count(*) from messages union all select 'authors',count(*) from authors union all select 'rooms',count(*) from rooms union all select 'enquiry',count(*) from enquiry_weekly union all select 'notifications',count(*) from notifications union all select 'alias_pool',count(*) from alias_pool union all select 'parking_locations',count(*) from parking_locations union all select 'storage', count(*) from storage.objects;
reset role;

\echo '=== OWNER A: sees only own rows'
set role authenticated; select as_user('a0000000-0000-0000-0000-00000000000a');
select 'profiles' t, count(*) from profiles union all select 'equipment',count(*) from equipment union all select 'orders',count(*) from orders union all select 'kyc',count(*) from kyc_documents union all select 'tech_requests',count(*) from technician_requests union all select 'notifications',count(*) from notifications union all select 'push_subs',count(*) from push_subscriptions union all select 'storage objs', count(*) from storage.objects;
\echo '--- A sees community: ok msgs only (held message from B hidden), and authors only alias'
select body, status from messages order by body;
select * from authors order by alias;
\echo '--- A tries to read B profile directly (expect 0)'
select count(*) from profiles where id='b0000000-0000-0000-0000-00000000000b';
\echo '--- A tries to UPDATE B equipment (expect UPDATE 0)'
update equipment set monthly_rate=1 where owner_id='b0000000-0000-0000-0000-00000000000b';
\echo '--- A tries to insert equipment for B (expect error)'
insert into equipment(owner_id,type,make_model,status) values ('b0000000-0000-0000-0000-00000000000b','Crane','sneak','draft');
\echo '--- A tries to approve themself / change role (expect role stays owner)'
update profiles set role='admin' where id='a0000000-0000-0000-0000-00000000000a';
select role, status from profiles where id='a0000000-0000-0000-0000-00000000000a';
\echo '--- A tries to set own machine live without ready (expect error), and to set status approved on pending (n/a)'
update equipment set status='live' where id='a1000000-0000-0000-0000-000000000001';
select status from equipment where id='a1000000-0000-0000-0000-000000000001';
\echo '--- A edits live machine rate: must drop to pending'
insert into equipment_photos(equipment_id,path) select 'a1000000-0000-0000-0000-000000000001','p'||g from generate_series(1,3) g;
insert into equipment_proofs(equipment_id,kind,path) values ('a1000000-0000-0000-0000-000000000001','rc','rc');
update equipment set monthly_rate=90000 where id='a1000000-0000-0000-0000-000000000001';
select status, monthly_rate from equipment where id='a1000000-0000-0000-0000-000000000001';
\echo '--- A requests technician for B machine (expect error)'
insert into technician_requests(owner_id,equipment_id,problem_type) values ('a0000000-0000-0000-0000-00000000000a','b1000000-0000-0000-0000-000000000001','Engine');
\echo '--- A inserts a message directly (expect error: only server function posts)'
insert into messages(thread_id,author_id,body) values ('f0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-00000000000a','direct');
\echo '--- A tries to read audit_log, moderation_events, otp_codes, usage_counter, post_log (expect 0 / error)'
select count(*) from audit_log; select count(*) from moderation_events; select count(*) from otp_codes; select count(*) from usage_counter; select count(*) from post_log;
\echo '--- A tries to mark B notification read (expect UPDATE 0)'
update notifications set read=true where user_id='b0000000-0000-0000-0000-00000000000b';
\echo '--- A tries to claim someone elses alias via choose_alias (expect error)'
select choose_alias((select id from alias_pool where alias='BetaTwo'));
reset role;

\echo '=== KYC reviewer WITHOUT 2-step (aal1): must see nothing extra'
set role authenticated; select as_user('d0000000-0000-0000-0000-00000000000d','aal1');
select count(*) as profiles_visible from profiles; select count(*) as kyc_docs_visible from kyc_documents;
reset role;
\echo '=== KYC reviewer WITH 2-step (aal2): sees profiles and kyc docs, but NOT equipment/orders'
set role authenticated; select as_user('d0000000-0000-0000-0000-00000000000d','aal2');
select count(*) as profiles_visible from profiles; select count(*) as kyc_docs_visible from kyc_documents; select count(*) as equipment_visible from equipment; select count(*) as orders_visible from orders;
reset role;
\echo '=== MODERATOR aal2: sees held messages, not KYC docs / equipment'
set role authenticated; select as_user('e0000000-0000-0000-0000-00000000000e','aal2');
select count(*) as held_visible from messages where status='held'; select count(*) as kyc from kyc_documents; select count(*) as equip from equipment;
reset role;
\echo '=== ADMIN aal1 (password only, no code): nothing'
set role authenticated; select as_user('c0000000-0000-0000-0000-00000000000c','aal1');
select count(*) as equipment_visible from equipment; select count(*) as orders from orders;
reset role;
\echo '=== ADMIN aal2'
set role authenticated; select as_user('c0000000-0000-0000-0000-00000000000c','aal2');
select count(*) as equipment_visible from equipment; select count(*) as orders from orders;
reset role;
