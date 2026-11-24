\set ON_ERROR_STOP off
\echo '=== extra checks after fixes'
set role anon; select as_user('');
\echo '--- ANON authors (expect permission denied)'
select count(*) from authors;
select count(*) from profiles;
select offer_aliases();
reset role;

insert into equipment(id,owner_id,type,make_model,status) values ('a2000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-00000000000a','Crane','A-draft','draft');
set role authenticated; select as_user('a0000000-0000-0000-0000-00000000000a');
\echo '--- A tries draft -> live directly (expect error: not ready), then give 3 photos+RC and retry (expect stays draft or pending only)'
update equipment set status='live' where id='a2000000-0000-0000-0000-000000000002';
select status from equipment where id='a2000000-0000-0000-0000-000000000002';
update equipment set status='pending' where id='a2000000-0000-0000-0000-000000000002';
select status from equipment where id='a2000000-0000-0000-0000-000000000002';
\echo '--- A adds a photo to B machine (expect RLS error)'
insert into equipment_photos(equipment_id,path) values ('b1000000-0000-0000-0000-000000000001','x');
\echo '--- A tries to change own mobile to a victim number and PAN after approval (expect unchanged)'
update profiles set mobile='919999999999', pan='ZZZPZ9999Z', business_name='Hacked' where id='a0000000-0000-0000-0000-00000000000a';
select mobile, pan, business_name from profiles where id='a0000000-0000-0000-0000-00000000000a';
\echo '--- A tries to upload into B folder in storage (expect RLS error)'
insert into storage.objects(bucket_id,name) values ('owner-docs','b0000000-0000-0000-0000-00000000000b/evil');
\echo '--- A uploads into own folder (expect ok)'
insert into storage.objects(bucket_id,name) values ('owner-docs','a0000000-0000-0000-0000-00000000000a/ok');
\echo '--- A deletes B message (expect DELETE 0) / own thread delete not applicable'
delete from messages where author_id='b0000000-0000-0000-0000-00000000000b';
\echo '--- A reads reports / blocks of others (expect 0)'
select count(*) from reports; select count(*) from blocks;
reset role;

\echo '=== alias flow works for a brand-new owner (guard must not block the definer functions)'
insert into auth.users(id,email) values ('99000000-0000-0000-0000-000000000099','n@x');
insert into profiles(id,mobile,role,status) values ('99000000-0000-0000-0000-000000000099','919000000099','owner','draft');
set role authenticated; select as_user('99000000-0000-0000-0000-000000000099');
select count(*) as first_offer from offer_aliases();
select count(*) as after_refresh1 from more_aliases();
select count(*) as after_refresh2 from more_aliases();
select count(*) as after_refresh3_no_more from more_aliases();
select choose_alias((select id from alias_pool where held_by='99000000-0000-0000-0000-000000000099' limit 1));
select alias_id is not null as alias_set, alias_refreshes from profiles where id='99000000-0000-0000-0000-000000000099';
\echo '--- new owner tries to jump draft -> approved (expect stays draft), and draft -> pending (ok)'
update profiles set status='approved' where id='99000000-0000-0000-0000-000000000099';
select status from profiles where id='99000000-0000-0000-0000-000000000099';
update profiles set status='pending', business_name='N Co', pan='NNNPN1111N', gstin='07NNNPN1111N1Z5' where id='99000000-0000-0000-0000-000000000099';
select status, business_name from profiles where id='99000000-0000-0000-0000-000000000099';
update profiles set business_name='Changed after submit' where id='99000000-0000-0000-0000-000000000099';
select business_name from profiles where id='99000000-0000-0000-0000-000000000099';
\echo '--- pending owner cannot read community or rooms (expect 0)'
select count(*) from rooms; select count(*) from threads; select count(*) from authors;
reset role;
