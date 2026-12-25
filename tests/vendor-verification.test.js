import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVendorRegistration } from '../server/_vendorVerification.js';
import { gstChecksum } from '../src/lib/validate.js';

const pan = 'AAAPR5055K';
const gstBase = `07${pan}1Z`;
const gstin = gstBase + gstChecksum(gstBase);
const gstProfile = { status: 'draft', pan, gstin, business_name: 'Example Services',
  business_type: 'proprietor', representative_role: 'principal', representative_name: 'Test Owner' };
const nonGstProfile = { ...gstProfile, gstin: '' };
const docs = ['pan', 'gst', 'cheque', 'address'].map(kind => ({ id: kind, path: `fixture/${kind}`, kind }));
const nonGstDocs = docs.filter(doc => doc.kind !== 'gst');
const fields = {
  pan: { document_type: 'pan', pan, holder_name: 'Test Owner' },
  gst: { document_type: 'gst', gstin, address: '12 Test Road' },
  cheque: { document_type: 'bank', holder_name: 'Test Owner', account_number: '000012345678', ifsc: 'TEST0001234' },
  address: { document_type: 'electricity_bill', holder_name: 'Test Owner', address: '12 Test Road' },
};
const rows = docs.map(doc => ({ document_id: doc.id, source_path: doc.path,
  extracted: { readable: true, uncertain_fields: [], visual_issues: [], ...fields[doc.kind] } }));
const gstLookup = async profile => {
  assert.equal(profile.gstin, gstin);
  return { status: 'active', legalName: 'Test Owner', tradeName: 'Example Services', address: '12 Test Road' };
};

test('bank visibility failures identify the affected required field', async () => {
  for (const state of ['covered', 'cut_off', 'different', 'uncertain']) {
    const evidence = rows.map(row => row.document_id === 'cheque' ? { ...row, extracted: { ...row.extracted,
      visual_issues: ['covered_fields'], bank_visibility: { fields: { ifsc: state }, unconfirmed_fields: ['ifsc'] } } } : row);
    const result = await checkVendorRegistration(gstProfile, docs, evidence, { gstLookup });
    assert.equal(result.decision, 'reject');
    assert.ok(result.reasons.some(reason => reason.includes('IFSC')));
    assert.equal(result.reasons.some(reason => reason.includes('covered or cut off')), ['covered', 'cut_off'].includes(state));
  }
});

test('first GST submission approves with a typed or certificate-derived GSTIN', async () => {
  for (const profile of [gstProfile, nonGstProfile]) {
    const result = await checkVendorRegistration(profile, docs, rows, { gstLookup });
    assert.equal(result.decision, 'approve');
    assert.equal(result.gstin, gstin);
    assert.equal(result.report.flow, 'gst');
  }
});

test('first non-GST submission approves if PAN, bank and address agree, without registry lookup', async () => {
  const result = await checkVendorRegistration(nonGstProfile, nonGstDocs, rows, { gstLookup: () => assert.fail('GST lookup not expected') });
  assert.equal(result.decision, 'approve');
  assert.equal(result.gstin, null);
  assert.equal(result.report.flow, 'non_gst');
});

test('the proprietor applying must match the PAN holder', async () => {
  const result = await checkVendorRegistration({ ...gstProfile, representative_name: 'Different Person' }, docs, rows, { gstLookup });
  assert.equal(result.decision, 'reject');
  assert.match(result.reasons.join(' '), /applicant name differs/);
});

test('an uncertain PAN holder name without corroboration still reports the field and rejects', async () => {
  const uncertain = rows.map(row => row.document_id === 'pan' ? {
    ...row, extracted: { ...row.extracted, holder_name: 'Other Owner', uncertain_fields: ['holder_name'] },
  } : row);
  const corroborated = await checkVendorRegistration(gstProfile, docs, uncertain, { gstLookup });
  assert.equal(corroborated.decision, 'reject');
  assert.deepEqual(corroborated.report.reasonCodes, ['DOCUMENT_CORRECTION']);
  assert.equal(corroborated.report.checks.gst, 'not_requested');
  const result = await checkVendorRegistration({ ...gstProfile, representative_name: 'Another Person' }, docs, uncertain, { gstLookup });
  assert.equal(result.decision, 'reject');
  assert.deepEqual(result.reasons, ['The holder name on the PAN card is unreadable, missing or uncertain.']);
});

const combinedRejection = [
  'The holder name on the PAN card is unreadable, missing or uncertain.',
  'The GST certificate address differs from the GST registry address.',
  'The bank account holder name differs from the PAN holder and business names.',
].join(' ');

