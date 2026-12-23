import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { isSafeStoragePath } from '../shared/storagePaths.js';

const owner='10000000-0000-0000-0000-000000000001';
const cases=[
  [owner+'/cheque...pdf',true],
  [owner+'/authority..signed.pdf',true],
  [owner+'/nested/name.with.dots.pdf',true],
  [owner+'/../another.pdf',false],
  [owner+'/./cheque.pdf',false],
  [owner+'//cheque.pdf',false],
  [owner+'/cheque.pdf/',false],
  [owner+'/%2e%2e/other.pdf',false],
  [owner+'/..%2fother.pdf',false],
  [owner+'/folder%5cother.pdf',false],
  [owner+'/folder'+String.fromCharCode(92)+'other.pdf',false],
  [owner+'/bad'+String.fromCharCode(9)+'name.pdf',false],
  [owner+'/name.pdf?download=true',false],
  [owner+'/name.pdf#fragment',false],
  ['other/cheque.pdf',false],
  ['/'+owner+'/cheque.pdf',false],
];
test('storage paths allow filename dots and reject traversal and cross-owner paths',()=>{
  for(const [path,expected] of cases)assert.equal(isSafeStoragePath(path,owner),expected,path);
  for(const value of [null,undefined,123,{},''])assert.equal(isSafeStoragePath(value,owner),false);
});
test('authority storage constraint agrees with application path validation',async()=>{
  const db=new PGlite();
  try{
    await db.exec('create table kyc_documents(owner_id uuid,kind text,path text)');
    const migration=await readFile(new URL('../supabase/migrations/20261223113000_storage_document_path_segments.sql',import.meta.url),'utf8');
    await db.exec(migration);
    await db.exec(migration);
    for(const [path,expected] of cases){
      const insert=()=>db.query("insert into kyc_documents values($1,'authority',$2)",[owner,path]);
      if(expected)await insert();
      else await assert.rejects(insert(),/kyc_authority_owner_path/);
    }
  }finally{await db.close()}
});
