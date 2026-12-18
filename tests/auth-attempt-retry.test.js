import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveAuthAttempt } from '../server/_authAttempts.js';

test('a temporary limiter failure retries with the same request id and preserves enforcement', async (t) => {
  Object.assign(process.env, { SUPABASE_URL: 'https://rate-retry.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service', OTP_PEPPER: 'test-pepper' });
  const bodies = [];
  let mode = 'recover';
  t.mock.method(globalThis, 'fetch', async (_input, init) => {
    bodies.push(JSON.parse(init.body));
    if (mode === 'schema') return Response.json({ code: 'PGRST202', message: 'Missing function' }, { status: 404 });
    if (mode === 'limit') return Response.json(30);
    if (mode === 'outage' || bodies.length === 1) return Response.json({ message: 'Unavailable' }, { status: 503 });
    return Response.json(-1);
  });
  assert.equal(await reserveAuthAttempt('whatsapp_otp', ['919876543210']), -1);
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0], bodies[1]);
  mode = 'limit';
  assert.equal(await reserveAuthAttempt('whatsapp_otp', ['919876543210']), 30);
  mode = 'schema';
  const before = bodies.length;
  await assert.rejects(reserveAuthAttempt('whatsapp_otp', ['919876543210']), /migration/);
  assert.equal(bodies.length, before + 1);
  mode = 'outage';
  await assert.rejects(reserveAuthAttempt('whatsapp_otp', ['919876543210']), /request limiter/);
});
