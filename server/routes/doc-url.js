// Short-lived link to a private document. Staff only, two-step verified, and every view is logged.
import { isSafeStoragePath } from '../../shared/storagePaths.js';
import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!isStaffRole(ctx, ['admin', 'super_admin', 'kyc'])) return fail(403, 'Staff two-step verification is required to open this document.');
    if (!throttle(`doc:${ctx.user.id}`, 60, 60e3)) return fail(429, 'Slow down.');
    const { bucket, path } = await readJson(req, 1000);
    if (!['owner-docs', 'machine-photos'].includes(bucket) || !isSafeStoragePath(path) || path.length > 300) return fail(400, 'Bad request.');
    const { data, error } = await sbAdmin().storage.from(bucket).createSignedUrl(path, 60);
    if (error || !data?.signedUrl) return fail(404, 'The uploaded document could not be found.');
    await audit(ctx.user.id, 'view_document', `${bucket}/${path}`, { timeoutMs: 1500 });
    return json({ url: data.signedUrl });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
