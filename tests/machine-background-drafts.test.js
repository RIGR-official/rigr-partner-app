import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('background drafts: real PostgreSQL lifecycle and approval boundaries', async t => {
 const db=new PGlite();
 const machine='20000000-0000-0000-0000-000000000001',owner='10000000-0000-0000-0000-000000000001';
 try {
  await db.exec(`create schema auth; create role authenticated;
   create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
   create function auth.role() returns text language sql as $$ select 'authenticated'::text $$;
   create function is_staff(text[]) returns boolean language sql as $$ select coalesce(current_setting('test.admin',true),'')='yes' $$;
   create table equipment(id uuid primary key,owner_id uuid,status text,monthly_rate numeric,added_by_admin boolean default false,review_note text);
   create table equipment_photos(id int primary key,equipment_id uuid,locked boolean default false);
   create table equipment_proofs(id int primary key,equipment_id uuid,kind text,path text,created_at timestamptz default now());
   create function machine_files_changed() returns trigger language plpgsql as $$ begin return null; end $$;
   insert into equipment values('${machine}','${owner}','draft',100,false,null);
   select set_config('test.uid','${owner}',false);`);
  const migration=await readFile(new URL('../supabase/migrations/20261225120000_machine_background_drafts.sql',import.meta.url),'utf8');
  await db.exec(migration);
  await db.exec(`create trigger lock_approved_photos after update of status on equipment for each row execute function lock_approved_machine_photos();`);
  const status=async()=> (await db.query('select status from equipment')).rows[0].status;
  await t.test('uploads persist as drafts without entering review',async()=>{
   await db.exec(`insert into equipment_photos(id,equipment_id,is_draft) values(1,'${machine}',true),(2,'${machine}',true);
    insert into equipment_proofs(id,equipment_id,kind,is_draft) values(1,'${machine}','rc',true);`);
   assert.equal(await status(),'draft');
   assert.equal((await db.query(`select equipment_ready('${machine}') ready`)).rows[0].ready,false);
  });
  await t.test('incomplete submission rolls back every draft promotion',async()=>{
   await assert.rejects(db.query('select submit_machine_draft($1,false)',[machine]),/at least 3 photos/);
   assert.equal((await db.query('select count(*)::int n from equipment_photos where is_draft')).rows[0].n,2);
   assert.equal(await status(),'draft');
  });
  await t.test('owner cannot mark files submitted or approve own machine',async()=>{
   await assert.rejects(db.exec('update equipment_photos set is_draft=false where id=1'),/Send for review/);
   await assert.rejects(db.query('select submit_machine_draft($1,true)',[machine]),/Only RIGR/);
  });
  await t.test('another account cannot submit the draft',async()=>{
   await db.exec("select set_config('test.uid','10000000-0000-0000-0000-000000000002',false)");
   await assert.rejects(db.query('select submit_machine_draft($1,false)',[machine]),/cannot submit/);
   await db.query("select set_config('test.uid',$1,false)",[owner]);
  });
  await t.test('explicit submit promotes all saved files and is idempotent',async()=>{
   await db.exec(`insert into equipment_photos(id,equipment_id,is_draft) values(3,'${machine}',true);`);
   await db.query('select submit_machine_draft($1,false)',[machine]);
   assert.equal(await status(),'pending');
   assert.equal((await db.query('select count(*)::int n from equipment_photos where is_draft')).rows[0].n,0);
   await db.query('select submit_machine_draft($1,false)',[machine]);
   assert.equal((await db.query('select count(*)::int n from equipment_photos')).rows[0].n,3);
  });
  await t.test('staff approval locks submitted photos only',async()=>{
   await db.exec(`select set_config('test.admin','yes',false); insert into equipment_photos(id,equipment_id,is_draft) values(4,'${machine}',true); update equipment set status='live';`);
   assert.equal((await db.query('select locked from equipment_photos where id=1')).rows[0].locked,true);
   assert.equal((await db.query('select locked from equipment_photos where id=4')).rows[0].locked,false);
   await db.exec("select set_config('test.admin','',false)");
  });
  await t.test('replacement draft and draft removal keep approved originals and machine live',async()=>{
   await db.exec(`insert into equipment_proofs(id,equipment_id,kind,is_draft) values(2,'${machine}','rc_pending',true); delete from equipment_photos where id=4;`);
   assert.equal(await status(),'live');
   assert.equal((await db.query('select count(*)::int n from equipment_proofs')).rows[0].n,2);
   await assert.rejects(db.exec('delete from equipment_photos where id=1'),/Approved/);
   await assert.rejects(db.exec('delete from equipment_proofs where id=1'),/existing ownership proof/);
   await db.exec('delete from equipment_proofs where id=2');
   assert.equal(await status(),'live');
  });
  await t.test('submitting a live replacement preserves original proof',async()=>{
   await db.exec(`insert into equipment_proofs(id,equipment_id,kind,is_draft) values(3,'${machine}','rc_pending',true),(4,'${machine}','rc_pending',true);`);
   await db.query('select submit_machine_draft($1,false)',[machine]);
   assert.equal(await status(),'pending');
   assert.equal((await db.query("select id from equipment_proofs where kind='rc_pending'")).rows[0].id,4);
   assert.deepEqual((await db.query('select kind,is_draft from equipment_proofs order by id')).rows,[{kind:'rc',is_draft:false},{kind:'rc_pending',is_draft:false}]);
  });
  await t.test('staff-created machine explicitly approves after promoting draft files',async()=>{
   await db.exec("select set_config('test.admin','yes',false); update equipment set added_by_admin=true,status='draft'; update equipment_photos set is_draft=true,locked=false;");
   await db.query('select submit_machine_draft($1,true)',[machine]);
   assert.equal(await status(),'live');
   assert.equal((await db.query('select count(*)::int n from equipment_photos where locked and not is_draft')).rows[0].n,3);
  });
  await t.test('explicit staff approval of live revisions locks photos and switches only the approved replacement',async()=>{
   await db.exec(`insert into equipment_photos(id,equipment_id,is_draft) values(5,'${machine}',true);
    insert into equipment_proofs(id,equipment_id,kind,is_draft) values(5,'${machine}','rc_pending',true);`);
   await db.query('select submit_machine_draft($1,true)',[machine]);
   assert.equal((await db.query('select locked from equipment_photos where id=5')).rows[0].locked,true);
   assert.deepEqual((await db.query('select id,kind from equipment_proofs')).rows,[{id:5,kind:'rc'}]);
  });
 } finally { await db.close(); }
});
