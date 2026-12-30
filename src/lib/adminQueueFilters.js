import { matchesPhoneSearch } from './phoneDisplay.js';

export const MISSING_QUEUE_VALUE = '__not_provided__';
export const queueFieldValue = value => String(value ?? '').trim() || MISSING_QUEUE_VALUE;
export function queueFieldValues(value) {
  if (!Array.isArray(value)) return [queueFieldValue(value)];
  return value.length ? value.map(queueFieldValue) : [MISSING_QUEUE_VALUE];
}
const dayNumber = value => Math.floor((value + 330 * 60000) / 86400000);

export function filterAdminQueue(rows, { search = '', values = {}, period = 'all', sort = 'newest', getSearch = row => Object.values(row), getDate = row => row.created_at, getValue = (row, key) => row[key], now = Date.now() } = {}) {
  const query = search.trim().toLocaleLowerCase();
  const result = rows.filter(row => {
    if (query && !getSearch(row).some(value => String(value ?? '').toLocaleLowerCase().includes(query) || matchesPhoneSearch(value, query))) return false;
    if (Object.entries(values).some(([key, value]) => value && !queueFieldValues(getValue(row, key)).includes(value))) return false;
    if (period !== 'all') {
      const timestamp = Date.parse(getDate(row));
      if (!Number.isFinite(timestamp)) return period === 'undated';
      if (period === 'undated') return false;
      const age = dayNumber(now) - dayNumber(timestamp);
      if (age < 0 || age >= ({ today: 1, week: 7, month: 30 }[period] || 0)) return false;
    }
    return true;
  });
  return result.sort((a,b) => {
    const first = Date.parse(getDate(a)), second = Date.parse(getDate(b));
    if (!Number.isFinite(first)) return Number.isFinite(second) ? 1 : 0;
    if (!Number.isFinite(second)) return -1;
    return sort === 'oldest' ? first-second : second-first;
  });
}

export async function loadAdminQueueRows(db, table, options = {}) {
  const rows = new Map();
  for (let offset = 0; ; offset += 500) {
    const page = await db.from(table).select({ ...options, order: ['id',true], limit: 500, offset });
    for (const row of page) rows.set(row.id, row);
    if (page.length < 500) return [...rows.values()];
  }
}
