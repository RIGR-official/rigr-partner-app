import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('WhatsApp challenges expire, lock after five errors, and can be consumed only once', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to service_role, authenticated;');
    const sql = await readFile(new URL('../supabase/migrations/20261218130000_restore_whatsapp_otp_login.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    const hash = 'a'.repeat(64);
    const wrong = 'b'.repeat(64);
    const mobile = '919876543210';
    const seed = async (expires = "now() + interval '5 minutes'") => db.exec(`reset role; insert into public.otp_codes(mobile, code_hash, expires_at, attempts)
      values ('${mobile}', '${hash}', ${expires}, 0) on conflict(mobile) do update set code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0; set role service_role;`);
    const verify = async (value) => (await db.query('select public.rigr_verify_whatsapp_code($1, $2) as result', [mobile, value])).rows[0].result;
    await seed();
    for (let i = 0; i < 4; i++) assert.equal(await verify(wrong), 'invalid');
    assert.equal(await verify(wrong), 'locked');
    assert.equal(await verify(hash), 'locked');
    await seed("now() - interval '1 second'");
    assert.equal(await verify(hash), 'invalid');
    await seed();
    const results = await Promise.all([verify(hash), verify(hash)]);
    assert.deepEqual(results.sort(), ['invalid', 'verified']);
    assert.equal(await verify(hash), 'invalid');
    await seed();
    await db.exec('reset role; set role authenticated;');
    await assert.rejects(db.query('select * from public.otp_codes'));
    await assert.rejects(verify(hash));
  } finally { await db.close(); }
});
