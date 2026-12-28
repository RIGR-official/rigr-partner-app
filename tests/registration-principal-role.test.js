import assert from 'node:assert/strict';
import test from 'node:test';
import { businessKyc, checkBusinessKyc, checkRegistrationApplicant } from '../shared/vendorBusinessKyc.js';
for (const [business_type, business] of Object.entries(businessKyc)) {
  test(`${business_type}: self-registration requires the principal; general saved-record validation stays compatible`, () => {
    const values = { business_type, representative_role: 'principal', representative_name: 'Test Applicant', pan: 'AAA' + business.panCode + 'R5055K' };
    assert.equal(checkRegistrationApplicant(values), '');
    for (const role of ['', 'authorized', 'unknown', null]) assert.equal(checkRegistrationApplicant({ ...values, representative_role: role }), 'Select your role in the business.');
    assert.equal(checkBusinessKyc({ ...values, representative_role: 'authorized' }), '');
    assert.match(checkRegistrationApplicant({ ...values, representative_name: '' }), /full name/);
    assert.match(checkRegistrationApplicant({ ...values, pan: 'AAAXR5055K' }), /selected business type/);
  });
}
test('self-registration still rejects unknown business types', () => {
  assert.equal(checkRegistrationApplicant({ business_type: 'other', representative_role: 'principal' }), 'Select your business type.');
});
