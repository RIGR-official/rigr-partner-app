// Policy tests use placeholder bytes; real rendering is covered in kyc-preprocessing.test.js.
process.env.KYC_PREPROCESSING_ENABLED = 'false';
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVendorRegistration, submitVendorVerification } from '../server/_vendorVerification.js';
import { advisoryPanRead } from '../server/_storedKycExtraction.js';
import { extractionHash, extractKycDocument, kycExtractionVersion } from '../server/_kycExtraction.js';
import { gstChecksum } from '../src/lib/validate.js';
import { canRequestNameReview, registrationNotice } from '../shared/registrationReview.js';

const pan = 'AAAPR5055K';
const gstFor = value => '07' + value + '1Z' + gstChecksum('07' + value + '1Z');
const gstin = gstFor(pan);
const name = 'Test Owner';
const business = 'Example Services';
const address = 'Plot 12/3 Market Road New Delhi 110001';
const composite = business + ' SOL PROP ' + name;
const owner = { status: 'draft', id: 'fixture', pan, gstin, business_name: business, business_type: 'proprietor',
  representative_role: 'principal', representative_name: name };
const registry = { status: 'active', legalName: name, tradeName: business, address };
const fields = {
  pan: { document_type: 'pan', pan, holder_name: name },
  gst: { document_type: 'gst', gstin, address },
  cheque: { document_type: 'bank', holder_name: composite, account_number: '000012345678', ifsc: 'TEST0001234' },
  authority: { document_type: 'authorization', business_name: business, authority_granted: true, authorized_representatives: ['Agent'], authority_basis: 'authorization_letter', valid_until: null },
  address: { document_type: 'electricity_bill', holder_name: name, address },
};
const gstDocs = ['pan','gst','cheque'];
const localDocs = ['pan','cheque','address'];
const doc = kind => ({ id: kind, path: 'fixture/' + kind, kind });

async function run({ profile, kinds = gstDocs, edits = {}, lookup, stale, missing, extra } = {}) {
  const documents = kinds.map(doc);
  const rows = documents.filter(d => d.kind !== missing).map(d => ({
    document_id: d.id, source_path: d.kind === stale ? 'old' : d.path,
    extracted: { readable: true, uncertain_fields: [], visual_issues: [], ...fields[d.kind], ...edits[d.kind] },
  }));
  if (extra) documents.push(extra);
  const result = await checkVendorRegistration({ ...owner, ...profile }, documents, rows, {
    gstLookup: lookup || (async () => registry),
  });
  const serialized = JSON.stringify(result.report);
  for (const value of [name, business, pan, gstin, address, '000012345678', 'fixture/']) assert.ok(!serialized.includes(value));
  return result;
}
async function expectDecision(expected, options) {
  const result = await run(options);
  assert.equal(result.decision, expected, JSON.stringify({ options, result }));
  return result;
}

for (const [i, holder_name] of [name, 'Owner Test', 'Test 0wner'].entries()) {
  for (const [j, title] of [composite, name].entries()) {
    for (const typed of [true, false]) {
      test('R' + (2*i+j+1) + (typed ? ' typed' : ' derived') + ' GSTIN', async () => {
        const result = await expectDecision(i ? 'reject' : 'approve', {
          profile: { gstin: typed ? gstin : '' }, edits: { pan: { holder_name }, cheque: { holder_name: title } },
        });
        if (!i) assert.equal(result.gstin, gstin);
        assert.deepEqual(result.report.reasonCodes, i === 2 ? ['APPLICANT_MISMATCH', 'BANK_PERSON_MISMATCH'] : i ? ['APPLICANT_MISMATCH'] : []);
        assert.equal(result.report.comparisons.applicant_registry, i ? undefined : 'exact');
        assert.equal(result.report.comparisons.pan_registry, i ? undefined : 'exact');
        if (i) assert.equal(result.report.checks.gst, 'not_requested');
        if (!i) assert.equal(result.reasons, undefined); else assert.ok(result.reasons.length);
      });
    }
  }
}

