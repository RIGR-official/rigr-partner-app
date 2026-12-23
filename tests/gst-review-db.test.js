import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('GST review checks the locked profile and rejects direct unverified submission', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  const owner = '10000000-0000-0000-0000-000000000001';
  const noGstOwner = '10000000-0000-0000-0000-000000000002';
  const pan = 'AAACR5055K';
  const gstin = '07AAACR5055K1Z0';
  try {
    await db.exec(`create schema auth;
      create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table profiles (
        id uuid primary key, role text default 'owner', status text default 'draft',
        business_name text default 'Business', mobile text, contact_mobile text,
        alias_id uuid default gen_random_uuid(), email text, pan text, gstin text,
        reject_reason text, rejection_source text, reviewed_by uuid, reviewed_at timestamptz
      );
      create table kyc_documents (owner_id uuid, kind text);
      create table vendor_review_attempts (
        id uuid default gen_random_uuid(), owner_id uuid, fingerprints text[], submitted_at timestamptz default clock_timestamp()
      );
      create function begin_vendor_review(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;`);
    const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
    const start = schema.indexOf('create or replace function public.vendor_review_fingerprints(');
    const end = schema.indexOf('revoke all on function public.vendor_review_fingerprints', start);
    await db.exec(schema.slice(start, end));
    const migration = await readFile(new URL('../supabase/migrations/20261219120000_validate_registration_gst.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    await db.query('insert into profiles(id,mobile,pan,gstin) values ($1,$2,$3,$4),($5,$6,$3,null)', [owner, '919876543210', pan, gstin, noGstOwner, '919876543211']);
    await db.exec(`insert into kyc_documents select id, kind from profiles cross join unnest(array['pan','gst','cheque','address']) kind;`);
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await db.query("select has_function_privilege($1, 'public.begin_vendor_review(uuid,text,text)', 'execute') as allowed", [role])).rows[0].allowed, false);
    }
    await db.query("select set_config('test.uid', $1, false)", [owner]);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select submit_owner_for_review()'), /validate your GST number/);
    await db.exec('reset role; set role service_role');
    const submit = async (gst, savedPan) => (await db.query('select begin_vendor_review($1,$2,$3) as result', [owner, gst, savedPan])).rows[0].result;
    assert.equal((await submit(null, null)).mode, 'gst_changed');
    await db.exec('reset role');
    await db.query("update profiles set pan='AAACR5055L' where id=$1", [owner]);
    await db.exec('set role service_role');
    assert.equal((await submit(gstin, pan)).mode, 'gst_changed');
    await db.exec('reset role');
    await db.query("update profiles set pan=$2, gstin='27AAACR5055K1Z0' where id=$1", [owner, pan]);
    await db.exec('set role service_role');
    assert.equal((await submit(gstin, pan)).mode, 'gst_changed');
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int as n from vendor_review_attempts')).rows[0].n, 0);
    await db.query('update profiles set gstin=$2 where id=$1', [owner, gstin]);
    await db.exec('set role service_role');
    assert.equal((await submit(gstin, pan)).mode, 'ai');
    await db.exec('reset role');
    assert.equal((await db.query('select status from profiles where id=$1', [owner])).rows[0].status, 'pending');
    // Existing non-GST submissions still work without a provider receipt.
    await db.exec('set role service_role');
    const noGstReview = (await db.query('select begin_vendor_review($1) as result', [noGstOwner])).rows[0].result;
    assert.ok(['ai', 'manual'].includes(noGstReview.mode));
    await db.exec('reset role');
    await db.query("update profiles set status='draft' where id=$1", [noGstOwner]);
    await db.query("select set_config('test.uid', $1, false)", [noGstOwner]);
    await db.exec('set role authenticated; select submit_owner_for_review(); reset role');
    assert.equal((await db.query('select status from profiles where id=$1', [noGstOwner])).rows[0].status, 'pending');
  } finally { await db.close(); }
});
