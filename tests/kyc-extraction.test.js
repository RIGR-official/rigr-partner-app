// Policy tests use placeholder bytes; real rendering is covered in kyc-preprocessing.test.js.
process.env.KYC_PREPROCESSING_ENABLED = 'false';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { documentMime, crossCheckDocument, extractKycDocument, kycExtractionVersion, validateExtraction } from '../server/_kycExtraction.js';
import { POST } from '../server/routes/extract-kyc.js';
import { POST as submit } from '../server/routes/verify-kyc.js';

const pan = 'ABCPE1234F';
const extracted = {
  document_type: 'pan', readable: true, pan, gstin: null, holder_name: 'Individual Holder',
  business_name: null, account_number: null, ifsc: null, address: null, pincode: null,
  date_of_birth: null, uncertain_fields: [], visual_issues: [],
};
const pdf = Buffer.from('%PDF-1.7\nfixture');
const output = value => Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value.document_type === 'pan' && !Object.hasOwn(value, 'pan_holder_lines') ? { ...value, pan_holder_lines: [value.holder_name], pan_holder_certain: true } : value) }] }] });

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

test('bank PDFs and images receive layout-specific guidance without an expected IFSC', async t => {
  process.env.OPENAI_API_KEY = 'private-test-key';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body);
    requests.push(request);
    if (request.text.format.name === 'kyc_ifsc') return output({ ifsc: null, uncertain: false });
    return output({ ...extracted, document_type: 'bank', pan: null, account_number: '0000123456', ifsc: null });
  });
  for (const bytes of [pdf, Buffer.from([255, 216, 255, 1])]) {
    const result = await extractKycDocument(bytes, 'cheque');
    assert.equal(result.account_number, '0000123456');
    assert.equal(result.ifsc, null);
  }
  for (const request of requests.filter(body => body.text.format.name === 'kyc_fields')) {
    assert.match(request.instructions, /SOL PROP/);
    assert.match(request.instructions, /branch-details block/);
    assert.match(request.instructions, /Do not infer the IFSC/);
    assert.match(request.instructions, /Use embedded text/);
    assert.deepEqual(request.input[0].content[0], { type: 'input_text', text: 'Upload category: cheque. Extract only the supplied document. Pages are supplied in their original order.' });
  }
  const focused = requests.filter(body => body.text.format.name === 'kyc_ifsc');
  assert.deepEqual(focused.map(request => request.input[0].content[1].type), ['input_file', 'input_image']);
  assert.ok(focused.every(request => request.instructions.includes('Tel, Fax, IFS Code')));
});

