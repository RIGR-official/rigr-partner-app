import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewBankCoverage } from '../server/_kycExtraction.js';

const bank = { document_type: 'bank', readable: true, holder_name: 'Example Industries', account_number: '000012345678',
  ifsc: 'TEST0001234', uncertain_fields: [], visual_issues: ['covered_fields'] };
const image = [{ type: 'input_image', image_url: 'data:image/jpeg;base64,fixture', detail: 'high' }];
const visible = () => ({ holder_name: { state: 'readable', value: 'For Example Industries' },
  account_number: { state: 'readable', value: '000012345678' }, ifsc: { state: 'readable', value: 'TEST0001234' } });

for (const mode of ['confirmed', 'covered', 'cut_off', 'uncertain', 'different', 'wrong_holder', 'missing_zero']) {
  test('bank coverage review ' + mode, async t => {
    process.env.OPENAI_API_KEY = 'fixture';
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (_, options) => {
      calls++;
      const request = JSON.parse(options.body);
      assert.equal(request.text.format.name, 'kyc_bank_visibility');
      assert.deepEqual(request.input[0].content.slice(1), image);
      assert.doesNotMatch(request.instructions, /000012345678|TEST0001234|Example Industries/);
      const value = visible();
      if (['covered', 'cut_off', 'uncertain'].includes(mode)) value.ifsc = { state: mode, value: null };
      if (mode === 'different') value.ifsc.value = 'TEST0005678';
      if (mode === 'wrong_holder') value.holder_name.value = 'Another Industries';
      if (mode === 'missing_zero') value.account_number.value = '12345678';
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
    });
    const result = await reviewBankCoverage(image, structuredClone(bank));
    assert.equal(calls, 1);
    assert.equal(result.visual_issues.includes('covered_fields'), mode !== 'confirmed');
    assert.deepEqual(result.bank_visibility.unconfirmed_fields, mode === 'confirmed' ? [] :
      [mode === 'wrong_holder' ? 'holder_name' : mode === 'missing_zero' ? 'account_number' : 'ifsc']);
    assert.equal(result.account_number, bank.account_number, 'review never changes original extracted values');
  });
}

test('coverage review never bypasses missing uncertain or independently altered evidence', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('no provider call expected'));
  for (const changes of [{ account_number: null }, { uncertain_fields: ['ifsc'] }, { ifsc: 'INVALID' },
    { visual_issues: ['covered_fields', 'visible_tampering'] }, { visual_issues: ['covered_fields', 'sample_document'] },
    { visual_issues: ['covered_fields', 'missing_or_extra_page'] }, { readable: false }]) {
    const source = { ...structuredClone(bank), ...changes };
    const result = await reviewBankCoverage(image, source);
    assert.ok(result.visual_issues.includes('covered_fields'));
    assert.equal(result.bank_visibility, undefined);
  }
});

test('coverage review provider outage and malformed evidence stay retryable', async t => {
  process.env.OPENAI_API_KEY = 'fixture';
  for (const malformed of [false, true]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => malformed
      ? Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: '{}' }] }] })
      : new Response('outage', { status: 503 }));
    await assert.rejects(reviewBankCoverage(image, structuredClone(bank)), error => error.status === 503);
    mock.mock.restore();
  }
});
