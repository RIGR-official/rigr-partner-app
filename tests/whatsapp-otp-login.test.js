import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../server/routes/verify-otp.js';

test('verified vendor phone signs in to its existing Auth account without changing email or password', async (t) => {
  Object.assign(process.env, { SUPABASE_URL: 'https://verify.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service', OTP_PEPPER: 'test-pepper' });
  const id = '10000000-0000-0000-0000-000000000001';
  let verdict = 'invalid';
  let lookupFailure = false;
  let lookups = 0;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    if (url.pathname.endsWith('/rigr_reserve_auth_attempt')) return Response.json(0);
    if (url.pathname.endsWith('/rigr_verify_whatsapp_code')) return Response.json(verdict);
    assert.equal(verdict, 'verified', 'unverified callers cannot read profiles or obtain login tokens');
    if (url.pathname === '/rest/v1/profiles') {
      lookups++;
      assert.equal(url.searchParams.get('mobile'), 'eq.919876543210');
      return lookupFailure ? Response.json({ code: 'XX000' }, { status: 500 }) : Response.json({ id, role: 'vendor', status: 'approved' });
    }
    if (url.pathname === `/auth/v1/admin/users/${id}`) return Response.json({ id, email: 'existing@example.com' });
    assert.equal(url.pathname, '/auth/v1/admin/generate_link');
    assert.equal(body.email, 'existing@example.com');
    assert.equal(body.type, 'magiclink');
    assert.equal(body.password, undefined);
    return Response.json({ id, email: body.email, hashed_token: 'single-use-token', verification_type: 'magiclink' });
  });
  const request = () => POST(new Request('https://rigr.invalid/api/verify-otp', { method: 'POST', body: JSON.stringify({ mobile: '9876543210', code: '123456' }) }));
  assert.equal((await request()).status, 400);
  assert.equal(lookups, 0);
  verdict = 'verified';
  const response = await request();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { token_hash: 'single-use-token' });
  lookupFailure = true;
  assert.equal((await request()).status, 503);
});
