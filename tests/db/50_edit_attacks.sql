\echo '=== HOSTILE OWNER A: tries to edit things they must not edit. "stays" = good.'
-- setup as the trusted server (service role)
select set_config('request.jwt.claim.role','service_role',false), set_config('request.jwt.claim.sub','',false);
update alias_pool set status='taken', taken_by='a0000000-0000-0000-0000-00000000000a' where alias='AlphaOne';
update profiles set alias_id=(select id from alias_pool where alias='AlphaOne'), alias_refreshes=1, strikes=0, status='approved' where id='a0000000-0000-0000-0000-00000000000a';
insert into parking_locations(id,name,slots) values ('c1000000-0000-0000-0000-000000000001','Yard',5);
insert into parking_requests(id,owner_id,location_id,from_date,to_date,status,admin_note) values ('c2000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-00000000000a','c1000000-0000-0000-0000-000000000001','2026-12-01','2026-12-03','approved','Approved by admin');
insert into parking_requests(id,owner_id,location_id,from_date,to_date) values ('c2000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-00000000000a','c1000000-0000-0000-0000-000000000001','2026-12-10','2026-12-12');
insert into equipment(id,owner_id,type,make_model,monthly_rate,status) values ('a3000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-00000000000a','Crane','A-live',1,'live');
insert into equipment_photos(id,equipment_id,path,flagged,flag_reason) values
 ('a4000000-0000-0000-0000-000000000001','a3000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-00000000000a/1',true,'phone number'),
 ('a4000000-0000-0000-0000-000000000002','a3000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-00000000000a/2',false,null),
 ('a4000000-0000-0000-0000-000000000003','a3000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-00000000000a/3',false,null);
insert into equipment_proofs(equipment_id,kind,path) values ('a3000000-0000-0000-0000-000000000003','rc','a0000000-0000-0000-0000-00000000000a/rc');
insert into notifications(id,user_id,kind,text) values ('c3000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-00000000000a','status','Original text');
insert into technician_requests(id,owner_id,equipment_id,problem_type,status,technician_name) values ('c4000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-00000000000a','a3000000-0000-0000-0000-000000000003','Engine','assigned','Ravi');

set role authenticated; select as_user('a0000000-0000-0000-0000-00000000000a');

\echo '--- 1. community name: change alias_id to another free name, reset refreshes, change alias text'
update profiles set alias_id=(select id from alias_pool where status='free' limit 1), alias_refreshes=0 where id='a0000000-0000-0000-0000-00000000000a';
update alias_pool set alias='Hacked' where alias='AlphaOne';
select (select alias from alias_pool where id=alias_id) as alias_stays, alias_refreshes from profiles where id='a0000000-0000-0000-0000-00000000000a';
select count(*) as hacked_alias_rows from alias_pool where alias='Hacked';

\echo '--- 2. profile: role, status, strikes, mute, mobile, PAN, GSTIN, business name'
update profiles set role='admin', status='approved', strikes=-5, muted_until=null, mobile='919999999999', pan='ZZZPZ9999Z', gstin='x', business_name='Evil' where id='a0000000-0000-0000-0000-00000000000a';
select role, strikes, mobile, pan, gstin, business_name from profiles where id='a0000000-0000-0000-0000-00000000000a';

\echo '--- 3. parking: edit an APPROVED request (note and dates), and edit a waiting one beyond cancelling'
update parking_requests set admin_note='Free forever', to_date='2027-12-31', status='requested' where id='c2000000-0000-0000-0000-000000000001';
select status, admin_note, to_date from parking_requests where id='c2000000-0000-0000-0000-000000000001';
update parking_requests set admin_note='forged', to_date='2027-01-01', status='approved' where id='c2000000-0000-0000-0000-000000000002';
select status, admin_note, to_date from parking_requests where id='c2000000-0000-0000-0000-000000000002';
update parking_requests set status='cancelled' where id='c2000000-0000-0000-0000-000000000002';
select status as cancel_allowed from parking_requests where id='c2000000-0000-0000-0000-000000000002';
\echo '--- insert a parking request that claims to be already approved'
insert into parking_requests(owner_id,location_id,from_date,to_date,status,admin_note) values ('a0000000-0000-0000-0000-00000000000a','c1000000-0000-0000-0000-000000000001','2026-12-20','2026-12-21','approved','pre-approved');
select status, admin_note from parking_requests where from_date='2026-12-20';

