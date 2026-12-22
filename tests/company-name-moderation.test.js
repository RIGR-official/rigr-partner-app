import test from 'node:test';
import assert from 'node:assert/strict';
import { moderate } from '../server/_moderation.js';
import { hasCompanyName, needsCompanyNameReview } from '../server/_companyNamePolicy.js';

test('company identifiers, legal forms and disguised names block locally', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI expected'); });
  for (const text of [
    'Tata pvt. ltd.', 'TATA', 'RIGR', 'Taata', 'Tataa', 'R1GR', 'Reegar', 'R I G R',
    'T.A.T.A', 'T@t@', 'T4T4', 'ta ta', 'ta\u200bta', 'UnknownWorks private limited',
    'Acme p.v.t. l.t.d.', 'g00gle', 'goolge', 'googal', 'T.C.S', 'mahin dra', 'mahindar',
    'JCB Pvt. Ltd.', 'JCB3DX', 'CAT320', 'My Sany tipper needs service', 'टाटा', 'টাটা', 'ટાટા',
    'ਟਾਟਾ', 'டாடா', 'టాటా', 'ಟಾಟಾ', 'ടാറ്റ', 'my company is ExampleWorks',
  ]) {
    assert.equal(hasCompanyName(text), true, text);
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.ok(verdict.types.includes('company_name'), `${text}: ${verdict.types}`);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('ordinary technical words and genuine in-app aliases are not treated as company names', () => {
  for (const text of [
    'Check the filter', 'Check Hydraulic Filter', 'Engine pressure is low', 'Data is missing',
    'The shell is cracked', 'We need a rigger', 'In this case check the pump',
    'Check the catalogue', 'Please inspect the battery', '@TataThor check the oil',
  ]) {
    assert.equal(hasCompanyName(text), false, text);
    assert.equal(needsCompanyNameReview(text), false, text);
  }
});

test('JCB passes as an equipment term while separate location and company rules still apply', async t => {
  const provider = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI expected'); });
  for (const text of ['JCB', 'are koi bta sakta hai kya ki ye jcb ka engine kaise theek hoga']) {
    assert.equal((await moderate(text)).v, 'allow', text);
  }
  assert.ok((await moderate('Bhai JCB कहाँ खड़ी है?')).types.includes('location_address'));
  assert.ok((await moderate('JCB Pvt. Ltd.')).types.includes('company_name'));
  assert.equal(provider.mock.callCount(), 0);
});

test('businesses with sector descriptors, prefixes, legal variants and regional spellings block locally', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI expected'); });
  for (const text of [
    'sharma solutions', 'Sharma Tech', 'sharmatech', 'Sharma-Solutions', 'Sharma Techn0l0gies', 'Sharma Tek',
    'M/s Sharma', 'I spoke to Sharma Tech and they confirmed the repair.',
    'Sharma Hydraulic Equipment Services', 'Sharma Escalator Services', 'Shree Sai Engineering Works', 'Sharma & Sons',
    'Kyra InfoSystems', 'Acme Limited', 'Sharma Producer Company Limited', 'Sharma Nidhi Limited',
    'Kavach Limited Liability Partnership', 'Kavach Corporation', 'Kavach GMBH',
    'Bhargava Earthmovers', 'Somani Crane Rentals', 'Delphora EPC', 'Nexara Infrastructure',
    'Zenova Traders', 'Nexara Impex', 'Zenova Logistics', 'Nexara Digital Solutions', 'Zenova Advisory',
    'Zenova Agro Industries', 'Nexara Pharmaceuticals', 'Nexara Foundation',
    'शर्मा सॉल्यूशंस', 'शर्मा प्राइवेट लिमिटेड', 'শর্মা টেক', 'શર્મા ટ્રેડર્સ', 'శర్మ ఇంజినీరింగ్',
    'ಶರ್ಮಾ ಸೊಲ್ಯೂಷನ್ಸ್', 'شرما ٹریڈرز',
  ]) {
    assert.equal(hasCompanyName(text), true, text);
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.ok(verdict.types.includes('company_name'), `${text}: ${verdict.types}`);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('ambiguous business descriptors and names in ordinary sentences are preserved', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI expected'); });
  for (const text of [
    'Any solutions for this leak?', 'looking for solutions', 'Need better solutions for the leak',
    'Check the hydraulic systems', 'Can you help with tech support?', 'ordinary tech support',
    'escalator', 'escalators', 'check the escalator',
    'Sharma works on the pump', 'Sharma supplies parts', 'Sharma designs a pump',
    'I have limited time', 'Check the crane equipment', 'Using CNC automation for machining',
    'I need hydraulic repair services', 'Mild pressure on the pump',
    'The speed in m/s should be checked', '@SharmaTech check the filter',
  ]) {
    assert.equal(hasCompanyName(text), false, text);
    assert.equal(needsCompanyNameReview(text), false, text);
    assert.equal((await moderate(text)).v, 'allow', text);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('short business endings block when attached to names, including dotted spellings', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI expected'); });
  for (const text of [
    'Sharma Inst.', 'Sharma I.N.S.T.', 'sharma instt', 'Sharma Instn.', 'Sharma इंजी',
    'sharma i n s t', 'sharma in st', 'sharma insti tute', 'sharma instute',
    'sharma solushns', 'sharma s o l u s h n s', 'sharma solu shns', 'sharmasolushns',
    'Sharma Assn.', 'Sharma Fdn.', 'Sharma Mfg.', 'Sharma Engg. Wks.',
    'Sharma asso c', 'Sharma m f g', 'Sharma eng g',
    'Sharma Solns.', 'Sharma Trdg.', 'Sharma Constr.', 'Sharma Intl.', 'Sharma Hldgs.',
  ]) {
    assert.equal(hasCompanyName(text), true, text);
    assert.ok((await moderate(text)).types.includes('company_name'), text);
  }
  for (const text of [
    'Inst.', 'Check the inst manual', 'Check the mfg label on the part',
    'Check the i n s t manual', 'Need solushns for the leak', 'Looking for solushns',
    'Need help with engg work', 'The sys alarm is on', '@SharmaInst check the filter',
  ]) {
    assert.equal(hasCompanyName(text), false, text);
    assert.equal(needsCompanyNameReview(text), false, text);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('unfamiliar company-looking text reaches the custom classifier even if generic safety says SAFE', async t => {
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  for (const text of ['Aurora Tandem', 'Acmeworks', 'acmeworks', 'XYZ']) assert.equal(needsCompanyNameReview(text), true, text);
  let customCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url);
    if (pathname === '/rest/v1/rpc/increment_usage_counter') return Response.json(true);
    if (pathname === '/v1/moderations') return Response.json({ results: [{ flagged: false }] });
    if (pathname === '/v1/chat/completions') {
      customCalls++;
      assert.match(JSON.parse(init.body).messages[0].content, /Company-name restriction overrides/);
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        status: 'BLOCKED', show_warning_button: true, violation_type: ['company_name'], severity: 'medium',
        reason: 'Company name.', warning_message: 'Remove company details.', suggestion: 'Discuss the technical issue.',
      }) } }] });
    }
    throw new Error('Unexpected request');
  });
  assert.equal((await moderate('Aurora Tandem')).v, 'block');
  assert.equal(customCalls, 1);
});