test('uncertain first submission rejects and its resubmission goes to staff', async () => {
  const redacted = rows.map(row => ({ ...row, extracted: {
    ...row.extracted,
    ...(row.document_id === 'pan' ? { uncertain_fields: ['holder_name'] } : {}),
    ...(row.document_id === 'gst' ? { address: 'Shop 12 Galaxy Building Market Road District Central New Delhi 110001' } : {}),
    ...(row.document_id === 'cheque' ? { holder_name: 'M/s. Example Services SOL. PROP. Test Owner' } : {}),
  } }));
  const options = { gstLookup: async profile => ({ ...await gstLookup(profile), address: 'Shop 12 Market Road New Delhi' }) };
  const first = await checkVendorRegistration(gstProfile, docs, redacted, options);
  assert.equal(first.decision, 'reject');
  assert.ok(first.reasons.length);
  assert.equal(first.report.checks.pan_document, 'failed');
  assert.equal(first.report.checks.gst, 'not_requested');
  assert.equal(first.report.checks.gst_address, 'not_required');
  const rejected = { ...gstProfile, status: 'rejected', reject_reason: combinedRejection };
  const retry = await checkVendorRegistration(rejected, docs, redacted, options);
  assert.equal(retry.decision, 'manual');
  assert.equal(retry.gstin, null);
  assert.equal(retry.report.reviewReason, 'resubmission');
  const changedPlot = { gstLookup: async profile => ({ ...await gstLookup(profile), address: 'Shop 13 Market Road New Delhi' }) };
  assert.equal((await checkVendorRegistration(rejected, docs, redacted, changedPlot)).report.reviewReason, 'resubmission');
  assert.equal((await checkVendorRegistration(gstProfile, docs, redacted, changedPlot)).decision, 'reject');
  const changedPin = { gstLookup: async profile => ({ ...await gstLookup(profile), address: 'Shop 12 Market Road New Delhi 110002' }) };
  assert.equal((await checkVendorRegistration(gstProfile, docs, redacted, changedPin)).decision, 'reject');
});

test('combined bank titles preserve every owner and business identity word', async () => {
  for (const holder_name of [
    'Example Services SOL PROP Different Owner',
    'Different Services SOL PROP Test Owner',
    'Example Services SOL PROP Test Owner And Joint Holder',
  ]) {
    const bank = rows.map(row => row.document_id === 'cheque' ? { ...row, extracted: { ...row.extracted, holder_name } } : row);
    const result = await checkVendorRegistration(gstProfile, docs, bank, { gstLookup });
    assert.equal(result.decision, 'reject', holder_name);
    assert.match(result.reasons.join(' '), /bank account holder name differs/);
  }
});

test('GST registry address differences do not block verified identifiers and names', async () => {
  const saved = 'Plot No. 12 / 3, M.G. Rd., Galaxy Bldg, 2nd Flr, Sec-15, Delhi, PIN Code: 110001, India';
  for (const [registry, decision] of [
    ['Plot 12/3 M G Road Galaxy Building 2nd Floor Sector 15 Delhi 110001', 'approve'],
    ['Plot 12/4 M G Road Galaxy Building 2nd Floor Sector 15 Delhi 110001', 'approve'],
    ['Plot 12-3 M G Road Galaxy Building 2nd Floor Sector 15 Delhi 110001', 'approve'],
    ['Plot 12/3 M G Road Galaxy Building 3rd Floor Sector 15 Delhi 110001', 'approve'],
    ['Plot 12/3 M G Road Galaxy Building 2nd Floor Sector 51 Delhi 110001', 'approve'],
    ['Plot 12/3 M G Road Galaxy Building 2nd Floor Sector 15 Delhi 110002', 'approve'],
  ]) {
    const formatted = rows.map(row => row.document_id === 'gst' ? { ...row, extracted: { ...row.extracted, address: saved } } : row);
    const result = await checkVendorRegistration(gstProfile, docs, formatted, {
      gstLookup: async profile => ({ ...await gstLookup(profile), address: registry }),
    });
    assert.equal(result.decision, decision, registry);
    if (decision === 'reject') assert.match(result.reasons.join(' '), /certificate address differs/);
  }
});

test('bank name formatting cannot drop words, expand initials or accept a different name', async () => {
  for (const [holder_name, decision] of [
    [' M/s. EXAMPLE   SERVICES ', 'approve'],
    ['Example Service', 'reject'],
    ['Example Services and Trading', 'reject'],
    ['E. Services', 'reject'],
    ['Test Owens', 'reject'],
  ]) {
    const bank = rows.map(row => row.document_id === 'cheque' ? { ...row, extracted: { ...row.extracted, holder_name } } : row);
    const result = await checkVendorRegistration(gstProfile, docs, bank, { gstLookup });
    assert.equal(result.decision, decision, holder_name);
    if (decision === 'reject') assert.match(result.reasons.join(' '), /bank account holder name differs/);
  }
});

