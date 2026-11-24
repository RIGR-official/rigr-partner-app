import test from 'node:test';
import assert from 'node:assert/strict';
import { FIRST, SECOND } from '../shared/nicknames.js';

test('nickname lists: 200 x 200, no blanks, no repeats, letters only', () => {
  assert.equal(FIRST.length, 200); assert.equal(SECOND.length, 200);
  for (const w of [...FIRST, ...SECOND]) assert.match(w, /^[A-Za-z0-9]+$/);
  assert.equal(new Set(FIRST.map((x) => x.toLowerCase())).size, 200);
  assert.equal(new Set(SECOND.map((x) => x.toLowerCase())).size, 200);
});
test('every first word joined to every second word gives 40,000 different names', () => {
  const all = new Set();
  for (const a of FIRST) for (const b of SECOND) all.add((a + b).toLowerCase());
  assert.equal(all.size, 40000);
  assert.ok([...all].every((n) => n.length >= 4 && n.length <= 30));
});
