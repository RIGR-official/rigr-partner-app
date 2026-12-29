import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOwnerApplications, OWNER_REVIEW_ROLES } from '../src/lib/ownerApplications.js';

test('owner history reads every page and scopes counts/search to vendor roles and application statuses', async () => {
  const applications = Array.from({ length: 1201 }, (_, i) => ({ id: String(i), status: ['pending','approved','rejected'][i % 3] }));
  const calls = [];
  const db = { from: table => ({ select: async options => {
    assert.equal(table, 'profiles'); calls.push(options);
    assert.deepEqual(options.eq, { role: ['owner','vendor'], status: ['pending','approved','rejected'] });
    assert.deepEqual(options.order, ['id', true]);
    return applications.slice(options.offset, options.offset + options.limit);
  } }) };
  assert.deepEqual(await loadOwnerApplications(db), applications);
  assert.deepEqual(calls.map(call => call.offset), [0,500,1000]);
  assert.deepEqual(OWNER_REVIEW_ROLES, ['admin','super_admin','kyc']);
});

test('a failed history page rejects instead of presenting incomplete totals as complete', async () => {
  const db = { from: () => ({ select: async ({ offset }) => {
    if (offset) throw Error('Connection lost');
    return Array.from({ length: 500 }, (_, id) => ({ id }));
  } }) };
  await assert.rejects(loadOwnerApplications(db), /Connection lost/);
});

test('empty owner history completes after one authorized request', async () => {
  let calls = 0;
  assert.deepEqual(await loadOwnerApplications({ from: () => ({ select: async () => { calls++; return []; } }) }), []);
  assert.equal(calls, 1);
});