const authorityRow = (business, applicant, basis = 'authorization_letter') => ({
  document_id: 'authority', source_path: 'fixture/authority', extracted: {
    document_type: 'authorization', readable: true, visual_issues: [], uncertain_fields: [],
    business_name: business, authority_granted: true, authorized_representatives: [applicant],
    authority_basis: basis, valid_until: null,
  },
});
const authority = { id: 'authority', kind: 'authority', path: 'fixture/authority' };
test('entity bank and GST checks accept legal abbreviations but preserve the legal form', async () => {
  const entityPan = 'AAACR5055K';
  const entityBase = `07${entityPan}1Z`;
  const entityGst = entityBase + gstChecksum(entityBase);
  const profile = { ...gstProfile, business_type: 'company', pan: entityPan, gstin: entityGst,
    business_name: 'Example & Sons Pvt. Ltd.', representative_name: 'Example Director' };
  for (const [holder_name, decision] of [
    ['M/s Example and Sons Private Limited', 'approve'],
    ['Example and Sons Limited', 'reject'],
    ['Example and Sons LLP', 'reject'],
    ['Example and Sons', 'reject'],
  ]) {
    const companyRows = rows.filter(row => row.document_id !== 'address').map(row => ({ ...row, extracted: {
      ...row.extracted,
      ...(row.document_id === 'pan' ? { pan: entityPan, holder_name: 'Example and Sons Pvt Ltd' } : {}),
      ...(row.document_id === 'gst' ? { gstin: entityGst } : {}),
      ...(row.document_id === 'cheque' ? { holder_name } : {}),
    } }));
    const result = await checkVendorRegistration(profile, [...docs.filter(doc => doc.kind !== 'address'), authority], [...companyRows, authorityRow('Example and Sons Pvt Ltd','Example Director')], {
      gstLookup: async () => ({ status: 'active', legalName: 'Example and Sons Private Limited', address: '12 Test Road' }),
    });
    assert.equal(result.decision, decision, holder_name);
    if (decision === 'reject') assert.match(result.reasons.join(' '), /bank account holder differs/);
  }
});

for (const [business_type, entityPan] of [['company', 'AAACR5055K'], ['llp', 'AAAFR5055K'], ['partnership', 'AAAFR5055K']]) {
  test(`${business_type} requires its own PAN and bank holder with authority proof paused`, async () => {
    const entityBase = `07${entityPan}1Z`;
    const entityGstin = entityBase + gstChecksum(entityBase);
    const profile = { ...gstProfile, business_type, pan: entityPan, representative_name: 'Authorized Person', gstin: entityGstin };
    const entityRows = rows.map(row => ({ ...row, extracted: {
      ...row.extracted,
      ...(row.document_id === 'pan' ? { pan: entityPan, holder_name: 'Example Services' } : {}),
      ...(row.document_id === 'gst' ? { gstin: entityGstin } : {}),
      ...(row.document_id === 'cheque' ? { holder_name: 'Example Services' } : {}),
      ...(row.document_id === 'address' ? { holder_name: 'Example Services' } : {}),
    } }));
    const options = { gstLookup: async () => ({ ...await gstLookup(gstProfile), legalName: 'Example Services' }) };
    assert.equal((await checkVendorRegistration(profile, docs, entityRows, options)).decision, 'approve');
    assert.equal((await checkVendorRegistration({ ...profile, pan }, [...docs, authority], entityRows, options)).decision, 'incomplete');
    const result = await checkVendorRegistration(profile, [...docs, authority], [...entityRows, authorityRow('Example Services','Authorized Person')], options);
    assert.equal(result.decision, 'approve', result.reasons?.join(' '));
    assert.equal(result.report.checks.representative, 'not_required');
    const individualBank = entityRows.map(row => row.document_id === 'cheque' ? { ...row, extracted: { ...row.extracted, holder_name: 'Authorized Person' } } : row);
    assert.equal((await checkVendorRegistration(profile, [...docs, authority], [...individualBank, authorityRow('Example Services','Authorized Person')], options)).decision, 'reject');
  });
}