test('A01 normalize presentation without dropping meaningful tokens', async () => {
  for (const holder_name of ['TEST OWNER',' test   Owner ', 'Test.Owner','Ｔｅｓｔ Owner']) {
    await expectDecision('approve', { edits: { pan: { holder_name } } });
  }
});
test('A02 personal variations require correction on first submission', async () => {
  for (const representative_name of ['Owner Test','Mr. Test Owner','T Owner','Test Kumar Owner','Test 0wner','टेस्ट ओनर']) {
    await expectDecision('reject', { profile: { representative_name } });
  }
});
test('A03 missing or uncertain PAN without corroboration', async () => {
  for (const holder_name of ['', '---', null, name]) {
    const result = await expectDecision('reject', { kinds: localDocs, profile: { gstin: '' },
      edits: { pan: { holder_name, uncertain_fields: holder_name === name ? ['holder_name'] : [] }, cheque: { holder_name: name } } });
    assert.match(result.reasons.join(' '), /unreadable, missing or uncertain/);
  }
});
test('A04 unrelated applicant', async () => {
  const result = await expectDecision('reject', { profile: { representative_name: 'Another Person' } });
  assert.deepEqual(result.report.reasonCodes, ['APPLICANT_MISMATCH']);
  assert.equal(result.reasons.length, 1);
});
test('A05 registry disagreement and A06 certificate disagreement', async () => {
  assert.deepEqual((await expectDecision('reject', { lookup: async () => ({ ...registry, legalName: 'Another Name' }) })).report.reasonCodes, ['REGISTRY_NAME_CONFLICT']);
  assert.deepEqual((await expectDecision('reject', { edits: { gst: { holder_name: 'Another Name' } } })).report.reasonCodes, ['CERTIFICATE_NAME_CONFLICT']);
});
test('A07 parent misread or legible card with missing name', async () => {
  for (const holder_name of ['Test Parent', null]) {
    await expectDecision('reject', { edits: { pan: { holder_name } } });
  }
});
test('A08 supported bank titles', async () => {
  for (const separator of ['PROP','SOL. PROP.','SOLE PROP','PROPRIETOR']) {
    await expectDecision('approve', { edits: { cheque: { holder_name: 'M/s. ' + business + ' ' + separator + ' ' + name } } });
  }
});
test('A09 reverse or unusual explicit titles', async () => {
  for (const holder_name of ['Test Owner PROP Example Services','Example Services PROPR Test Owner']) {
    await expectDecision('approve', { edits: { cheque: { holder_name } } });
  }
});
test('A10 and A12 unrelated titles, added parties, words and legal forms fail', async () => {
  for (const holder_name of ['Other Services PROP Test Owner', 'Example Services PROP Different Person', composite + ' And Another',
    'Example','Example Services LLP', 'E Services', 'Example Services and Trading', 'Test Owens']) {
    await expectDecision('reject', { edits: { cheque: { holder_name } } });
  }
});
test('A11 bank variation is not an approval', async () => {
  for (const holder_name of ['T Owner','Test 0wner','Example Services PROP T Owner']) {
    await expectDecision('reject', { edits: { cheque: { holder_name } } });
  }
});
test('A13 and A14 hard identifiers, inactive registration', async () => {
  const other = 'AAAPR5056K';
  for (const options of [{ edits: { pan: { pan: other } } }, { edits: { gst: { gstin: gstFor(other) } } },
    { profile: { gstin: gstFor(other) }, edits: { gst: { gstin: gstFor(other) } } },
    { profile: { gstin: gstin.slice(0,14) + (gstin.endsWith('0') ? '1' : '0') } },
    { lookup: async () => { throw Object.assign(new Error('Inactive registration'), { status: 400 }); } }]) {
    await expectDecision('reject', options);
  }
  await expectDecision('incomplete', { profile: { pan: 'AAACR5055K' } });
});
test('A15 invalid originals and visual issues', async () => {
  for (const issue of ['sample_document','visible_tampering','covered_fields','file_too_large','unsupported_file','missing_or_extra_page','unreadable']) {
    await expectDecision('reject', { edits: { pan: { visual_issues: [issue], holder_name: null } } });
  }
  await expectDecision('reject', { edits: { pan: { document_type: 'bank' } } });
});
test('cancelled cheques pass while independent changes and obscured bank fields still fail', async t => {
  process.env.OPENAI_API_KEY = 'fixture';
  assert.match(kycExtractionVersion('cheque'), /registration-bank-v10$/);
  assert.match(kycExtractionVersion('pan'), /registration-pan-v4$/);
  let marking, issues, details;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body);
    assert.ok(request.text.format.schema.required.includes('bank_marking'));
    assert.match(request.instructions, /CANCEL, CANCELLED, CANCELED/);
    const value = { ...fields.cheque, readable: true, uncertain_fields: [], visual_issues: issues,
      bank_marking: marking, pan: null, gstin: null, business_name: null, address: null, pincode: null,
      date_of_birth: null, ...details };
    return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
  });
  for (const [classification, flags, overrides, expected] of [
    ['cancellation_only', [], {}, 'approve'],
    ['cancellation_only', ['visible_tampering'], {}, 'approve'],
    ['cancellation_only', ['covered_fields','visible_tampering'], { account_number: null }, 'reject'],
    ['cancellation_only', ['sample_document'], {}, 'reject'],
    ['cancellation_only', [], { holder_name: 'Different Person' }, 'reject'],
    ['altered_details', [], {}, 'reject'],
    ['verification_instruction', [], {}, 'reject'],
    ['other', ['visible_tampering'], {}, 'reject'],
  ]) {
    marking = classification;
    issues = flags;
    details = overrides;
    const cheque = await extractKycDocument(Buffer.from('%PDF-1.7 fixture'), 'cheque');
    const result = await expectDecision(expected, { edits: { cheque } });
    if (classification === 'cancellation_only') assert.doesNotMatch((result.reasons || []).join(' '), /alteration/);
    else assert.match(result.reasons.join(' '), /alteration/);
  }
});

