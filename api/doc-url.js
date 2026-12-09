// Short-lived link to a private document. Staff only, two-step verified, and every view is logged.
import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../server/_lib.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!isStaffRole(ctx, ['admin', 'kyc'])) return fail(403, 'Not allowed.');
    if (!throttle(`doc:${ctx.user.id}`, 60, 60e3)) return fail(429, 'Slow down.');
    const { bucket, path } = await readJson(req, 1000);
    if (!['owner-docs', 'machine-photos'].includes(bucket) || typeof path !== 'string' || path.includes('..') || path.length > 300) return fail(400, 'Bad request.');
    const { data, error } = await sbAdmin().storage.from(bucket).createSignedUrl(path, 60);
    if (error || !data) return fail(404, 'Not found.');
    await audit(ctx.user.id, 'view_document', `${bucket}/${path}`);
    return json({ url: data.signedUrl });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
