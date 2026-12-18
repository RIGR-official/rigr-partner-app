import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { machineDocumentOptions } from '../shared/machineDocuments.js';

test('ownership documents accept small PDFs and images without overwrite permissions', () => {
  for (const [name, type] of [['rc.pdf', 'application/pdf'], ['insurance.jpg', 'image/jpeg'], ['invoice.png', 'image/png'], ['rc.webp', 'image/webp'], ['invoice.pdf', ''], ['RC.PDF', 'application/octet-stream']]) {
    const options = machineDocumentOptions({ name, type, size: 200 });
    assert.equal(options.upsert, false);
    assert.equal(options.minimumBytes, 1);
    assert.ok(options.contentType);
  }
  for (const file of [{ name: 'empty.pdf', size: 0 }, { name: 'big.pdf', size: 6 * 1024 * 1024 }, { name: 'unsafe.exe', type: 'application/octet-stream', size: 100 }]) {
    assert.throws(() => machineDocumentOptions(file));
  }
});

test('vendors can save PDF proof records and storage paths only for their own equipment', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  const owner = '10000000-0000-0000-0000-000000000001';
  const other = '10000000-0000-0000-0000-000000000002';
  const machine = '20000000-0000-0000-0000-000000000001';
  try {
    await db.exec(`create role authenticated; create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function public.is_staff(text[]) returns boolean language sql stable as $$ select false $$;
      create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text);
      alter table storage.objects enable row level security;
      create table equipment(id uuid primary key,owner_id uuid);
      insert into equipment values ('${machine}','${owner}');
      create table equipment_proofs(id uuid primary key default gen_random_uuid(),equipment_id uuid references equipment(id),kind text,path text);
      grant usage on schema public,auth,storage to authenticated;
      grant select on equipment to authenticated;
      grant insert on storage.objects to authenticated;`);
    const sql = await readFile(new URL('../supabase/migrations/20261218150000_machine_document_uploads.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const bucket = (await db.query('select * from storage.buckets')).rows[0];
    assert.ok(bucket.allowed_mime_types.includes('application/pdf'));
    assert.equal(bucket.public, false);
    await db.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    for (const kind of ['rc', 'insurance', 'invoice', 'rc_pending']) {
      const path = `${owner}/${machine}/${kind}.pdf`;
      await db.query("insert into storage.objects values ('machine-photos',$1)", [path]);
      await db.query('insert into equipment_proofs(equipment_id,kind,path,original_name) values ($1,$2,$3,$4)', [machine, kind, path, `${kind}.pdf`]);
    }
    assert.equal((await db.query('select * from equipment_proofs')).rows.length, 4);
    await db.exec(`set request.jwt.claim.sub='${other}';`);
    assert.equal((await db.query('select * from equipment_proofs')).rows.length, 0);
    await assert.rejects(db.query('insert into equipment_proofs(equipment_id,kind,path) values ($1,$2,$3)', [machine, 'rc', 'foreign.pdf']));
    await assert.rejects(db.query("insert into storage.objects values ('machine-photos',$1)", [`${owner}/${machine}/foreign.pdf`]));
  } finally { await db.close(); }
});
