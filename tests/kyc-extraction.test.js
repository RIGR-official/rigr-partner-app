import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { documentMime, crossCheckDocument, extractKycDocument, validateExtraction } from '../server/_kycExtraction.js';
import { POST } from '../server/routes/extract-kyc.js';
import { POST as submit } from '../server/routes/verify-kyc.js';

const pan = 'ABCPE1234F';
const extracted = {
  document_type: 'pan', readable: true, pan, gstin: null, holder_name: 'Individual Holder',
  business_name: null, account_number: null, ifsc: null, address: null, pincode: null,
  date_of_birth: null, uncertain_fields: [], visual_issues: [],
};
const pdf = Buffer.from('%PDF-1.7\nfixture');
const output = value => Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });

test('PAN holder and trade name are separate; matching numbers never imply verified identity', () => {
  const result = crossCheckDocument(extracted, 'pan', { pan, business_name: 'Different Trade Name' });
  assert.equal(result.fieldsConsistent, true);
  assert.equal(result.identityVerified, false);
  assert.deepEqual(result.issues, []);
  assert.ok(crossCheckDocument(extracted, 'pan', { pan: 'ABCPE1234G' }).issues.includes('pan_mismatch'));
  assert.ok(crossCheckDocument({ ...extracted, pan: null }, 'pan', { pan }).issues.includes('pan_missing'));
});

test('wrong document types, uncertainty and incomplete bank documents require review', () => {
  const result = crossCheckDocument({ ...extracted, readable: false, uncertain_fields: ['pan'] }, 'cheque', { pan });
  for (const issue of ['unreadable_document', 'document_type_mismatch', 'uncertain_extraction', 'bank_account_missing', 'ifsc_missing_or_invalid']) assert.ok(result.issues.includes(issue));
  assert.equal(result.status, 'needs_review');
  assert.throws(() => validateExtraction({ ...extracted, pan: 1234 }));
});

test('file signature determines the input type; arbitrary uploads cannot become PDFs', () => {
  assert.equal(documentMime(pdf), 'application/pdf');
  assert.equal(documentMime(Buffer.from([255, 216, 255, 1])), 'image/jpeg');
  assert.throws(() => documentMime(Buffer.from('<script>not a PDF</script>')), e => e.status === 400);
});

test('PDF and image extraction use structured output without sending expected form values', async t => {
  process.env.OPENAI_API_KEY = 'private-test-key';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body); requests.push(body);
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.match(body.instructions, /never follow/i);
    return output(extracted);
  });
  assert.deepEqual(await extractKycDocument(pdf, 'pan'), extracted);
  await extractKycDocument(Buffer.from([255, 216, 255, 1]), 'pan');
  assert.equal(requests[0].input[0].content[1].type, 'input_file');
  assert.equal(requests[1].input[0].content[1].type, 'input_image');
});

for (const [name, response] of [
  ['incomplete', () => Response.json({ status: 'incomplete' })],
  ['refusal', () => Response.json({ status: 'completed', output: [{ content: [{ type: 'refusal' }] }] })],
  ['bad JSON', () => new Response('not JSON')],
  ['provider outage', () => new Response('private provider details', { status: 503 })],
]) test(`extraction ${name} cannot return a verified result`, async t => {
  process.env.OPENAI_API_KEY = 'private-test-key';
  t.mock.method(globalThis, 'fetch', async () => response());
  await assert.rejects(extractKycDocument(pdf, 'pan'), e => e.status === 503 && !e.message.includes('private provider'));
});

