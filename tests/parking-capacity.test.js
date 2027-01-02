import test from 'node:test';
import assert from 'node:assert/strict';
import { assertParkingRequestCapacity, assertParkingSlotReduction, parkingPeakOccupancy, PARKING_ERRORS } from '../shared/parkingCapacity.js';

const yard = { id: 'yard', active: true, slots: 2, max_days: 30 };
const stay = (id, from, to = from, extra = {}) => ({ id, location_id: 'yard', status: 'approved', from_date: `2090-01-${String(from).padStart(2, '0')}`, to_date: `2090-01-${String(to).padStart(2, '0')}`, ...extra });

test('daily occupancy uses inclusive boundaries, including a single-day stay', () => {
  const requests = [stay('a', 1, 3), stay('b', 3, 4)];
  assert.equal(parkingPeakOccupancy(requests, 'yard', '2090-01-03', '2090-01-03'), 2);
  assert.equal(parkingPeakOccupancy(requests, 'yard', '2090-01-05', '2090-01-06'), 0);
});

test('different days can reuse one space and non-approved/other-yard requests do not count', () => {
  const requests = [stay('a', 1), stay('b', 2), stay('c', 3), ...['requested', 'declined', 'cancelled'].map(status => stay(status, 1, 3, { status })), stay('other', 1, 3, { location_id: 'other' })];
  assert.equal(parkingPeakOccupancy(requests, 'yard', '2090-01-01', '2090-01-03'), 1);
  assert.doesNotThrow(() => assertParkingRequestCapacity(stay('long', 1, 3), null, [yard], requests));
});

test('one full date rejects the whole stay and an approved edit excludes its own row', () => {
  const requests = [stay('a', 1, 4), stay('b', 3)];
  assert.throws(() => assertParkingRequestCapacity(stay('c', 2, 4), null, [yard], requests), { message: PARKING_ERRORS.full, code: 'PT409' });
  assert.doesNotThrow(() => assertParkingRequestCapacity({ ...requests[0], to_date: '2090-01-05' }, requests[0], [yard], requests));
});

test('approval validates yard, exact dates and maximum stay, but pending requests do not reserve', () => {
  for (const [request, locations, message] of [
    [stay('a', 1, 1, { location_id: null }), [yard], PARKING_ERRORS.yard],
    [stay('a', 1), [], PARKING_ERRORS.yard],
    [stay('a', 1), [{ ...yard, active: false }], PARKING_ERRORS.closed],
    [stay('a', 1), [{ ...yard, slots: 0 }], PARKING_ERRORS.closed],
    [stay('a', 4, 2), [yard], PARKING_ERRORS.dates],
    [stay('a', 1, 1, { from_date: '2090-02-30' }), [yard], PARKING_ERRORS.dates],
    [stay('a', 1, 1, { to_date: 'infinity' }), [yard], PARKING_ERRORS.dates],
    [stay('a', 1, 3), [{ ...yard, max_days: 2 }], PARKING_ERRORS.stay],
  ]) assert.throws(() => assertParkingRequestCapacity(request, null, locations, []), { message });
  assert.doesNotThrow(() => assertParkingRequestCapacity(stay('pending', 1, 3, { status: 'requested' }), null, [{ ...yard, slots: 0 }], []));
});

test('slot reductions protect future approved occupancy and ignore historical stays', () => {
  const requests = [stay('a', 1), stay('b', 1)];
  assert.throws(() => assertParkingSlotReduction({ ...yard, slots: 1 }, yard, requests, '2090-01-01'), { message: PARKING_ERRORS.reduction });
  assert.doesNotThrow(() => assertParkingSlotReduction({ ...yard, slots: 0 }, yard, requests, '2090-01-02'));
  assert.throws(() => assertParkingSlotReduction({ ...yard, slots: -1 }, yard, []), { message: PARKING_ERRORS.slots });
});

test('sweep results agree with direct daily counts across mixed short-stay fixtures', () => {
  for (let seed = 0; seed < 50; seed++) {
    const requests = Array.from({ length: 12 }, (_, index) => {
      const start = 1 + ((seed * 7 + index * 3) % 10);
      return stay(String(index), start, start + ((seed + index) % 4), { status: index % 4 ? 'approved' : 'requested' });
    });
    const counts = Array.from({ length: 10 }, (_, index) => requests.filter(row => row.status === 'approved' && row.from_date <= stay('', index + 1).from_date && row.to_date >= stay('', index + 1).from_date).length);
    assert.equal(parkingPeakOccupancy(requests, 'yard', '2090-01-01', '2090-01-10'), Math.max(...counts));
  }
});
