import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
test('database quarantines simulation and blocks direct, staff and automatic production activation',async()=>{
 const {PGlite}=await import(process.env.RIGR_PGLITE_MODULE?pathToFileURL(process.env.RIGR_PGLITE_MODULE).href:'@electric-sql/pglite');const db=new PGlite();
 const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table profiles(id uuid primary key,role text,status text);
 create table kyc_document_extractions(owner_id uuid,model text,extracted jsonb);
 create table vendor_gst_prechecks(owner_id uuid,result jsonb);
 create table vendor_review_attempts(owner_id uuid,verification_report jsonb);
 insert into profiles values ('${owner}','vendor','draft'),('${other}','vendor','draft');`);
 await db.exec(await readFile(new URL('../supabase/migrations/20261226160000_document_verification_mock_safety.sql',import.meta.url),'utf8'));
 const provenance={verification_provenance:{simulated:true,environment:'qa-documents',provider:'document-mock-v1'}};
 const extraction=()=>db.query('insert into kyc_document_extractions values($1,$2,$3)',[owner,'document-mock-v1:test',provenance]);
 await assert.rejects(extraction(),{code:'42501'});
 await assert.rejects(db.query('select authorize_document_simulation($1,$2,$3)',[owner,'qa-documents','https://qa.example.test']),{code:'42501'});
 await db.exec("set role authenticated");await assert.rejects(db.query('select authorize_document_simulation($1,$2,$3)',[owner,'qa-documents','https://qa.example.test']),{code:'42501'});await assert.rejects(db.query('insert into document_verification_environment values(true,$1,$2)',['qa-documents','https://qa.example.test']),{code:'42501'});await db.exec('reset role');
 await db.query('insert into document_verification_environment values(true,$1,$2)',['qa-documents','https://qa.example.test']);
 await db.exec('set role service_role');await assert.rejects(db.exec('delete from document_verification_environment'),{code:'42501'});await assert.rejects(db.exec('delete from document_simulation_accounts'),{code:'42501'});await db.exec('reset role');
 await db.query('select authorize_document_simulation($1,$2,$3)',[owner,'qa-documents','https://qa.example.test']);await extraction();
 await db.query('insert into vendor_gst_prechecks values($1,$2)',[owner,provenance]);await db.query('insert into vendor_review_attempts values($1,$2)',[owner,provenance]);
 assert.equal((await db.query('select count(*)::int n from document_simulation_accounts')).rows[0].n,1);
 await db.query("update profiles set status='approved' where id=$1",[owner]);
 await assert.rejects(db.query("insert into kyc_document_extractions values($1,'document-mock-v1:stripped','{}')",[owner]),{code:'42501'});
 await db.exec('delete from document_verification_environment');
 assert.equal((await db.query('select status from profiles where id=$1',[owner])).rows[0].status,'pending');
 await assert.rejects(db.query("update profiles set status='approved' where id=$1",[owner]),{code:'42501'});
 await assert.rejects(db.query('delete from document_simulation_accounts where owner_id=$1',[owner]),{code:'42501'});
 await assert.rejects(db.query('update document_simulation_accounts set environment_id=$1 where owner_id=$2',['production',owner]),{code:'42501'});
 await assert.rejects(db.query('insert into vendor_review_attempts values($1,$2)',[owner,provenance]),{code:'42501'});
 await db.query("update profiles set status='approved' where id=$1",[other]);assert.equal((await db.query('select status from profiles where id=$1',[other])).rows[0].status,'approved');
 }finally{await db.close();}
});
