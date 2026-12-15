import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../server/routes/send-otp.js';

test('SMS login sends a six-digit Twilio code and hides provider details', async (t) => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://otp.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    OTP_PEPPER: 'test-pepper', TWILIO_ACCOUNT_SID: 'AC123',
    TWILIO_AUTH_TOKEN: 'example-token', TWILIO_FROM_NUMBER: '+15551234567',
  });

  const logs = t.mock.method(console, 'error', () => {});
  let outbound;
  let rejection;
  let sends = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { pathname } = new URL(url);
    if (pathname === '/rest/v1/rpc/rigr_reserve_auth_attempt') return Response.json(0);
    if (pathname === '/rest/v1/otp_codes') return new Response(null, { status: 201 });
    assert.equal(String(url), 'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    assert.match(opts.headers.authorization, /^Basic /);
    outbound = new URLSearchParams(opts.body);
    sends++;
    if (rejection) return Response.json({ code: rejection.code, more_info: 'private provider detail' }, { status: 400 });
    return Response.json({ sid: 'SM.test' });
  });
  const requestCode = () => POST(new Request('https://rigr.invalid/api/send-otp', {
    method: 'POST', body: JSON.stringify({ mobile: '+91 98765 43210' }),
  }));

  assert.equal((await requestCode()).status, 200);
  assert.equal(outbound.get('To'), '+919876543210');
  assert.equal(outbound.get('From'), '+15551234567');
  assert.match(outbound.get('Body'), /RIGR verification code: \d{6}/);

  rejection = { code: 21608 };
  const denied = await requestCode();
  assert.equal(denied.status, 502);
  const { error } = await denied.json();
  assert.match(error, /Could not send the SMS/);
  assert.equal(sends, 2);
  assert.deepEqual(logs.mock.calls[0].arguments[1], { status: 400, code: 21608, moreInfo: 'private provider detail' });
  rejection = null;
  assert.equal((await requestCode()).status, 200);
  assert.match(outbound.get('Body'), /expires in 10 minutes/);
});
