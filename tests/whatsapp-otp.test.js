import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../server/routes/send-otp.js';

test('WhatsApp login sends the approved copy code format and distinguishes provider errors', async (t) => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://otp.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    OTP_PEPPER: 'test-pepper', WHATSAPP_PHONE_NUMBER_ID: '11111',
    WHATSAPP_TOKEN: 'example-token', WHATSAPP_OTP_TEMPLATE: 'rigr_otp',
    WHATSAPP_API_VERSION: 'v27.0',
  });
  delete process.env.WHATSAPP_OTP_LANGUAGE;
  delete process.env.WHATSAPP_OTP_HAS_URL_BUTTON;

  const logs = t.mock.method(console, 'error', () => {});
  let outbound;
  let rejection;
  let sends = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { pathname } = new URL(url);
    if (pathname === '/rest/v1/rpc/rigr_reserve_auth_attempt') return Response.json(0);
    if (pathname === '/rest/v1/otp_codes') return new Response(null, { status: 201 });
    assert.equal(String(url), 'https://graph.facebook.com/v27.0/11111/messages');
    assert.equal(opts.headers.authorization, 'Bearer example-token');
    outbound = JSON.parse(opts.body);
    sends++;
    if (rejection) return Response.json({ error: rejection }, { status: 400 });
    return Response.json({ messages: [{ id: 'wamid.test' }] });
  });
  const requestCode = () => POST(new Request('https://rigr.invalid/api/send-otp', {
    method: 'POST', body: JSON.stringify({ mobile: '+91 98765 43210' }),
  }));

  assert.equal((await requestCode()).status, 200);
  assert.equal(outbound.to, '919876543210');
  const { name, language, components } = outbound.template;
  assert.equal(name, 'rigr_otp');
  assert.equal(language.code, 'en');
  assert.match(components[0].parameters[0].text, /^\d{6}$/);
  assert.deepEqual(components[1], {
    type: 'button', sub_type: 'url', index: '0', parameters: components[0].parameters,
  });

  rejection = { code: 10, error_subcode: 2593181, fbtrace_id: 'trace-test', message: 'private recipient data' };
  const denied = await requestCode();
  assert.equal(denied.status, 502);
  const { error } = await denied.json();
  assert.match(error, /authorized/);
  assert.doesNotMatch(error, /template|private|trace-test/i);
  assert.equal(sends, 2);
  assert.deepEqual(logs.mock.calls[0].arguments[1], {
    status: 400, metaCode: 10, metaSubcode: 2593181, traceId: 'trace-test',
  });
  for (const [code, expected] of [[132001, /template/], [131030, /test number/],
    [190, /authenticate/], [0, /authenticate/], [131000, /try again/]]) {
    rejection = { code };
    assert.match((await (await requestCode()).json()).error, expected);
  }

  rejection = null;
  process.env.WHATSAPP_OTP_LANGUAGE = ' en_US ';
  process.env.WHATSAPP_OTP_HAS_URL_BUTTON = ' false ';
  assert.equal((await requestCode()).status, 200);
  assert.equal(outbound.template.language.code, 'en_US');
  assert.equal(outbound.template.components.length, 1);
});
