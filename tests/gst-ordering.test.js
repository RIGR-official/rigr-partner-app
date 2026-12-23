import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkVendorRegistration, cachedGstLookup, recheckPendingAddress } from '../server/_vendorVerification.js';
import { kycExtractionVersion } from '../server/_kycExtraction.js';
import { POST } from '../server/routes/verify-kyc.js';
import { gstChecksum } from '../src/lib/validate.js';

const pan = 'AAAPR5055K';
const gstFor = (value, state = '07') => state + value + '1Z' + gstChecksum(state + value + '1Z');
const gstin = gstFor(pan);
const profile = { id: 'ordering-owner', status: 'draft', pan, gstin, business_name: 'Example Services',
  business_type: 'proprietor', representative_role: 'principal', representative_name: 'Test Owner' };
const docs = ['pan', 'gst', 'cheque'].map(kind => ({ id: kind, kind, path: 'fixture/' + kind }));
const fields = { pan: { document_type: 'pan', pan, holder_name: 'Test Owner' },
  gst: { document_type: 'gst', gstin, holder_name: 'Test Owner', business_name: 'Example Services' },
  cheque: { document_type: 'bank', holder_name: 'Example Services SOL PROP Test Owner', account_number: '000012345678', ifsc: 'TEST0001234' } };
const rows = docs.map(doc => ({ document_id: doc.id, source_path: doc.path,
  extracted: { readable: true, uncertain_fields: [], visual_issues: [], ...fields[doc.kind] } }));

for (const [name, kind, changes, profileChanges = {}] of [
  ['missing PAN holder', 'pan', { holder_name: null }],
  ['uncertain PAN holder', 'pan', { uncertain_fields: ['holder_name'] }],
  ['wrong document type', 'pan', { document_type: 'electricity_bill' }],
  ['unreadable bank', 'cheque', { readable: false }],
  ['covered bank', 'cheque', { visual_issues: ['covered_fields'] }],
  ['altered bank', 'cheque', { visual_issues: ['visible_tampering'] }],
  ['sample GST certificate', 'gst', { visual_issues: ['sample_document'] }],
  ['missing IFSC', 'cheque', { ifsc: null }],
  ['uncertain IFSC', 'cheque', { uncertain_fields: ['ifsc'] }],
  ['malformed IFSC', 'cheque', { ifsc: 'INVALID' }],
  ['missing account number', 'cheque', { account_number: null }],
  ['uncertain account number', 'cheque', { uncertain_fields: ['account_number'] }],
  ['wrong PAN number', 'pan', { pan: 'AAAPR5056K' }],
  ['certificate GSTIN mismatch', 'gst', { gstin: gstFor(pan, '09') }],
  ['invalid GSTIN', 'gst', {}, { gstin: 'INVALID' }],
  ['missing GSTIN', 'gst', { gstin: null }, { gstin: '' }],
  ['applicant mismatch', 'pan', {}, { representative_name: 'Another Person' }],
  ['bank title mismatch', 'cheque', { holder_name: 'Another Business' }],
  ['certificate legal-name mismatch', 'gst', { holder_name: 'Another Person' }],
  ['business-name mismatch', 'gst', {}, { business_name: 'Another Business' }],
]) test('local failure skips GST lookup: ' + name, async () => {
  const evidence = rows.map(row => row.document_id === kind ? { ...row, extracted: { ...row.extracted, ...changes } } : row);
  const result = await checkVendorRegistration({ ...profile, ...profileChanges }, docs, evidence,
    { gstLookup: () => assert.fail('GST lookup must not run after a local failure') });
  assert.equal(result.decision, 'reject');
  assert.equal(result.report.checks.gst, 'not_requested');
});

test('missing extraction and non-GST applications never call GST', async () => {
  const options = { gstLookup: () => assert.fail('GST lookup forbidden') };
  assert.equal((await checkVendorRegistration(profile, docs, rows.slice(1), options)).decision, 'document_checks_unavailable');
  const address = { id: 'address', kind: 'address', path: 'fixture/address' };
  const evidence = [...rows, { document_id: 'address', source_path: address.path,
    extracted: { document_type: 'electricity_bill', readable: true, holder_name: 'Test Owner', business_name: 'Example Services', address: '12 Test Road', uncertain_fields: [], visual_issues: [] } }];
  const result = await checkVendorRegistration({ ...profile, gstin: '' }, [...docs.filter(x => x.kind !== 'gst'), address], evidence, options);
  assert.equal(result.decision, 'approve');
});

test('passing documents reach GST once, and registry failures still block approval', async () => {
  for (const active of [true, false]) {
    let calls = 0;
    const result = await checkVendorRegistration(profile, docs, rows, { gstLookup: async () => {
      calls++;
      if (!active) throw Object.assign(new Error('GST registration is inactive.'), { status: 400 });
      return { status: 'active', legalName: 'Test Owner', tradeName: 'Example Services' };
    } });
    assert.equal(calls, 1); assert.equal(result.decision, active ? 'approve' : 'reject');
    assert.equal(result.report.checks.document_precheck, 'passed');
  }
});

