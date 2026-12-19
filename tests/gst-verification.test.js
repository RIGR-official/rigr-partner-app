import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { verifyRegistrationGst } from '../server/_gstVerification.js';
import { gstChecksum } from '../src/lib/validate.js';
import { POST } from '../server/routes/verify-kyc.js';

const pan = 'AAACR5055K';
const base = `07${pan}1Z`;
const gstin = base + gstChecksum(base + '0');
const good = { success: true, data: { gstin, status: 'Active', legal_name: 'Registered Business' } };

test('GST verification validates local input before spending a provider credit', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; throw new Error('Must not call'); });
  assert.deepEqual(await verifyRegistrationGst({}), { status: 'not_provided', panMatched: false });
  await assert.rejects(verifyRegistrationGst({ gstin: 'invalid' }), e => e.status === 400);
  await assert.rejects(verifyRegistrationGst({ gstin, pan: 'AAACR5055L' }), /does not match/);
  assert.equal(calls, 0);
});

test('GST verification uses a backend header and only confirms the GST-linked PAN', async t => {
  process.env.GSTINAPI_KEY = 'private-test-key';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, `https://www.gstinapi.in/v1/gstin/${gstin}`);
    assert.equal(options.headers['x-api-key'], 'private-test-key');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    return Response.json(good);
  });
  const result = await verifyRegistrationGst({ gstin: gstin.toLowerCase(), pan });
  assert.equal(result.status, 'active');
  assert.equal(result.panMatched, true);
  assert.equal(Object.hasOwn(result, 'panVerified'), false);
});

for (const [name, response, status] of [
  ['cancelled registration', () => Response.json({ ...good, data: { ...good.data, status: 'Cancelled' } }), 400],
  ['different GSTIN', () => Response.json({ ...good, data: { ...good.data, gstin: 'another-number' } }), 503],
  ['missing legal name', () => Response.json({ ...good, data: { gstin, status: 'Active' } }), 503],
  ['provider failure payload', () => Response.json({ success: false }), 503],
  ['missing GSTIN', () => new Response('', { status: 404 }), 400],
  ['exhausted credits', () => new Response('sensitive account details', { status: 402 }), 503],
  ['bad provider key', () => new Response('sensitive key details', { status: 401 }), 503],
  ['malformed JSON', () => new Response('not JSON'), 503],
  ['network failure', () => { throw new Error('network'); }, 503],
]) {
  test(`${name} never becomes verified`, async t => {
    process.env.GSTINAPI_KEY = 'private-test-key';
    t.mock.method(globalThis, 'fetch', async () => response());
    await assert.rejects(verifyRegistrationGst({ gstin, pan }), e => e.status === status && !e.message.includes('sensitive'));
  });
}

test('missing API key fails closed for GST registrations', async () => {
  const old = process.env.GST_API_KEY;
  delete process.env.GSTINAPI_KEY;
  delete process.env.GST_API_KEY;
  try { await assert.rejects(verifyRegistrationGst({ gstin, pan }), e => e.status === 503); }
  finally { if (old) process.env.GST_API_KEY = old; }
});

test('registration checks saved GST details and cannot submit after provider rejection', async t => {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.GSTINAPI_KEY = 'private-test-key';
  const uid = randomUUID();
  const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
  let submitted = false;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const { pathname, hostname } = new URL(url);
    if (pathname === '/auth/v1/user') return Response.json({ id: uid });
    if (pathname === '/rest/v1/profiles') return Response.json([{ id: uid, role: 'owner', status: 'draft', pan, gstin }]);
    if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (pathname === '/rest/v1/rpc/begin_vendor_review') { submitted = true; return Response.json({ mode: 'pending' }); }
    if (hostname === 'www.gstinapi.in') return Response.json({ ...good, data: { ...good.data, status: 'Cancelled' } });
    throw new Error('Unexpected request');
  });
  const response = await POST(new Request('http://localhost/api/verify-kyc', {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` },
    body: JSON.stringify({ gstin: '', pan: '' }),
  }));
  assert.equal(response.status, 400);
  assert.equal(submitted, false);
});

for (const [name, savedGstin, mode, expectedStatus] of [
  ['active GST is checked before submission', gstin, 'manual', 200],
  ['no GST keeps the existing submission flow', '', 'manual', 200],
  ['concurrent GST changes require revalidation', gstin, 'gst_changed', 409],
]) {
  test(name, async t => {
    process.env.SUPABASE_URL = 'https://verification.invalid';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
    process.env.GSTINAPI_KEY = 'private-test-key';
    const uid = randomUUID();
    const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      const { pathname, hostname } = new URL(url);
      if (pathname === '/auth/v1/user') return Response.json({ id: uid });
      if (pathname === '/rest/v1/profiles') return Response.json([{ id: uid, role: 'owner', status: 'draft', pan, gstin: savedGstin }]);
      if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
      if (hostname === 'www.gstinapi.in') { calls.push('gst'); return Response.json(good); }
      if (pathname === '/rest/v1/rpc/begin_vendor_review') {
        calls.push('submit');
        assert.deepEqual(JSON.parse(options.body), {
          p_owner: uid, ...(savedGstin ? { p_verified_gstin: gstin, p_verified_pan: pan } : {}),
        });
        return Response.json({ mode });
      }
      throw new Error('Unexpected request');
    });
    const response = await POST(new Request('http://localhost/api/verify-kyc', {
      method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` },
    }));
    assert.equal(response.status, expectedStatus);
    assert.deepEqual(calls, savedGstin ? ['gst', 'submit'] : ['submit']);
    const result = await response.json();
    if (expectedStatus === 200) {
      assert.equal(result.pending, true);
      assert.equal(result.gstVerification.status, savedGstin ? 'active' : 'not_provided');
    } else assert.match(result.error, /GST details changed/);
  });
}