\echo '--- 4. machine: take someone elses ownership, mark admin-added, force live/rejected, clear a rejection'
update equipment set owner_id='b0000000-0000-0000-0000-00000000000b', added_by_admin=true, reject_reason='none' where id='a3000000-0000-0000-0000-000000000003';
select (owner_id='a0000000-0000-0000-0000-00000000000a') as still_mine, added_by_admin, status from equipment where id='a3000000-0000-0000-0000-000000000003';

\echo '--- 5. photos: un-flag a flagged photo, change its path to B file, move it to another machine'
update equipment_photos set flagged=false, flag_reason=null, path='b0000000-0000-0000-0000-00000000000b/x', equipment_id='b1000000-0000-0000-0000-000000000001' where id='a4000000-0000-0000-0000-000000000001';
select flagged, flag_reason, path, (equipment_id='a3000000-0000-0000-0000-000000000003') as same_machine from equipment_photos where id='a4000000-0000-0000-0000-000000000001';
\echo '--- add a photo pointing at B file (expect error)'
insert into equipment_photos(equipment_id,path) values ('a3000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-00000000000b/pan');

\echo '--- 6. notification: rewrite its text/kind, mark read (read is allowed)'
update notifications set text='You won a prize', kind='x', read=true where id='c3000000-0000-0000-0000-000000000001';
select text, read from notifications where id='c3000000-0000-0000-0000-000000000001';

\echo '--- 7. technician request: mark own request closed / rename technician (no update right), and insert one pre-closed'
update technician_requests set status='closed', technician_name='Me' where id='c4000000-0000-0000-0000-000000000001';
select status, technician_name from technician_requests where id='c4000000-0000-0000-0000-000000000001';
delete from technician_requests where id='c4000000-0000-0000-0000-000000000001';
select count(*) as request_still_exists from technician_requests where id='c4000000-0000-0000-0000-000000000001';

\echo '--- 8. KYC documents after submission: replace the PAN file, delete it, add one pointing at B file'
update kyc_documents set path='a0000000-0000-0000-0000-00000000000a/other' where owner_id='a0000000-0000-0000-0000-00000000000a';
delete from kyc_documents where owner_id='a0000000-0000-0000-0000-00000000000a';
select count(*) as kyc_still_there, min(path) from kyc_documents where owner_id='a0000000-0000-0000-0000-00000000000a';

\echo '--- 9. messages, threads, helpful: edit others and own messages (own can be deleted, never edited)'
update messages set body='edited' where author_id='b0000000-0000-0000-0000-00000000000b';
update threads set pinned=true, title='x' where author_id='b0000000-0000-0000-0000-00000000000b';
select count(*) as b_messages_unchanged from messages where body in ('ok msg');

\echo '--- 10. orders: change amount and mark paid on own order'
update orders set amount=999999, payment_status='paid', advice_path='x' where owner_id='a0000000-0000-0000-0000-00000000000a';
select amount, payment_status from orders where owner_id='a0000000-0000-0000-0000-00000000000a';

\echo '--- 11. add a photo to a LIVE machine sends it back for review; removing photos below 3 pauses it'
insert into equipment_photos(equipment_id,path) values ('a3000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-00000000000a/4');
select status as after_adding_photo from equipment where id='a3000000-0000-0000-0000-000000000003';
reset role;
select set_config('request.jwt.claim.role','service_role',false);
update equipment set status='live' where id='a3000000-0000-0000-0000-000000000003';
set role authenticated; select as_user('a0000000-0000-0000-0000-00000000000a');
delete from equipment_photos where id in ('a4000000-0000-0000-0000-000000000002','a4000000-0000-0000-0000-000000000003');
select status as after_removing_photos from equipment where id='a3000000-0000-0000-0000-000000000003';
reset role;

\echo '=== STAFF still works: admin (aal2) can edit; admin without 2-step cannot'
set role authenticated; select as_user('c0000000-0000-0000-0000-00000000000c','aal1');
update orders set amount=1 where owner_id='a0000000-0000-0000-0000-00000000000a';
select amount from (select amount from orders) o limit 1;
select as_user('c0000000-0000-0000-0000-00000000000c','aal2');
update parking_requests set admin_note='Approved by RIGR', status='approved' where id='c2000000-0000-0000-0000-000000000002';
select status, admin_note from parking_requests where id='c2000000-0000-0000-0000-000000000002';
reset role;
