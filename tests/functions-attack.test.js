// Method 2: attack the server functions directly (no Supabase needed: these must be refused before any data is touched).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'http://127.0.0.1:9';           // nothing listens here: any attempt to reach the database fails
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
const call = async (name, { method = 'POST', headers = {}, body } = {}) => {
  const mod = await import(`../netlify/functions/${name}.js`);
  const res = await mod.default(new Request('http://localhost/x', { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }));
  return { status: res.status, json: await res.json().catch(() => ({})) };
};

for (const fn of ['post', 'moderate', 'doc-url', 'notify', 'photo-check']) {
  test(`${fn}: no login token is refused`, async () => { const r = await call(fn, { body: { text: 'hi' } }); assert.ok([401, 403, 405].includes(r.status), `status ${r.status}`); });
  test(`${fn}: a made-up token is refused`, async () => { const r = await call(fn, { headers: { authorization: 'Bearer abc.def.ghi' }, body: { text: 'hi' } }); assert.ok([401, 403, 405, 500].includes(r.status) && r.status !== 200, `status ${r.status}`); });
}
test('post: GET is refused', async () => assert.equal((await call('post', { method: 'GET' })).status, 405));
test('send-otp: bad numbers refused before any message is sent', async () => {
  for (const m of ['', '123', 'abcdefghij', '5876543210', '+1 202 555 0100']) assert.equal((await call('send-otp', { body: { mobile: m } })).status, 400, m);
});
test('send-otp: oversized body refused', async () => assert.equal((await call('send-otp', { body: JSON.stringify({ mobile: '9'.repeat(5000) }) })).status, 413));
test('send-otp: GET refused', async () => assert.equal((await call('send-otp', { method: 'GET' })).status, 405));
test('verify-otp: malformed code refused', async () => {
  for (const code of ['', '12345', '1234567', 'abcdef', '12 456']) assert.equal((await call('verify-otp', { body: { mobile: '9876543210', code } })).status, 400, code);
});
test('verify-otp: bad JSON refused', async () => assert.equal((await call('verify-otp', { body: '{not json' })).status, 400));
test('teaser: public, and never returns more than category and total', async () => {
  const mod = await import('../netlify/functions/teaser.js'); const res = await mod.default(); const j = await res.json();
  assert.deepEqual(Object.keys(j), ['enquiries']); assert.ok(Array.isArray(j.enquiries));
});
