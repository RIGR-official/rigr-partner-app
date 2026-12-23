import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('extraction storage is staff-only and the paid-call limit is enforced in PostgreSQL', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  const owner = '10000000-0000-0000-0000-000000000001';
  const other = '10000000-0000-0000-0000-000000000002';
  const doc = '20000000-0000-0000-0000-000000000001';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table profiles(id uuid primary key, status text);
      create table kyc_documents(id uuid primary key, owner_id uuid);
      create function is_staff(text[]) returns boolean language sql as $$ select false $$;
      insert into profiles values ('${owner}','draft'),('${other}','draft');
      insert into kyc_documents values ('${doc}','${owner}');`);
    const migration = await readFile(new URL('../supabase/migrations/20261219140000_kyc_document_extraction.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const reserve = async user => (await db.query('select reserve_kyc_extraction($1,$2) as allowed', [user, doc])).rows[0].allowed;
    assert.equal(await reserve(other), false);
    for (let i = 0; i < 12; i++) assert.equal(await reserve(owner), true);
    assert.equal(await reserve(owner), false);
    await db.exec("update kyc_extraction_attempts set attempted_at=now()-interval '2 hours'");
    assert.equal(await reserve(owner), true);
    await db.query("update profiles set status='approved' where id=$1", [owner]);
    assert.equal(await reserve(owner), false);
    await db.query("insert into kyc_document_extractions values ($1,$2,'private','hash','model','{}','{}',now())", [doc, owner]);
    await db.exec('set role authenticated');
    assert.equal((await db.query('select * from kyc_document_extractions')).rows.length, 0);
    await assert.rejects(db.query("update kyc_document_extractions set checks='{}'"), /permission denied/);
    await assert.rejects(db.query('select reserve_kyc_extraction($1,$2)', [owner, doc]), /permission denied/);
    await db.exec('reset role');
  } finally { await db.close(); }
});