test('uncertain bank account gets exactly one focused read and unresolved first readings require correction', async t => {
  process.env.OPENAI_API_KEY = 'fixture';
  let mode, focused = 0;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const body = JSON.parse(options.body);
    if (body.text.format.name === 'kyc_account_number') {
      focused++;
      assert.doesNotMatch(body.instructions, /000012345678/);
      if (mode === 'outage') throw Error('Unavailable');
      const account_number = mode === 'valid' ? '000012345678' : mode === 'invalid' ? '123' : null;
      return Response.json({ status: 'completed', output: [{ content: [{
        type: 'output_text', text: JSON.stringify({ account_number, uncertain: mode !== 'valid' && mode !== 'invalid' }),
      }] }] });
    }
    return Response.json({ status: 'completed', output: [{ content: [{
      type: 'output_text', text: JSON.stringify({ ...fields.cheque, readable: true, uncertain_fields: ['account_number'],
        bank_marking: 'cancellation_only', visual_issues: [], pan: null, gstin: null, business_name: null,
        address: null, pincode: null, date_of_birth: null }),
    }] }] });
  });
  for (mode of ['valid','uncertain','invalid','outage']) {
    focused = 0;
    const cheque = await extractKycDocument(Buffer.from('%PDF-1.7 fixture'), 'cheque');
    assert.equal(focused, 1);
    const result = await expectDecision(mode === 'valid' ? 'approve' : 'reject', { edits: { cheque } });
    if (mode !== 'valid') {
      assert.ok(result.report.reasonCodes.includes('BANK_ACCOUNT_UNCERTAIN'));
      assert.equal(result.report.checks.cheque_document, 'failed');
      assert.equal(result.report.checks.gst, 'not_requested');
      assert.ok(result.reasons.length);
    } else assert.equal(cheque.account_number, '000012345678');
  }
  await expectDecision('reject', { edits: { cheque: { uncertain_fields: ['account_number'], ifsc: null } } });
});

