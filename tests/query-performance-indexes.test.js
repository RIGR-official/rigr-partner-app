import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('performance indexes are additive and idempotent and support equipment history lookup',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create table profiles(id int,status text,role text);
   create table equipment(id int primary key,owner_id int,status text,created_at timestamptz);
   create table equipment_photos(id int,equipment_id int,created_at timestamptz);
   create table equipment_proofs(id int,equipment_id int,created_at timestamptz);
   create table kyc_documents(id int,owner_id int,kind text);
   create table notifications(id int,user_id int,created_at timestamptz);
   create table parking_requests(id int,status text);create table technician_requests(id int,status text);create table operator_requests(id int,status text);
   create table reports(id int,reporter_id int,author_id int);
   insert into equipment select id,id%100,'live',now()-id*interval '1 hour' from generate_series(1,10000) id;
   analyze equipment;`);
  const file=(await readdir(new URL('../supabase/migrations/',import.meta.url))).find(name=>name.endsWith('_query_performance_indexes.sql'));
  const sql=await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8');
  assert.doesNotMatch(sql,/drop |alter policy|disable row|grant /i);
  const before=await db.query('explain select id from equipment where owner_id=42 order by created_at desc,id desc limit 10');
  await db.exec(sql);await db.exec(sql);await db.exec('analyze equipment');
  const after=await db.query('explain select id from equipment where owner_id=42 order by created_at desc,id desc limit 10');
  assert.match(JSON.stringify(before.rows),/Seq Scan/);assert.match(JSON.stringify(after.rows),/Index Only Scan|Index Scan/);
  const result=await db.query('select count(*)::int as count from equipment');assert.equal(result.rows[0].count,10000);
 }finally{await db.close();}
});
