// Demo parity for database capacity guards. Production decisions are enforced
// by the migration, not by client-side counts or the staff queue's current page.
export const PARKING_ERRORS = {
  yard: 'Select a listed parking yard before approving this request.',
  dates: 'Select a valid parking date range.',
  closed: 'This parking yard is closed or has no available slots.',
  stay: "The parking stay exceeds this yard's maximum days.",
  full: 'Parking capacity is full for one or more selected dates.',
  slots: 'Parking slots must be zero or a positive whole number.',
  reduction: 'Parking slots cannot be reduced below approved bookings.',
};

const fail = (message, code = 'PT409') => { throw Object.assign(new Error(message), { code }); };
const day = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return NaN;
  const parsed = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value ? parsed / 86400000 : NaN;
};

export function parkingPeakOccupancy(requests, locationId, fromDate, toDate, excludeId = null) {
  const from = day(fromDate), to = toDate === 'infinity' ? Infinity : day(toDate);
  if (!Number.isFinite(from) || Number.isNaN(to) || to < from) fail(PARKING_ERRORS.dates, '22023');
  const events = new Map();
  const add = (date, delta) => events.set(date, (events.get(date) || 0) + delta);
  for (const request of requests) {
    if (request.status !== 'approved' || request.location_id !== locationId || request.id === excludeId) continue;
    const starts = day(request.from_date), ends = day(request.to_date);
    if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends < starts) fail(PARKING_ERRORS.dates, '22023');
    if (starts > to || ends < from) continue;
    add(Math.max(starts, from), 1);
    add(Math.min(ends, to) + 1, -1);
  }
  let occupied = 0, peak = 0;
  for (const [, delta] of [...events].sort((a, b) => a[0] - b[0])) {
    occupied += delta;
    peak = Math.max(peak, occupied);
  }
  return peak;
}

export function assertParkingRequestCapacity(request, previous, locations, requests) {
  if (request.status !== 'approved') return;
  if (previous && ['id', 'status', 'location_id', 'from_date', 'to_date'].every(key => request[key] === previous[key])) return;
  if (!request.location_id) fail(PARKING_ERRORS.yard, 'PT400');
  const from = day(request.from_date), to = day(request.to_date);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) fail(PARKING_ERRORS.dates, '22023');
  const yard = locations.find(row => row.id === request.location_id);
  if (!yard) fail(PARKING_ERRORS.yard, 'PT400');
  if (!yard.active || !Number.isInteger(yard.slots) || yard.slots < 1) fail(PARKING_ERRORS.closed);
  if (!Number.isInteger(yard.max_days) || yard.max_days < 1 || to - from + 1 > yard.max_days) fail(PARKING_ERRORS.stay, '22023');
  if (parkingPeakOccupancy(requests, yard.id, request.from_date, request.to_date, previous?.id ?? request.id) >= yard.slots) fail(PARKING_ERRORS.full);
}

export function assertParkingSlotReduction(location, previous, requests, today = new Date().toISOString().slice(0, 10)) {
  if (!Number.isInteger(location.slots) || location.slots < 0) fail(PARKING_ERRORS.slots, '22023');
  if (previous && location.slots < previous.slots && parkingPeakOccupancy(requests, location.id, today, 'infinity') > location.slots) fail(PARKING_ERRORS.reduction);
}
