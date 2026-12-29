import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPhoneNumber, matchesPhoneSearch } from '../src/lib/phoneDisplay.js';
import { normMobile } from '../src/lib/validate.js';

test('Indian mobile displays have one country prefix and consistent five-digit groups', () => {
  for (const value of ['9266687051', '919266687051', '+919266687051', '+91 92666 87051', '09266687051', '(+91) 92666-87051', 919266687051]) {
    assert.equal(formatPhoneNumber(value), '+91 92666 87051');
    assert.equal(normMobile(value), '919266687051', 'authentication normalization is unchanged');
  }
});

test('display formatting preserves foreign and malformed numbers without inventing a country code', () => {
  for (const value of ['+44 20 7946 0958', '+1 415 555 2671', '12345', '02012345678', 'unknown']) assert.equal(formatPhoneNumber(value), value);
  for (const value of [null, undefined, '']) assert.equal(formatPhoneNumber(value), '');
});

test('owner and staff phone search accepts pasted display formatting and raw digits', () => {
  for (const query of ['+91 92666 87051', '9266687051', '92666', '(+91) 92666-87051', '926 668 7051']) assert.equal(matchesPhoneSearch('919266687051', query), true);
  for (const query of ['', '91', 'Northline 91', '1111111111']) assert.equal(matchesPhoneSearch('919266687051', query), false);
});
