import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('vendor migration permits optional and shared contact email while preserving unique mobile', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  try {
    await db.exec(`create table profiles (id uuid primary key default gen_random_uuid(), mobile text unique not null, role text, email text not null);
      create unique index profiles_vendor_email_lower_uidx on profiles(lower(btrim(email))) where role in ('owner','vendor');`);
    const sql = await readFile(new URL('../supabase/migrations/20261218140000_vendor_optional_contact_email.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    for (const [mobile, email] of [['919876543210', null], ['919876543211', null], ['919876543212', 'contact@example.com'], ['919876543213', 'contact@example.com']]) {
      await db.query("insert into profiles(mobile,role,email) values ($1,'vendor',$2)", [mobile, email]);
    }
    assert.equal((await db.query('select count(*)::int as n from profiles')).rows[0].n, 4);
    await assert.rejects(db.query("insert into profiles(mobile,role,email) values ('919876543210','vendor',null)"));
    await assert.rejects(db.query("insert into profiles(mobile,role,email) values ('','vendor',null)"));
  } finally { await db.close(); }
});