test('A16 missing and invalid bank fields', async () => {
  for (const cheque of [{ account_number: null }, { account_number: '****1234' }, { ifsc: null }, { ifsc: 'INVALID' }]) {
    await expectDecision('reject', { edits: { cheque } });
  }
});
test('GST addresses are not approval gates while non-GST address evidence remains required', async () => {
  for (const address of [null, '', 'Completely different registry address', 'Plot 99 Other Road 110002']) {
    await expectDecision('approve', { edits: { gst: { address: null } }, lookup: async () => ({ ...registry, address }) });
  }
  const unrelatedAddressProof = { document_type: 'electricity_bill', holder_name: 'Unrelated Owner', address: 'Other City' };
  await expectDecision('approve', { kinds: [...gstDocs, 'address'], edits: { address: unrelatedAddressProof } });
  await expectDecision('incomplete', { profile: { gstin: '' }, kinds: ['pan','cheque'] });
  await expectDecision('reject', { profile: { gstin: '' }, kinds: localDocs,
    edits: { address: unrelatedAddressProof, cheque: { holder_name: name } } });
  const formatted = await expectDecision('approve', { profile: { gstin: '' }, kinds: localDocs,
    edits: { cheque: { holder_name: name, address: address.replace('Road','Rd.') } } });
  assert.equal(formatted.report.checks.address_cross_document, 'consistent');
  const different = await expectDecision('reject', { profile: { gstin: '' }, kinds: localDocs,
    edits: { cheque: { holder_name: name, address: 'Another Residence 110002' } } });
  assert.equal(different.report.checks.address_cross_document, 'staff_review_required');
});

