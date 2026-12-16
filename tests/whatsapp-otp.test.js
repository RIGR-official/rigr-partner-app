import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../server/routes/send-otp.js';

import { createHmac } from 'node:crypto';

test('WhatsApp login sends the stored challenge via Meta and hides provider details', async (t) => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://otp.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    OTP_PEPPER: 'test-pepper', WHATSAPP_PHONE_NUMBER_ID: '123',
    WHATSAPP_TOKEN: 'example-token', WHATSAPP_OTP_TEMPLATE: 'rigr_otp',
    WHATSAPP_API_VERSION: 'v27.0', WHATSAPP_OTP_LANGUAGE: 'en', WHATSAPP_OTP_HAS_URL_BUTTON: 'true',
  });

  const logs = t.mock.method(console, 'error', () => {});
  let outbound;
  let stored;
  let rejection;
  let sends = 0;
  let cooldown = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { pathname } = new URL(url);
    if (pathname === '/rest/v1/rpc/rigr_reserve_auth_attempt') {
      assert.equal(JSON.parse(opts.body).p_cooldown, 30);
      return Response.json(cooldown);
    }
    if (pathname === '/rest/v1/otp_codes') {
      stored = JSON.parse(opts.body);
      return new Response(null, { status: 201 });
    }
    assert.equal(String(url), 'https://graph.facebook.com/v27.0/123/messages');
    assert.equal(opts.headers.authorization, 'Bearer example-token');
    outbound = JSON.parse(opts.body);
    sends++;
    if (rejection) return Response.json({ error: { code: rejection.code, message: 'private provider detail' } }, { status: 400 });
    return Response.json({ messages: [{ id: 'wamid.test' }] });
  });
  const requestCode = () => POST(new Request('https://rigr.invalid/api/send-otp', {
    method: 'POST', body: JSON.stringify({ mobile: '+91 98765 43210' }),
  }));

  assert.equal((await requestCode()).status, 200);
  assert.equal(outbound.to, '919876543210');
  assert.equal(outbound.template.name, 'rigr_otp');
  assert.equal(outbound.template.language.code, 'en');
  const [body, button] = outbound.template.components;
  const code = body.parameters[0].text;
  assert.match(code, /^[A-Z0-9]{6}$/);
  assert.equal(button.sub_type, 'url');
  assert.equal(button.parameters[0].text, code);
  assert.equal(stored.code_hash, createHmac('sha256', 'test-pepper').update(outbound.to + ':' + code).digest('hex'));

  rejection = { code: 21608 };
  const denied = await requestCode();
  assert.equal(denied.status, 502);
  const { error } = await denied.json();
  assert.match(error, /Could not send the WhatsApp/);
  assert.doesNotMatch(error, /private provider detail/);
  assert.equal(sends, 2);
  assert.equal(logs.mock.calls[0].arguments[1].metaCode, rejection.code);
  assert.doesNotMatch(JSON.stringify(logs.mock.calls[0].arguments), /private provider detail/);
  rejection = null;
  assert.equal((await requestCode()).status, 200);
  assert.equal(sends, 3);
  cooldown = 25;
  const limited = await requestCode();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '25');
  assert.equal(sends, 3);
});