test('an authorized representative can submit with authority proof paused', async () => {
  const profile = { ...gstProfile, representative_role: 'authorized', representative_name: 'Other Person' };
  assert.equal((await checkVendorRegistration(profile, docs, rows, { gstLookup })).decision, 'approve');
  assert.equal((await checkVendorRegistration(profile, [...docs, authority], [...rows, authorityRow('Example Services','Other Person')], { gstLookup })).decision, 'approve');
});

test('first submission consolidates wrong document, unreadable fields and a PAN mismatch without reupload instructions', async () => {
  const invalid = rows.map(row => {
    if (row.document_id === 'address') return { ...row, extracted: { ...row.extracted, document_type: 'gst' } };
    if (row.document_id === 'cheque') return { ...row, extracted: { ...row.extracted, visual_issues: ['unreadable'] } };
    if (row.document_id === 'pan') return { ...row, extracted: { ...row.extracted, pan: 'AAAPR5055L' } };
    return row;
  });
  const result = await checkVendorRegistration(nonGstProfile, nonGstDocs, invalid);
  assert.equal(result.decision, 'reject');
  assert.match(result.reasons.join(' '), /address proof upload looks like a GST registration certificate/);
  assert.match(result.reasons.join(' '), /bank proof is unreadable/);
  assert.match(result.reasons.join(' '), /differs from the PAN entered/);
  assert.doesNotMatch(result.reasons.join(' '), /upload again|please upload|replace it/i);
});

test('a rejected profile goes directly to staff even when replacement extraction is unavailable', async () => {
  for (const profile of [gstProfile, nonGstProfile]) {
    const result = await checkVendorRegistration({ ...profile, status: 'rejected' }, docs, [], {
      gstLookup: () => assert.fail('staff resubmissions do not call GSTINAPI'),
    });
    assert.equal(result.decision, 'manual');
  }
});

test('a certificate with unreadable GSTIN cannot fall into the non-GST approval path', async () => {
  const missingGst = rows.map(row => row.document_id === 'gst' ? { ...row, extracted: { ...row.extracted, gstin: null } } : row);
  const result = await checkVendorRegistration(nonGstProfile, docs, missingGst);
  assert.equal(result.decision, 'reject');
  assert.equal(result.report.flow, 'gst');
  assert.match(result.reasons.join(' '), /GST certificate are unreadable or missing/);
});

test('provider outages and stale document results neither approve nor permanently reject', async () => {
  const gstUnavailable = async () => { throw Object.assign(new Error('temporary'), { status: 503 }); };
  assert.equal((await checkVendorRegistration(gstProfile, docs, rows, { gstLookup: gstUnavailable })).decision, 'retry');
  const replacement = docs.map(doc => doc.kind === 'cheque' ? { ...doc, path: 'fixture/new-cheque' } : doc);
  assert.equal((await checkVendorRegistration(gstProfile, replacement, rows, { gstLookup })).decision, 'document_checks_unavailable');
});


test('retired digital-verification flag in saved GST evidence does not block an otherwise valid registration', async () => {
  const legacy = rows.map(row => row.document_id === 'gst' ? { ...row, extracted: { ...row.extracted, visual_issues: ['unverified_digital_original'] } } : row);
  let lookups = 0;
  const result = await checkVendorRegistration(gstProfile, docs, legacy, { gstLookup: async profile => { lookups++; return gstLookup(profile); } });
  assert.equal(result.decision, 'approve');
  assert.equal(lookups, 1);
  assert.deepEqual(legacy.find(row => row.document_id === 'gst').extracted.visual_issues, ['unverified_digital_original']);
  const tampered = legacy.map(row => row.document_id === 'gst' ? { ...row, extracted: { ...row.extracted, visual_issues: ['unverified_digital_original', 'visible_tampering'] } } : row);
  const blocked = await checkVendorRegistration(gstProfile, docs, tampered, { gstLookup });
  assert.equal(blocked.decision, 'reject');
  assert.match(blocked.reasons.join(' '), /alteration/);
  assert.doesNotMatch(blocked.reasons.join(' '), /independent digital/);
});


test('unresolved IFSC produces a reading-specific correction without claiming invalidity',async()=>{
 const uncertain=rows.map(row=>row.document_id==='cheque'?{...row,extracted:{...row.extracted,ifsc:null,uncertain_fields:['ifsc']}}:row);
 const result=await checkVendorRegistration(gstProfile,docs,uncertain,{gstLookup});
 assert.equal(result.decision,'reject');
 assert.ok(result.reasons.includes('We couldn’t confidently read the IFSC. Upload a clearer bank proof showing it.'));
 assert.ok(!result.reasons.some(x=>x.includes('IFSC')&&x.includes('invalid')));
});