test('old prepare requests are a no-op and cannot spend GST credits', async t => {
  process.env.SUPABASE_URL = 'https://gst-ordering.invalid'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
  const id = randomUUID(), claims = Buffer.from(JSON.stringify({ sub: id, session_id: randomUUID() })).toString('base64url');
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    if (path === '/auth/v1/user') return Response.json({ id });
    if (path === '/rest/v1/profiles') return Response.json([{ ...profile, id, role: 'owner' }]);
    if (path === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    assert.fail('prepare must not read documents, cache or GST provider');
  });
  const response = await POST(new Request('http://localhost/api/verify-kyc', { method: 'POST',
    headers: { authorization: `Bearer e30.${claims}.signature` }, body: JSON.stringify({ prepare: true }) }));
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { started: false, deferred: true });
});

test('GST retries reuse persisted cache and concurrent same-instance requests share one provider call', async t => {
  process.env.GSTINAPI_KEY = 'fixture';
  const cache = new Map(); let calls = 0;
  const sb = { from: table => {
    assert.equal(table, 'vendor_gst_prechecks');
    return { select: () => {
      const equals = {}; let expiry;
      const query = { eq: (k,v) => { equals[k] = v; return query; }, gt: (_,v) => { expiry = v; return query; },
        maybeSingle: async () => { const saved = cache.get(equals.owner_id); return { data: saved && saved.gstin === equals.gstin && saved.pan === equals.pan && saved.expires_at > expiry ? saved : null }; } };
      return query;
    }, upsert: async record => { cache.set(record.owner_id, record); return {}; } };
  } };
  t.mock.method(globalThis, 'fetch', async url => {
    calls++; const requested = new URL(url).pathname.split('/').at(-1);
    return Response.json({ success: true, data: { gstin: requested, status: 'Active', legal_name: 'Test Owner', trade_name: 'Example Services' } });
  });
  const first = await Promise.all([cachedGstLookup(sb, profile), cachedGstLookup(sb, profile)]);
  assert.equal(calls, 1); assert.deepEqual(first.map(x => x.lookupSource).sort(), ['provider', 'shared']);
  assert.equal((await cachedGstLookup(sb, profile)).lookupSource, 'cache'); assert.equal(calls, 1);
  // A complete retry also uses the saved result after local checks pass.
  const retry = await checkVendorRegistration(profile, docs, rows, { gstLookup: p => cachedGstLookup(sb, p) });
  assert.equal(retry.decision, 'approve'); assert.equal(retry.report.checks.gst_lookup, 'cache'); assert.equal(calls, 1);
  await cachedGstLookup(sb, { ...profile, id: 'another-owner' }); assert.equal(calls, 2);
  await cachedGstLookup(sb, { ...profile, gstin: gstFor(pan, '09') }); assert.equal(calls, 3);
  const changedPan = 'AAAPR5056K';
  await cachedGstLookup(sb, { ...profile, pan: changedPan, gstin: gstFor(changedPan) }); assert.equal(calls, 4);
  cache.get(profile.id).expires_at = new Date(Date.now() - 1).toISOString();
  await cachedGstLookup(sb, { ...profile, pan: changedPan, gstin: gstFor(changedPan) }); assert.equal(calls, 5);
});

test('cache read failure does not silently spend another GST credit', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('provider must not run when cache cannot be read'));
  const query = { select: () => query, eq: () => query, gt: () => query, maybeSingle: async () => ({ error: { code: 'database_error' } }) };
  await assert.rejects(cachedGstLookup({ from: () => query }, profile), e => e.status === 503);
});

test('cache save failure stays retryable rather than claiming a cached verification', async t => {
  process.env.GSTINAPI_KEY = 'fixture';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ success: true,
    data: { gstin, status: 'Active', legal_name: 'Test Owner', trade_name: 'Example Services' } }); });
  const query = { select: () => query, eq: () => query, gt: () => query,
    maybeSingle: async () => ({ data: null }), upsert: async () => ({ error: { code: 'database_error' } }) };
  await assert.rejects(cachedGstLookup({ from: () => query }, profile), e => e.status === 503);
  assert.equal(calls, 1);
});

test('legacy pending-address recheck reuses GST cache without a provider call', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('legacy recheck must use saved GST result'));
  let cacheReads = 0, decisions = 0;
  const sb = { from: table => {
    let data;
    if (table === 'vendor_review_attempts') data = { id: 'previous-address-attempt', verification_report: {
      outcome: 'manual', reasonCodes: ['ADDRESS_REVIEW'] } };
    else if (table === 'kyc_documents') data = docs;
    else if (table === 'kyc_document_extractions') data = rows.map(row => ({ ...row, model: kycExtractionVersion(row.document_id) }));
    else if (table === 'vendor_gst_prechecks') { cacheReads++; data = { result: { status: 'active', legalName: 'Test Owner', tradeName: 'Example Services' } }; }
    else assert.fail('unexpected table ' + table);
    const query = { select: () => query, eq: () => query, gt: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data }), then: resolve => Promise.resolve({ data }).then(resolve) };
    return query;
  }, rpc: async name => { assert.equal(name, 'decide_vendor_registration'); decisions++; return { data: { mode: 'approved' } }; } };
  const result = await recheckPendingAddress(sb, { ...profile, role: 'owner', status: 'pending' });
  assert.equal(result.status, 'approved'); assert.equal(cacheReads, 1); assert.equal(decisions, 1);
});
