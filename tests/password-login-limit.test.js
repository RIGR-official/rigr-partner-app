import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../server/routes/password-login.js';

test('the password route reports two and one attempts left and stops a locked request before Auth', async (t) => {
  process.env.SUPABASE_URL = 'https://password-test.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-backend-key';
  process.env.SUPABASE_AUTH_SECRET_KEY = 'sb_secret_test';
  process.env.VERCEL_ENV = 'production';
  delete process.env.OTP_PEPPER;

  let failures = 0;
  let authRequests = 0;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const { pathname } = new URL(input);
    if (pathname === '/auth/v1/token') {
      authRequests++;
      assert.equal(init.headers['Sb-Forwarded-For'], '192.0.2.1');
      return Response.json({ error_code: 'invalid_credentials' }, { status: 400 });
    }
    assert.equal(pathname, '/rest/v1/rpc/rigr_password_attempt');
    const { p_subject, p_result } = JSON.parse(init.body);
    assert.match(p_subject, /^[a-f0-9]{64}$/);
    if (p_result === 'start') return Response.json(failures >= 5 ? { retry_after: 118 } : { allowed: true });
    assert.equal(p_result, 'invalid');
    failures++;
    return Response.json({ attempts_left: 5 - failures, retry_after: failures >= 5 ? 120 : 0 });
  });

  const signIn = () => POST(new Request('https://rigr.invalid/api/password-login', {
    method: 'POST', headers: { 'x-forwarded-for': '192.0.2.1' },
    body: JSON.stringify({ email: 'Example@example.com', password: 'test-password' }),
  }));
  for (const remaining of [4, 3, 2, 1]) {
    const response = await signIn();
    assert.equal(response.status, 400);
    assert.equal((await response.json()).attempts_left, remaining);
  }
  assert.equal((await signIn()).headers.get('retry-after'), '120');
  assert.equal((await signIn()).headers.get('retry-after'), '118');
  assert.equal(authRequests, 5);
});
