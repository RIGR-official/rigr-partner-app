import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import api from '../api/[...route].js';

const path = '/api/whatsapp-webhook';
const url = 'https://rigr.invalid' + path;
const verifyToken = 'test-only+token';
const appSecret = 'test-only-app-secret';
const sign = body => 'sha256=' + createHmac('sha256', appSecret).update(body).digest('hex');
const verify = (token, challenge = '000123', mode = 'subscribe') => api({
  url: path + '?' + new URLSearchParams({
    'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge,
  }),
  method: 'GET', headers: {},
});
const post = (body, signature = sign(body)) => api(new Request(url, {
  method: 'POST', headers: { 'x-hub-signature-256': signature }, body,
}));

test('WhatsApp verification returns the unquoted challenge only for a valid subscription', async () => {
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = verifyToken;
  delete process.env.WHATSAPP_APP_SECRET;
  const response = await verify(verifyToken);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/plain/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), '000123');
  assert.equal((await verify(verifyToken, '')).status, 400);
  assert.equal((await verify(verifyToken, 'abc', 'unsubscribe')).status, 400);
  assert.equal((await verify('wrong')).status, 403);
  assert.equal((await verify('')).status, 403);
  delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  assert.equal((await verify('')).status, 503);
  assert.equal((await post('{}')).status, 503);
});

test('WhatsApp POST validates the original signed bytes before accepting events', async () => {
  process.env.WHATSAPP_APP_SECRET = appSecret;
  const body = '{"object":"whatsapp_business_account","entry":[]}';
  assert.equal((await post(body, '')).status, 403);
  assert.equal((await post(body + ' ', sign(body))).status, 403);
  assert.equal((await post(body, 'sha256=' + '0'.repeat(64))).status, 403);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('{}')).status, 400);
  assert.equal((await post(body)).status, 200);
});

test('Node adapter preserves signed bytes and logs only aggregate delivery information', async t => {
  process.env.WHATSAPP_APP_SECRET = appSecret;
  const logs = t.mock.method(console, 'info', () => {});
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      { changes: [{ field: 'messages', value: {
        messages: [{ text: { body: 'private text' } }],
        statuses: [{ status: 'delivered', recipient_id: 'private number' }],
      } }] },
      { changes: [{ field: 'messages', value: {
        statuses: [{ status: 'failed', errors: [{ code: 131026, title: 'private detail' }] }],
      } }] },
    ],
  }, null, 2);
  const req = Object.assign(Readable.from([Buffer.from(body)]), {
    method: 'POST', url: path, headers: { 'x-hub-signature-256': sign(body) },
  });
  Object.defineProperty(req, 'body', { get() { throw new Error('Cannot reserialize signed payload'); } });
  assert.equal((await api(req)).status, 200);
  assert.deepEqual(logs.mock.calls.map(call => call.arguments), [[
    'WhatsApp delivery reports', { sent: 0, delivered: 1, read: 0, failed: 1, errorCodes: [131026] },
  ]]);
});
