import assert from 'node:assert/strict';
import test from 'node:test';
import { insuranceExpiryError, localDateValue } from '../shared/insuranceExpiry.js';

test('insurance expiry accepts today and future dates, but rejects past and invalid dates', () => {
  const now = new Date(2026, 11, 23, 23, 59);
  assert.equal(insuranceExpiryError('2026-12-23', now), '');
  assert.equal(insuranceExpiryError('2027-01-01', now), '');
  assert.match(insuranceExpiryError('2026-12-22', now), /today or a future date/);
  for (const value of ['2027-02-29', '2026-13-01', 'not-a-date']) {
    assert.match(insuranceExpiryError(value, now), /valid insurance expiry date/);
  }
  assert.equal(insuranceExpiryError('2028-02-29', now), '');
  assert.equal(insuranceExpiryError('', now), ''); // Requiredness is handled by the form.
});

test('today uses the local calendar date and advances at local midnight', () => {
  const before = new Date(2026, 11, 31, 23, 59);
  const after = new Date(2027, 0, 1, 0, 0);
  assert.equal(localDateValue(before), '2026-12-31');
  assert.equal(localDateValue(after), '2027-01-01');
  assert.equal(insuranceExpiryError('2026-12-31', before), '');
  assert.match(insuranceExpiryError('2026-12-31', after), /today or a future date/);
});
