import test from 'node:test';
import assert from 'node:assert/strict';
import { minimumLocalVisitStart, validateTechnicianVisitWindow } from '../src/lib/technicianVisitWindow.js';

const now = Date.parse('2027-01-02T07:00:00Z');
test('picker minimum uses local time and rounds into the server-allowed window', () => {
  for (const instant of [now, now + 30500, Date.parse('2027-01-02T00:01:30+05:30')]) {
    const minimum = minimumLocalVisitStart(instant);
    assert.match(minimum, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const difference = new Date(minimum).getTime() - (instant - 5 * 60 * 1000);
    assert.ok(difference >= 0 && difference < 60000);
    assert.deepEqual(validateTechnicianVisitWindow(minimum, new Date(instant + 3600000).toISOString(), instant), {});
  }
});
test('visit validation accepts future times and preserves the server clock-skew allowance', () => {
  assert.deepEqual(validateTechnicianVisitWindow('2027-01-02T13:30:00+05:30', '2027-01-02T14:30:00+05:30', now), {});
  assert.deepEqual(validateTechnicianVisitWindow('2027-01-02T06:55:00Z', '2027-01-02T08:00:00Z', now), {});
  assert.ok(validateTechnicianVisitWindow('2027-01-02T06:54:59Z', '2027-01-02T08:00:00Z', now).start);
});
test('visit validation identifies the field to correct without throwing on malformed input', () => {
  assert.ok(validateTechnicianVisitWindow('', 'invalid', now).start);
  assert.ok(validateTechnicianVisitWindow('', 'invalid', now).end);
  assert.ok(validateTechnicianVisitWindow('2027-01-02T08:00:00Z', '2027-01-02T08:00:00Z', now).end);
  assert.ok(validateTechnicianVisitWindow('2027-01-02T09:00:00Z', '2027-01-02T08:00:00Z', now).end);
});
test('a previously valid window is rechecked against the submission time', () => {
  const start = '2027-01-02T07:05:00Z', end = '2027-01-02T08:00:00Z';
  assert.deepEqual(validateTechnicianVisitWindow(start, end, now), {});
  assert.ok(validateTechnicianVisitWindow(start, end, now + 11 * 60 * 1000).start);
});
