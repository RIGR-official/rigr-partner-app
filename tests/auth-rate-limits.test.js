import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import handler from '../api/[...route].js';

test('registration has an hourly limit and OTP sends use a separate 30-second cooldown', async (t) => {
  process.env.SUPABASE_URL = 'https://limits.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.OTP_PEPPER = 'test-pepper';
  process.env.BREVO_API_KEY = 'test-brevo';
  process.env.BREVO_AUTH_FROM_EMAIL = 'no-reply@example.com';
  const key = Buffer.alloc(32, 17);
  process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET = `v1,whsec_${key.toString('base64')}`;

  const scopes = [];
  let deliveries = 0;
  let smsDeliveries = 0;
  let reviewClaims = 0;
  let now = 0;
  const previousSend = new Map();
  process.env.TWILIO_ACCOUNT_SID = 'AC123';
  process.env.TWILIO_AUTH_TOKEN = 'test-token';
  process.env.TWILIO_FROM_NUMBER = '+15551234567';
  const ownerId = 'a0000000-0000-0000-0000-000000000001';
  const sessionId = 'a0000000-0000-0000-0000-000000000002';
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const { hostname, pathname } = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    if (pathname === '/auth/v1/user') return Response.json({ id: ownerId });
    if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (pathname === '/rest/v1/profiles') return Response.json([{ id: ownerId, role: 'owner', status: 'rejected' }]);
    if (pathname === '/rest/v1/rpc/begin_vendor_review') {
      assert.equal(body.p_owner, ownerId);
      reviewClaims++;
      return Response.json({ mode: 'rate_limited', retry_after: 2700 });
    }
    if (pathname === '/rest/v1/rpc/rigr_reserve_auth_attempt') {
      assert.ok(body.p_keys.every((subject) => /^[0-9a-f]{64}$/.test(subject)));
      scopes.push(body.p_scope);
      assert.ok(['email_otp', 'sms_otp'].includes(body.p_scope));
      assert.equal(body.p_limit, null);
      assert.equal(body.p_cooldown, 30);
      const last = previousSend.get(body.p_scope) ?? -30;
      const wait = Math.max(0, last + body.p_cooldown - now);
      if (wait === 0) previousSend.set(body.p_scope, now);
      return Response.json(wait);
    }
    if (pathname === '/rest/v1/otp_codes') return new Response(null, { status: 201 });
    if (hostname === 'api.twilio.com') {
      assert.equal(new URLSearchParams(init.body).get('To'), '+919876543210');
      smsDeliveries++;
      return Response.json({});
    }
    if (pathname === '/v3/smtp/email') {
      deliveries++;
      assert.deepEqual(body.to, [{ email: 'vendor@example.com' }]);
      assert.match(body.textContent, /12345678/);
      return Response.json({ messageId: 'test-delivery' }, { status: 201 });
    }
    throw new Error(`Unexpected request to ${pathname}`);
  });

  const submit = (route, payload) => handler(new Request(`https://rigr.invalid/api/${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }));
  const claims = Buffer.from(JSON.stringify({ session_id: sessionId, sub: ownerId })).toString('base64url');
  const registration = await handler(new Request('https://rigr.invalid/api/verify-kyc', {
    method: 'POST',
    headers: { authorization: `Bearer e30.${claims}.signature`, 'content-type': 'application/json' },
    body: '{}',
  }));
  assert.equal(registration.status, 429);
  assert.equal(registration.headers.get('retry-after'), '2700');

  const raw = '{ "user": { "email": "vendor@example.com" }, "email_data": { "email_action_type": "recovery", "token": "12345678" } }';
  const callHook = async (id) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`).digest('base64');
    const req = Object.assign(Readable.from([Buffer.from(raw)]), {
      method: 'POST', url: '/api/auth-email',
      headers: {
        'content-type': 'application/json', 'webhook-id': id,
        'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}`,
      },
    });
    const res = { setHeader() {}, end(body) { this.body = JSON.parse(body.toString()); } };
    await handler(req, res);
    return res;
  };

  for (const time of [0, 30, 60]) {
    now = time;
    const sms = await submit('send-otp', { mobile: '9876543210' });
    assert.equal(sms.status, 200);
    assert.equal((await callHook(`signed-event-${time}`)).statusCode, 200);
  }

  now = 89;
  const earlySms = await submit('send-otp', { mobile: '9876543210' });
  assert.equal(earlySms.status, 429);
  assert.equal(earlySms.headers.get('retry-after'), '1');
  const emailLimited = await callHook('signed-event-early');
  assert.equal(emailLimited.statusCode, 429);
  assert.match(emailLimited.body.error.message, /wait 30 seconds/);
  assert.equal(reviewClaims, 1);
  assert.deepEqual(new Set(scopes), new Set(['email_otp', 'sms_otp']));
  assert.equal(deliveries, 3);
  assert.equal(smsDeliveries, 3);
});

test('SMS verification delegates validity and attempt counting to a single database operation', async (t) => {
  let verificationCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const { pathname } = new URL(input);
    const body = JSON.parse(init.body);
    if (pathname === '/rest/v1/rpc/rigr_reserve_auth_attempt') {
      assert.equal(body.p_scope, 'sms_verify_ip');
      return Response.json(0);
    }
    assert.equal(pathname, '/rest/v1/rpc/rigr_verify_sms_code');
    assert.equal(body.p_mobile, '919876543210');
    assert.match(body.p_code_hash, /^[0-9a-f]{64}$/);
    verificationCalls++;
    return Response.json('invalid');
  });
  const result = await handler(new Request('https://rigr.invalid/api/verify-otp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mobile: '9876543210', code: '123456' }),
  }));
  assert.equal(result.status, 400);
  assert.equal(verificationCalls, 1);
});