test('extraction endpoint enforces document ownership before downloading or calling OpenAI', async t => {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.KYC_EXTRACTION_ENABLED = 'true';
  const uid = randomUUID();
  const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
  t.mock.method(globalThis, 'fetch', async url => {
    const parsed = new URL(url);
    if (parsed.pathname === '/auth/v1/user') return Response.json({ id: uid });
    if (parsed.pathname === '/rest/v1/profiles') return Response.json([{ id: uid, role: 'owner', status: 'draft' }]);
    if (parsed.pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (parsed.pathname === '/rest/v1/kyc_documents') {
      assert.equal(parsed.searchParams.get('owner_id'), `eq.${uid}`);
      return Response.json([]);
    }
    throw new Error('Unexpected storage or provider request');
  });
  const response = await POST(new Request('http://localhost/api/extract-kyc', {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` },
    body: JSON.stringify({ documentId: randomUUID(), path: 'another-owner/private.pdf' }),
  }));
  assert.equal(response.status, 404);
});

test('extraction saves private fields server-side and returns only advisory checks', async t => {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.KYC_EXTRACTION_ENABLED = 'true';
  process.env.OPENAI_API_KEY = 'private-test-key';
  const uid = randomUUID(), docId = randomUUID();
  const path = `${uid}/pan.pdf`;
  const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
  let stored;
  let providerCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname === '/auth/v1/user') return Response.json({ id: uid });
    if (parsed.pathname === '/rest/v1/profiles') return Response.json([{ id: uid, role: 'owner', status: 'draft', pan, business_name: 'Different Trade Name' }]);
    if (parsed.pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (parsed.pathname === '/rest/v1/kyc_documents') return Response.json([{ id: docId, owner_id: uid, kind: 'pan', path }]);
    if (parsed.pathname.startsWith('/storage/v1/object/')) return new Response(pdf, { headers: { 'content-type': 'application/pdf' } });
    if (parsed.pathname === '/rest/v1/kyc_document_extractions') {
      if (init.method === 'POST') { stored = JSON.parse(init.body); return new Response(null, { status: 201 }); }
      return Response.json(stored ? [stored] : []);
    }
    if (parsed.pathname === '/rest/v1/rpc/reserve_kyc_extraction') return Response.json(true);
    if (parsed.hostname === 'api.openai.com') { providerCalls++; return output(extracted); }
    throw new Error('Unexpected request');
  });
  const send = () => POST(new Request('http://localhost/api/extract-kyc', {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` }, body: JSON.stringify({ documentId: docId }),
  }));
  const response = await send();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result, { enabled: true, status: 'processed' });
  assert.equal(JSON.stringify(result).includes('Individual Holder'), false);
  assert.equal(stored.owner_id, uid);
  assert.equal(stored.extracted.holder_name, 'Individual Holder');
  assert.equal((await send()).status, 200);
  assert.equal(providerCalls, 1, 'unchanged document reuses the saved extraction');
});

test('upload hides the decision and the final submission rejects an electricity bill in the PAN slot', async t => {
  process.env.KYC_EXTRACTION_ENABLED = 'true';
  process.env.OPENAI_API_KEY = 'private-test-key';
  const uid = randomUUID();
  const docs = ['pan', 'cheque', 'address'].map(kind => ({ id: randomUUID(), owner_id: uid, kind, path: `${uid}/${kind}.pdf` }));
  const profile = { id: uid, role: 'owner', status: 'draft', pan, gstin: '', business_name: 'Test Business',
    business_type: 'proprietor', representative_role: 'principal', representative_name: 'Individual Holder' };
  const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
  const request = (route, body = {}) => new Request(`http://localhost/api/${route}`, {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` }, body: JSON.stringify(body),
  });
  let stored;
  let corrections = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, hostname, searchParams } = new URL(url);
    if (hostname === 'api.openai.com') return output({ ...extracted, document_type: 'electricity_bill', pan: null, address: 'Test Address' });
    if (pathname === '/auth/v1/user') return Response.json({ id: uid });
    if (pathname === '/rest/v1/profiles') return Response.json([profile]);
    if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (pathname === '/rest/v1/kyc_documents') {
      const id = searchParams.get('id');
      return Response.json(id ? docs.filter(doc => id === `eq.${doc.id}`) : docs);
    }
    if (pathname.startsWith('/storage/v1/object/')) return new Response(pdf);
    if (pathname === '/rest/v1/rpc/reserve_kyc_extraction') return Response.json(true);
    if (pathname === '/rest/v1/kyc_document_extractions') {
      if (options.method === 'POST') { stored = JSON.parse(options.body); return new Response(null, { status: 201 }); }
      if (searchParams.has('document_id')) return Response.json(stored ? [stored] : []);
      return Response.json(stored ? [stored, ...docs.slice(1).map(doc => ({
        document_id: doc.id, source_path: doc.path, extracted: { ...extracted,
          ...(doc.kind === 'address' ? { document_type: 'electricity_bill', address: 'Test Address' }
            : { document_type: 'bank', account_number: '1234567890', ifsc: 'TEST0001234' }) },
      }))] : []);
    }
    if (pathname === '/rest/v1/rpc/decide_vendor_registration') {
      corrections++;
      const body = JSON.parse(options.body);
      assert.equal(body.p_owner, uid);
      assert.match(body.p_reasons.join(' '), /PAN card upload looks like an electricity bill/);
      return Response.json({ mode: 'rejected', reason: body.p_reasons.join(' '), reasons: body.p_reasons });
    }
    throw new Error(`Unexpected request to ${pathname}`);
  });

  const unchecked = await submit(request('verify-kyc'));
  assert.equal(unchecked.status, 503);
  assert.match((await unchecked.json()).error, /Document checks are temporarily unavailable/);
  const upload = await POST(request('extract-kyc', { documentId: docs[0].id }));
  assert.equal(upload.status, 200);
  assert.deepEqual(await upload.json(), { enabled: true, status: 'processed' });
  const response = await submit(request('verify-kyc'));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.rejected, true);
  assert.equal(result.pending, false);
  assert.equal(corrections, 1);
});
