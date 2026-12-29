export const OWNER_APPLICATION_STATUSES = ['pending', 'approved', 'rejected'];
export const OWNER_REVIEW_ROLES = ['admin', 'super_admin', 'kyc'];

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
