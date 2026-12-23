import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../server/routes/verify-kyc.js';

test('saved registration status returns only safe reasons for the authenticated owner without submitting', async t => {
  Object.assign(process.env, { SUPABASE_URL: 'https://status.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture' });
  const id = '10000000-0000-0000-0000-000000000001';
  let status = 'pending';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(options?.method || 'GET', pathname.startsWith('/rest/v1/rpc/') ? 'POST' : 'GET');
    if (pathname === '/auth/v1/user') return Response.json({ id });
    if (pathname.endsWith('/rigr_session_deadline')) return Response.json('2099-01-01T00:00:00Z');
    if (pathname.endsWith('/profiles')) return Response.json([{ id, role: 'owner', status, reject_reason: 'Replace unreadable proof.' }]);
    if (pathname.endsWith('/vendor_review_attempts')) {
      assert.equal(searchParams.get('owner_id'), 'eq.' + id);
      return Response.json([{ verification_report: {
        reasonCodes: ['BANK_ACCOUNT_UNCERTAIN'], privateEvidence: 'secret-account-number',
      } }]);
    }
    throw Error('Status must not extract, call registry, or submit');
  });
  const claims = Buffer.from(JSON.stringify({ sub: id, session_id: id })).toString('base64url');
  for (status of ['pending','approved','rejected']) {
    const result = await POST(new Request('https://status.invalid/api/verify-kyc', {
      method: 'POST', headers: { authorization: 'Bearer e30.' + claims + '.signature' },
      body: JSON.stringify({ statusOnly: true }),
    }));
    assert.equal(result.status, 200);
    const body = await result.json();
    assert.equal(body.status, status);
    assert.ok(!JSON.stringify(body).includes('secret-account-number'));
    if (status === 'pending') assert.match(body.reviewReasons[0], /account-number digit/);
    if (status === 'rejected') assert.equal(body.reason, 'Replace unreadable proof.');
  }
});