test('focused IFSC extraction rejects unclear and malformed values', async t => {
  process.env.OPENAI_API_KEY = 'private-test-key';
  for (const recovered of [{ ifsc: 'TEST0001234', uncertain: true }, { ifsc: '123456789', uncertain: false }]) {
    const fetch = t.mock.method(globalThis, 'fetch', async (_, options) => {
      if (JSON.parse(options.body).text.format.name === 'kyc_ifsc') return output(recovered);
      return output({ ...extracted, document_type: 'bank', pan: null, ifsc: null });
    });
    const result = await extractKycDocument(pdf, 'cheque');
    assert.equal(result.ifsc, null);
    assert.equal(result.uncertain_fields.includes('ifsc'), recovered.uncertain);
    fetch.mock.restore();
  }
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
        model: kycExtractionVersion(doc.kind),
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

test('resubmission refreshes a stale bank PDF and sends the recovered evidence to staff', async t => {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.KYC_EXTRACTION_ENABLED = 'true';
  process.env.OPENAI_API_KEY = 'private-test-key';
  const uid = randomUUID();
  const claims = Buffer.from(JSON.stringify({ sub: uid, session_id: randomUUID() })).toString('base64url');
  const profile = { id: uid, role: 'owner', status: 'rejected', pan, gstin: '', business_name: 'Individual Holder',
    business_type: 'proprietor', representative_role: 'principal', representative_name: 'Individual Holder',
    reject_reason: 'The bank proof has a missing or invalid account number or IFSC. Required details on the bank proof are unreadable or missing.' };
  const docs = ['pan', 'cheque', 'address'].map(kind => ({ kind, id: randomUUID(), path: `${uid}/${kind}.pdf` }));
  const [, bank] = docs;
  const staleBank = { ...extracted, document_type: 'bank', pan: null, account_number: '0000123456', ifsc: null, uncertain_fields: ['holder_name'] };
  const bankProof = { ...staleBank, ifsc: 'TEST0001234', uncertain_fields: [] };
  let providerCalls = 0;
  let saved;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, hostname, searchParams } = new URL(url);
    if (pathname === '/auth/v1/user') return Response.json({ id: uid });
    if (pathname === '/rest/v1/profiles') return Response.json([profile]);
    if (pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (pathname === '/rest/v1/kyc_documents') return Response.json(searchParams.has('id') ? [bank] : docs);
    if (pathname.startsWith('/storage/v1/object/')) {
      assert.ok(pathname.endsWith('/cheque.pdf'));
      return new Response(pdf, { headers: { 'Content-Type': 'application/pdf' } });
    }
    if (pathname === '/rest/v1/kyc_document_extractions') {
      if (init.method === 'POST') { saved = JSON.parse(init.body); return new Response(null, { status: 201 }); }
      const entries = docs.map(doc => ({
        document_id: doc.id,
        source_path: doc.path,
        model: doc.kind === 'cheque' ? 'gpt-5.4-mini:registration-bank-v5' : kycExtractionVersion(doc.kind),
        extracted: doc.kind === 'cheque' ? staleBank : doc.kind === 'pan' ? extracted
          : { ...extracted, document_type: 'electricity_bill', pan: null, address: '12 Test Road' },
      }));
      return Response.json(searchParams.has('document_id') ? [entries[1]] : entries);
    }
    if (pathname === '/rest/v1/rpc/reserve_kyc_extraction') return Response.json(true);
    if (hostname === 'api.openai.com') {
      providerCalls++;
      const request = JSON.parse(init.body);
      assert.match(request.instructions, /IFS Code/);
      if (request.text.format.name === 'kyc_ifsc') return output({ ifsc: bankProof.ifsc, uncertain: false });
      return output({ ...bankProof, ifsc: null });
    }
    if (pathname === '/rest/v1/rpc/decide_vendor_registration') {
      const decision = JSON.parse(init.body);
      assert.equal(decision.p_decision, 'manual');
      assert.equal(decision.p_report.recheckedBankExtraction, true);
      assert.equal(decision.p_report.checks.cheque_document, 'readable');
      return Response.json({ mode: 'manual' });
    }
    throw new Error(`Unexpected request to ${pathname}`);
  });

  const response = await submit(new Request('http://localhost/api/verify-kyc', {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature` }, body: '{}',
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { approved: false, pending: true, review: 'manual' });
  assert.equal(providerCalls, 2);
  assert.equal(saved.model, kycExtractionVersion('cheque'));
  assert.equal(saved.extracted.ifsc, 'TEST0001234');
});


test('PAN holder block excludes parent block and preserves full wrapped holder names', async t => {
  process.env.OPENAI_API_KEY = 'fixture';
  let lines, certain;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.instructions, /older unlabelled personal PAN/);
    assert.match(request.instructions, /next separate name block/);
    assert.match(request.instructions, /Never take just the first word/);
    assert.ok(request.text.format.schema.required.includes('pan_holder_lines'));
    return output({ ...extracted, holder_name: 'Test Owner Parent Person',
      uncertain_fields: ['holder_name'], pan_holder_lines: lines, pan_holder_certain: certain });
  });
  for (const item of [
    { lines: ['Test Owner'], certain: true, expected: 'Test Owner', uncertain: false },
    { lines: ['Test Kumar', 'Owner'], certain: true, expected: 'Test Kumar Owner', uncertain: false },
    { lines: [], certain: false, expected: null, uncertain: true },
  ]) {
    lines = item.lines; certain = item.certain;
    const result = await extractKycDocument(pdf, 'pan');
    assert.equal(result.holder_name, item.expected);
    assert.equal(result.uncertain_fields.includes('holder_name'), item.uncertain);
    assert.ok(!JSON.stringify(result).includes('Parent Person'));
    assert.equal(Object.hasOwn(result,'pan_holder_lines'),false);
  }
});

test('authority extraction returns named authorization and expiry', async t => {
process.env.OPENAI_API_KEY='fixture';
t.mock.method(globalThis,'fetch',async (_,options)=>{const body=JSON.parse(options.body);assert.match(body.instructions,/list of partners or directors alone is insufficient/);return output({...extracted,document_type:'authorization',pan:null,holder_name:null,business_name:'Example Limited',authorized_representatives:['Test Director'],authority_granted:true,authority_basis:'board_resolution',valid_until:'2099-12-31'});});
const result=await extractKycDocument(pdf,'authority');assert.deepEqual(result.authorized_representatives,['Test Director']);assert.equal(result.valid_until,'2099-12-31');assert.equal(result.authority_granted,true);
});


test('retired digital-verification flag is excluded from extraction schema and ignored in legacy results', async t => {
  const legacy = { ...extracted, visual_issues: ['unverified_digital_original'] };
  assert.deepEqual(validateExtraction(legacy).visual_issues, []);
  assert.deepEqual(crossCheckDocument(legacy, 'pan', { pan }).issues, []);
  assert.deepEqual(validateExtraction({ ...legacy, visual_issues: ['unverified_digital_original', 'visible_tampering'] }).visual_issues, ['visible_tampering']);
  process.env.OPENAI_API_KEY = 'private-test-key';
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body);
    assert.ok(!request.text.format.schema.properties.visual_issues.items.enum.includes('unverified_digital_original'));
    assert.match(request.instructions, /Do not assess digital-signature validity/);
    return output(extracted);
  });
  assert.deepEqual((await extractKycDocument(pdf, 'pan')).visual_issues, []);
});


test('IFSC retry covers missing, empty, malformed and uncertain values and clears only resolved uncertainty', async t => {
  process.env.OPENAI_API_KEY = 'private-test-key';
  for (const first of [{ifsc:null},{ifsc:''},{ifsc:'TEST00123'},{ifsc:'TEST0001234',uncertain_fields:['ifsc']}]) {
    let rereads=0;
    const mock=t.mock.method(globalThis,'fetch',async(_,options)=>{
      const request=JSON.parse(options.body);
      if(request.text.format.name==='kyc_ifsc'){rereads++;assert.ok(!request.instructions.includes('TEST0001234'));return output({ifsc:'TEST0001234',uncertain:false});}
      return output({...extracted,document_type:'bank',pan:null,account_number:'0000123456',...first});
    });
    const result=await extractKycDocument(pdf,'cheque');
    assert.equal(rereads,1);assert.equal(result.ifsc,'TEST0001234');assert.ok(!result.uncertain_fields.includes('ifsc'));mock.mock.restore();
  }
});

test('IFSC retry preserves uncertainty when two plausible readings disagree',async t=>{
 process.env.OPENAI_API_KEY='private-test-key';let rereads=0;
 t.mock.method(globalThis,'fetch',async(_,options)=>JSON.parse(options.body).text.format.name==='kyc_ifsc'?(rereads++,output({ifsc:'TEST0005678',uncertain:false})):output({...extracted,document_type:'bank',ifsc:'TEST0001234',uncertain_fields:['ifsc']}));
 const result=await extractKycDocument(pdf,'cheque');assert.equal(rereads,1);assert.equal(result.ifsc,null);assert.ok(result.uncertain_fields.includes('ifsc'));
});

test('IFSC retry service failure remains retryable rather than a saved document rejection',async t=>{
 process.env.OPENAI_API_KEY='private-test-key';
 t.mock.method(globalThis,'fetch',async(_,options)=>JSON.parse(options.body).text.format.name==='kyc_ifsc'?new Response('outage',{status:503}):output({...extracted,document_type:'bank',ifsc:null,uncertain_fields:['ifsc']}));
 await assert.rejects(extractKycDocument(pdf,'cheque'),e=>e.status===503&&e.code==='EXTRACTION_PROVIDER_UNAVAILABLE');
});

test('already certain IFSC and unsafe bank documents do not trigger focused IFSC reading',async t=>{
 process.env.OPENAI_API_KEY='private-test-key';
 for(const first of [{ifsc:'TEST0001234'}, {ifsc:null,visual_issues:['visible_tampering']}, {ifsc:null,readable:false}]){
 const mock=t.mock.method(globalThis,'fetch',async(_,options)=>{assert.equal(JSON.parse(options.body).text.format.name,'kyc_fields');return output({...extracted,document_type:'bank',...first});});
 await extractKycDocument(pdf,'cheque');mock.mock.restore();}
});
