import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { technicianTrackingDatabase } from './fixtures/technicianTrackingDatabase.mjs';
import { technicianActive, technicianNextAction, validateTechnicianAttachments } from '../shared/technicianTracking.js';
test('unresolved work stays active and attachments are validated', () => {
  for(const s of ['requested','assigned','scheduled','on_site','awaiting_confirmation']) assert.equal(technicianActive(s),true);
  for(const s of ['closed','visited','declined','cancelled']) assert.equal(technicianActive(s),false);
  assert.equal(technicianNextAction({status:'on_site',work_outcome:'parts_required'}),'Arrange follow-up');
  assert.ok(validateTechnicianAttachments([{type:'image/svg+xml',size:100}]));
  assert.equal(validateTechnicianAttachments([{type:'application/pdf',size:500}]),'');
});
test('database enforces tracking, permissions, privacy, feedback, attachments and retries', async () => {
 const {db,id,owner,other,admin,request,machine}=await technicianTrackingDatabase();let version=0,seq=100;
 try {
 await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261230140000_technician_tracking.sql',import.meta.url),'utf8')); // Repeat installation safely.
 const identity=async(who,aal='aal2')=>{await db.exec('reset role');await db.query("select set_config('test.uid',$1,false),set_config('test.aal',$2,false)",[who||'',aal]);await db.exec('set role authenticated');};
 const action=async(who,kind,data={},expected=version,command=id(seq++))=>{await identity(who);const {rows}=await db.query('select update_technician_request($1,$2,$3,$4::jsonb,$5) as r',[request,expected,kind,JSON.stringify(data),command]);version=rows[0].r.tracking_version;return rows[0].r;};
 const denied=(who,kind,data,pattern)=>assert.rejects(action(who,kind,data),pattern);
 await denied(other,'message',{body:'Hello'},/unavailable/);await denied(owner,'assign',{name:'Rajesh'},/authorized admin/);
 for(const role of [4,5])await denied(id(role),'assign',{name:'Rajesh'},/unavailable/);
 await identity(admin,'aal1');await assert.rejects(db.query('select update_technician_request($1,0,$2,$3::jsonb,$4)',[request,'assign','{"name":"Rajesh"}',id(seq++)]),/unavailable/);
 await denied(admin,'arrive',{},/Schedule/);await denied(admin,'assign',{name:''},/technician name/);
 assert.equal((await action(admin,'assign',{name:'Rajesh Kumar',phone:'+91 98765 43210'})).status,'assigned');
 await denied(admin,'schedule',{start:'2020-01-01',end:'2020-01-02'},/future visit/);
 const window={start:new Date(Date.now()+86400000).toISOString(),end:new Date(Date.now()+90000000).toISOString()};
 await action(admin,'schedule',window);await action(admin,'arrive');
 assert.equal((await action(admin,'outcome',{outcome:'parts_required',summary:'A replacement hose is required.'})).status,'on_site');
 await action(admin,'schedule',window);await action(admin,'arrive');
 assert.equal((await action(admin,'outcome',{outcome:'resolved',summary:'Replaced the hose and tested the machine.'})).status,'awaiting_confirmation');
 await denied(admin,'confirm',{},/requesting vendor/);await denied(owner,'needs_help',{body:''},/Explain/);
 await action(owner,'needs_help',{body:'There is still a small leak.'});const stale=version;
 await action(admin,'outcome',{outcome:'resolved',summary:'Fixed the remaining leak and tested again.'});await assert.rejects(action(owner,'confirm',{},stale),/request changed/);
 await action(admin,'note',{body:'Private scheduling discussion'});await action(owner,'message',{body:'Thanks. I will test it.'});
 await identity(owner);assert.equal((await db.query("select count(*)::int as n from technician_request_updates where visibility='staff'")).rows[0].n,0);
 await assert.rejects(db.query("update technician_requests set status='closed' where id=$1",[request]),/permission denied/);
 await assert.rejects(db.query("insert into technician_request_updates(request_id,author_id,command_id,action,body) values($1,$2,$3,'message','forged')",[request,owner,id(seq++)]),/permission denied/);
 await assert.rejects(db.query("insert into technician_requests(id,owner_id,status) values($1,$2,'closed')",[id(30),owner]),/permission denied/);
 const file=request+'/'+owner+'/photo.jpg';await db.query("insert into storage.objects(bucket_id,name) values('technician-request-files',$1)",[file]);
 await action(owner,'message',{body:'Test photo',attachments:[{path:file,name:'photo.jpg',type:'image/jpeg',size:500}]});
 await identity(other);assert.equal((await db.query('select * from storage.objects where name=$1',[file])).rows.length,0);
 await identity(owner);assert.equal((await db.query('delete from storage.objects where name=$1 returning name',[file])).rows.length,0);
 const privateFile=request+'/'+admin+'/private.pdf';await identity(admin);await db.query("insert into storage.objects(bucket_id,name) values('technician-request-files',$1)",[privateFile]);
 await action(admin,'note',{body:'Private attachment',attachments:[{path:privateFile,name:'private.pdf',type:'application/pdf',size:500}]});
 await identity(owner);assert.equal((await db.query('select * from storage.objects where name=$1',[privateFile])).rows.length,0);
 await denied(owner,'message',{body:'File',attachments:[{path:privateFile,name:'private.pdf',type:'application/pdf',size:500}]},/not uploaded by you/);
 const command=id(seq++);const done=await action(owner,'confirm',{rating:5,comment:'Working now.'},version,command);assert.equal(done.status,'closed');assert.equal(done.feedback_rating,5);assert.ok(done.confirmed_at);
 const before=(await db.query('select count(*)::int as n from technician_request_updates')).rows[0].n;
 await action(owner,'confirm',{rating:5},version-1,command);assert.equal((await db.query('select count(*)::int as n from technician_request_updates')).rows[0].n,before);
 await denied(owner,'feedback',{rating:4},/already been submitted/);await denied(admin,'outcome',{outcome:'resolved',summary:'Cannot change history'},/history/);
 await identity(owner);assert.equal((await db.query("select has_open_request('technician_requests',$1) as r",[machine])).rows[0].r,false);
 await db.exec('reset role');assert.equal((await db.query('select status from technician_requests where id=$1',[id(11)])).rows[0].status,'visited');
 assert.ok((await db.query('select count(*)::int as n from audit_log')).rows[0].n>10);
 assert.ok((await db.query("select count(*)::int as n from notifications where kind='request_technician_update'")).rows[0].n>0);
 assert.ok((await db.query("select count(*)::int as n from notifications where kind='admin_technician'")).rows[0].n>0);
 assert.equal((await db.query("select count(*)::int as n from notifications where text like '%Private%'")).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int as n from notification_outbox')).rows[0].n,(await db.query('select count(*)::int as n from notifications')).rows[0].n,'Notifications enter the existing push delivery outbox');
 // Optional feedback must never block confirmation or invent a rating.
 const second=id(40);await db.query("insert into technician_requests(id,owner_id,problem_type,status) values($1,$2,'Other','awaiting_confirmation')",[second,owner]);
 await identity(owner);await assert.rejects(db.query('select update_technician_request($1,0,$2,$3::jsonb,$4)',[second,'confirm','{"rating":0}',id(seq++)]),/rating/);
 const closed=(await db.query('select update_technician_request($1,0,$2,$3::jsonb,$4) as r',[second,'confirm','{}',id(seq++)])).rows[0].r;
 assert.equal(closed.status,'closed');assert.equal(closed.feedback_rating,null);assert.equal(closed.feedback_at,null);
 assert.equal((await db.query('select update_technician_request($1,1,$2,$3::jsonb,$4) as r',[second,'feedback','{"rating":4}',id(seq++)])).rows[0].r.feedback_rating,4);
 await db.exec('reset role');const third=id(41);await db.query("insert into technician_requests(id,owner_id,problem_type,status) values($1,$2,'Other','scheduled')",[third,owner]);await identity(owner);
 assert.equal((await db.query("select cancel_benefit_request('technician',$1) as result",[third])).rows[0].result,true);
 assert.equal((await db.query('select status from technician_requests where id=$1',[third])).rows[0].status,'cancelled');
 // A failed audit must roll back the public message and notification as well.
 await db.exec('reset role');await db.exec("create function fail_tech_audit() returns trigger language plpgsql as $$begin raise exception 'test audit failure';end$$;create trigger fail_audit before insert on audit_log for each row execute function fail_tech_audit();");
 const fourth=id(42);await db.query("insert into technician_requests(id,owner_id,problem_type) values($1,$2,'Other')",[fourth,owner]);await identity(owner);
 await assert.rejects(db.query('select update_technician_request($1,0,$2,$3::jsonb,$4)',[fourth,'message','{"body":"Must roll back"}',id(seq++)]),/test audit failure/);
 assert.equal((await db.query('select count(*)::int as n from technician_request_updates where request_id=$1',[fourth])).rows[0].n,0);

 }finally{await db.close();}
});
