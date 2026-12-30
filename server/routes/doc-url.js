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
    if (!['owner-docs', 'machine-photos', 'technician-request-files'].includes(bucket) || !isSafeStoragePath(path) || path.length > 300) return fail(400, 'Bad request.');
    if (bucket === 'technician-request-files') {
      if (!isStaffRole(ctx, ['admin', 'super_admin'])) return fail(403, 'Not allowed.');
      const requestId = path.split('/')[0];
      if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requestId)) return fail(400, 'Bad request.');
      const { data: evidence, error: evidenceError } = await sbAdmin().from('technician_request_updates')
        .select('id').eq('request_id', requestId).contains('attachments', [{ path }]).limit(1);
      if (evidenceError || !evidence?.length) return fail(404, 'The uploaded document could not be found.');
    }
    const { data, error } = await sbAdmin().storage.from(bucket).createSignedUrl(path, 60);
    if (error || !data?.signedUrl) return fail(404, 'The uploaded document could not be found.');
    await audit(ctx.user.id, 'view_document', `${bucket}/${path}`, { timeoutMs: 1500 });
    return json({ url: data.signedUrl });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