test('A18 and A19 non-GST personal and unlinked business titles', async () => {
  for (const holder_name of [name,business]) {
    await expectDecision(holder_name === name ? 'approve' : 'reject', { kinds: localDocs, profile: { gstin: '' },
      edits: { cheque: { holder_name } }, lookup: () => assert.fail('non-GST lookup') });
  }
});
test('A20 and A21 role and entity gates', async () => {
  const profile = { representative_role: 'authorized', representative_name: 'Agent' };
  await expectDecision('approve', { profile });
  await expectDecision('approve', { profile, kinds: [...gstDocs,'authority'] });
  for (const business_type of ['company','llp','partnership']) {
    await expectDecision('incomplete', { profile: { business_type }, kinds: [...gstDocs,'authority'] });
  }
});
test('A22 and A23 GST and role transitions', async () => {
  await expectDecision('reject', { profile: { gstin: '' }, edits: { gst: { gstin: null } } });
  await expectDecision('incomplete', { kinds: localDocs });
  await expectDecision('approve', { profile: { representative_role: 'authorized' } });
});
test('A24 and A25 services, stale files and duplicate slots', async () => {
  await expectDecision('retry', { lookup: async () => { throw new Error('timeout'); } });
  await expectDecision('reject', { lookup: () => assert.fail('local name error must not call GST'), edits: { pan: { holder_name: 'Owner Test' } } });
  await expectDecision('document_checks_unavailable', { stale: 'cheque' });
  await expectDecision('document_checks_unavailable', { missing: 'pan' });
  await expectDecision('incomplete', { extra: { ...doc('pan'), id: 'new' } });
  await expectDecision('incomplete', { extra: { ...doc('gst'), id: 'new' } });
});
test('A26 one advisory read, quota denial and independent stored observations', async () => {
  const bytes = Buffer.from('synthetic');
  const row = { extracted: { holder_name: name }, source_path: 'fixture/pan', model: 'test', content_hash: extractionHash(bytes) };
  let claimed = false, count = 0, saved;
  const sb = { from: () => ({ insert: () => { if (claimed) return { error: { code: '23505' } }; claimed = true; return {}; },
    update: record => ({ match: () => { saved = record; return {}; } }) }),
    rpc: () => ({ data: true }), storage: { from: () => ({ download: () => ({ data: new Blob([bytes]) }) }) } };
  const read = () => advisoryPanRead(sb, 'fixture', doc('pan'), row, () => { count++; return 'Other Person'; });
  assert.deepEqual((await Promise.all([read(),read()])).sort(), ['already_requested','different']);
  assert.equal(count, 1);
  assert.equal(row.extracted.holder_name, name);
  assert.equal(saved.holder_name, 'Other Person');
  claimed = false;
  sb.rpc = () => ({ data: false });
  assert.equal(await read(), 'quota_limited');
  assert.equal(count, 1);
});
test('A27 A28 A31 historical copy, exhausted retry and current status', () => {
  const profile = { ...owner, status: 'rejected', rejection_source: 'ai', reviewed_at: '2026-12-22T12:00:00Z',
    reject_reason: 'The applicant name differs from the proprietor’s PAN name. The PAN holder name differs from the GST legal name.' };
  assert.equal(canRequestNameReview(profile), true);
  assert.equal(canRequestNameReview({ ...profile, rejection_source: 'admin' }), false);
  assert.equal(canRequestNameReview({ ...profile, reject_reason: profile.reject_reason + ' Other issue.' }), false);
  assert.equal(registrationNotice(profile, null, true).title, 'Changes needed');
  assert.match(registrationNotice(profile).title, /Previous decision.*2026/);
  assert.match(registrationNotice(owner, { attempts: 4 }).text, /contact support/);
  assert.equal(registrationNotice({ ...profile, status: 'pending' }, { attempts: 1 }), null);
});
test('A29 changed resubmission with missing evidence', async () => {
  const result = await expectDecision('manual', { profile: { status: 'rejected' }, missing: 'pan' });
  assert.equal(result.report.evidence.pan.available, false);
});
test('A30 A32 stale job and cross-owner evidence cannot decide', async () => {
  const query = { select: () => query, eq: () => query, order: () => query, data: gstDocs.map(doc) };
  assert.equal((await submitVendorVerification({ from: () => query }, owner, { snapshot: {} })).mode, 'changed');
  assert.equal(await advisoryPanRead({}, 'other', doc('pan'), { source_path: 'fixture/pan', content_hash: 'test' }), 'unavailable');
});
test('A33 existing bank recheck exception', async () => {
  const result = await expectDecision('manual', { profile: { status: 'rejected', reject_reason: 'The bank proof has a missing or invalid account number or IFSC.' } });
  assert.equal(result.report.recheckedBankExtraction, true);
});
test('A34 independent blocker must survive the name conflict', async () => {
  const result = await expectDecision('reject', { edits: { pan: { holder_name: 'Owner Test' }, cheque: { ifsc: null } } });
  assert.equal(result.reasons.length, 1);
  assert.match(result.reasons[0], /IFSC/);
  const independent = await expectDecision('reject', { edits: {
    pan: { holder_name: 'Owner Test' }, cheque: { holder_name: 'Other Business PROP Test Owner' },
  } });
  assert.equal(independent.reasons.length, 2);
  assert.ok(independent.reasons.some(reason => /bank account/.test(reason)));
  assert.equal(independent.report.checks.gst, 'not_requested');
  assert.ok(independent.report.reasonCodes.includes('BANK_BUSINESS_MISMATCH'));
});
test('A35 terminal profiles skip verification and missing fields cannot submit', async () => {
  for (const status of ['approved','pending','suspended']) assert.equal((await submitVendorVerification({}, { status })).mode, status);
  await expectDecision('incomplete', { profile: { business_name: '' } });
});
