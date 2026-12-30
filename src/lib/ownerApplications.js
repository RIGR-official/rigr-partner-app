import { INDIAN_STATES } from '../../shared/indianStates.js';
import { MISSING_QUEUE_VALUE } from './adminQueueFilters.js';

export const OWNER_APPLICATION_STATUSES = ['pending', 'approved', 'rejected'];
export const OWNER_REVIEW_ROLES = ['admin', 'super_admin', 'kyc'];
const ACROSS_INDIA = 'Across India';
const nationwideCoverage = [ACROSS_INDIA, ...INDIAN_STATES];
export const OWNER_OPERATING_AREA_OPTIONS = [...nationwideCoverage, MISSING_QUEUE_VALUE];

export function ownerServiceAreas(owner) {
  if (owner.service_area_scope === 'india') return [ACROSS_INDIA];
  return owner.service_area_scope === 'states' && Array.isArray(owner.service_area_states) ? owner.service_area_states : [];
}

export function ownerOperatingAreas(owner) {
  return owner.service_area_scope === 'india' ? nationwideCoverage : ownerServiceAreas(owner);
}

// Read every page so status totals and search are not truncated by PostgREST's row limit.
// Existing database row policies still authorize each request.
export async function loadOwnerApplications(db) {
  const rows = new Map();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const page = await db.from('profiles').select({
      eq: { role: ['owner', 'vendor'], status: OWNER_APPLICATION_STATUSES },
      order: ['id', true], limit: pageSize, offset,
    });
    for (const owner of page) rows.set(owner.id, owner);
    if (page.length < pageSize) return [...rows.values()];
  }
}
