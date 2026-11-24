import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHealth } from '../shared/health.js';

const base = { names_free: 500, names_taken: 10, storage_bytes: 10e6, db_bytes: 20e6, owners_total: 10, owners_pending: 0, oldest_pending_hours: 0, tech_overdue: 0, ai_calls: 100, held_items: 0, flagged_photos: 0, parking_old: 0 };
test('all clear when nothing is close to a limit', () => assert.equal(evaluateHealth(base).length, 0));
test('names: amber when low, red when critical, red at zero', () => {
  assert.equal(evaluateHealth({ ...base, names_free: 35 })[0].level, 'amber');
  assert.equal(evaluateHealth({ ...base, names_free: 12 })[0].level, 'red');
  assert.match(evaluateHealth({ ...base, names_free: 0 })[0].title, /No community names/);
});
test('storage: 75% amber, 90% red (1 GB limit by default)', () => {
  assert.equal(evaluateHealth({ ...base, storage_bytes: 0.8 * 1073741824 })[0].level, 'amber');
  assert.equal(evaluateHealth({ ...base, storage_bytes: 0.95 * 1073741824 })[0].level, 'red');
  assert.equal(evaluateHealth({ ...base, storage_bytes: 0.8 * 1073741824 }, { storage_limit_mb: 8192 }).length, 0); // after upgrading the plan
});
test('AI budget and waiting items raise alerts, red ones first', () => {
  const a = evaluateHealth({ ...base, ai_calls: 195000, oldest_pending_hours: 30, tech_overdue: 2 });
  assert.equal(a[0].level, 'red'); assert.ok(a.some((x) => x.key === 'owners' && x.level === 'amber'));
});
