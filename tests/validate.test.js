import test from 'node:test';
import assert from 'node:assert/strict';
import { normMobile, validPan, validGstin, gstChecksum } from '../src/lib/validate.js';

test('mobile normalising', () => {
  assert.equal(normMobile('98765 43210'), '919876543210');
  assert.equal(normMobile('+91 98765 43210'), '919876543210');
  assert.equal(normMobile('12345'), null);
  assert.equal(normMobile('5876543210'), null);
});
test('pan', () => {
  assert.ok(validPan('abcde1234f') === false); // 4th letter D is not a holder type
  assert.ok(validPan('ABCPE1234F'));
  assert.ok(validPan('AAACR5055K'));
  assert.ok(!validPan('AAACR505K'));
});
test('gstin checksum and pan match', () => {
  // build a valid GSTIN: state 07 + PAN + entity 1 + Z + checksum
  const body = '07AAACR5055K1Z';
  const g = body + gstChecksum(body + '0');
  assert.equal(validGstin(g, 'AAACR5055K'), '');
  assert.equal(validGstin(` ${g.slice(0, 7)} ${g.slice(7)} `, ' AAACR5055K '), '');
  assert.match(validGstin(g, 'AAACR5055L'), /does not match/);
  assert.match(validGstin(body + (g[14] === '1' ? '2' : '1'), 'AAACR5055K'), /check digit/);
  assert.match(validGstin('123', ''), /15 characters/);
});
