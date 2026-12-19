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
    'JCB3DX', 'CAT320', 'My Sany tipper needs service', 'टाटा', 'টাটা', 'ટાટા',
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

test('unfamiliar company-looking text reaches the custom classifier even if generic safety says SAFE', async t => {
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  for (const text of ['Aurora Fabrication', 'Acmeworks', 'acmeworks', 'XYZ']) assert.equal(needsCompanyNameReview(text), true, text);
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
  assert.equal((await moderate('Aurora Fabrication')).v, 'block');
  assert.equal(customCalls, 1);
});
