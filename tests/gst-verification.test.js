import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { verifyRegistrationGst } from '../server/_gstVerification.js';
import { kycExtractionVersion } from '../server/_kycExtraction.js';
import { gstChecksum } from '../src/lib/validate.js';
import { POST } from '../server/routes/verify-kyc.js';

const pan = 'AAAPR5055K';
const base = `07${pan}1Z`;
const gstin = base + gstChecksum(base + '0');
const good = { success: true, data: { gstin, status: 'Active', legal_name: 'Registered Business', address: '12 Test Road' } };

test('GST verification validates local input before spending a provider credit', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; throw new Error('Must not call'); });
  assert.deepEqual(await verifyRegistrationGst({}), { status: 'not_provided', panMatched: false });
  await assert.rejects(verifyRegistrationGst({ gstin: 'invalid' }), e => e.status === 400);
  await assert.rejects(verifyRegistrationGst({ gstin, pan: 'AAAPR5055L' }), /does not match/);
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

test('GST registration saves a correction based on the verified account profile', async t => {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.GSTINAPI_KEY = 'private-test-key';
  const uid = randomUUID();
  const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
  let submitted;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, hostname } = new URL(url);
    if (pathname === '/auth/v1/user') return Response.json({ id: uid });
    if (pathname === '/rest/v1/profiles') return Response.json([{ id: uid, ...proprietorProfile, gstin }]);
    if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (pathname === '/rest/v1/kyc_documents') return Response.json(documentFixtures);
    if (pathname === '/rest/v1/kyc_document_extractions') return Response.json(validExtractions);
    if (pathname === '/rest/v1/vendor_gst_prechecks') return Response.json([]);
    if (pathname === '/rest/v1/rpc/decide_vendor_registration') {
      submitted = JSON.parse(options.body);
      return Response.json({ mode: 'rejected', reason: submitted.p_reasons.join(' '), reasons: submitted.p_reasons });
    }
    if (hostname === 'www.gstinapi.in') return Response.json({ ...good, data: { ...good.data, status: 'Cancelled' } });
    throw new Error('Unexpected request');
  });
  const response = await POST(new Request('http://localhost/api/verify-kyc', {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` },
    body: JSON.stringify({ gstin: '', pan: '' }),
  }));
  assert.equal(response.status, 200);
  assert.equal(submitted.p_decision, 'reject');
  assert.equal(submitted.p_snapshot.gstin, gstin);
  assert.match((await response.json()).reason, /registration is not active/);
});

const proprietorProfile = { role: 'owner', status: 'draft', pan, business_name: 'Registered Business',
  business_type: 'proprietor', representative_role: 'principal', representative_name: 'Registered Business' };
const documentFixtures = ['pan', 'gst', 'cheque', 'address'].map(kind => ({ id: randomUUID(), kind, path: `fixture/${kind}` }));
const fields = {
  pan: { document_type: 'pan', pan, holder_name: 'Registered Business' },
  gst: { document_type: 'gst', gstin, address: '12 Test Road' },
  cheque: { document_type: 'bank', account_number: '123456789012', ifsc: 'TEST0001234', holder_name: 'Registered Business' },
  address: { document_type: 'electricity_bill', address: '12 Test Road', holder_name: 'Registered Business' },
};
const validExtractions = documentFixtures.map(doc => ({ document_id: doc.id, source_path: doc.path,
  model: kycExtractionVersion(doc.kind),
  extracted: { readable: true, uncertain_fields: [], visual_issues: [], ...fields[doc.kind] },
}));

for (const [name, savedGstin, mode, expectedStatus] of [
  ['active GST is checked before immediate approval', gstin, 'approved', 200],
  ['consistent non-GST documents go to staff without a GST call', '', 'manual', 200],
  ['concurrent application changes require revalidation', gstin, 'changed', 409],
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
      if (pathname === '/rest/v1/profiles') return Response.json([{ id: uid, ...proprietorProfile, gstin: savedGstin }]);
      if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
      if (pathname === '/rest/v1/kyc_documents') return Response.json(documentFixtures.filter(doc => savedGstin || doc.kind !== 'gst'));
      if (pathname === '/rest/v1/kyc_document_extractions') return Response.json(validExtractions);
      if (hostname === 'www.gstinapi.in') { calls.push('gst'); return Response.json(good); }
      if (pathname === '/rest/v1/vendor_gst_prechecks') return Response.json([]);
      if (pathname === '/rest/v1/rpc/decide_vendor_registration') {
        calls.push('submit');
        const body = JSON.parse(options.body);
        assert.equal(body.p_owner, uid);
        assert.equal(body.p_snapshot.gstin, savedGstin);
        assert.equal(body.p_decision, savedGstin ? 'approve' : 'manual');
        assert.equal(body.p_report.flow, savedGstin ? 'gst' : 'non_gst');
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
      assert.equal(result.pending, !savedGstin);
      assert.equal(result.approved, !!savedGstin);
    } else assert.match(result.error, /saved application changed/);
  });
}
