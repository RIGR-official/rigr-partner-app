// Documents remain manually reviewed. Only the saved GSTIN is sent to the
// GST verification provider; uploaded documents are never sent here.
import { authed, fail, json, sbAdmin, throttle } from '../_lib.js';
import { verifyRegistrationGst } from '../_gstVerification.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!ctx || !['owner', 'vendor'].includes(ctx.profile.role)) return fail(403, 'Not allowed.');
    if (!throttle(`manual-registration-review:${ctx.user.id}`, 5, 3600e3)) return fail(429, 'Too many review submissions. Please try again later.');

    const gstVerification = await verifyRegistrationGst(ctx.profile);

    const { data: result, error } = await sbAdmin().rpc('begin_vendor_review', {
      p_owner: ctx.user.id,
      ...(gstVerification.status === 'active' ? {
        p_verified_gstin: String(ctx.profile.gstin).replace(/\s/g, '').toUpperCase(),
        p_verified_pan: String(ctx.profile.pan || '').replace(/\s/g, '').toUpperCase(),
      } : {}),
    });
    if (error) {
      console.error('Manual registration review failed', { code: error.code });
      return fail(503, 'Could not send your application for manual review. Please try again.');
    }
    if (result?.mode === 'incomplete') return fail(400, 'Complete your details and upload all required documents before submitting.');
    if (result?.mode === 'gst_changed') return fail(409, 'Your GST details changed during verification. Please submit again to validate the updated number.');
    if (result?.mode === 'rate_limited') {
      const retryAfter = Math.max(1, Math.ceil(Number(result.retry_after) || 3600));
      return json({ error: 'Too many registration attempts. Please try again later.', retry_after: retryAfter }, 429, { 'retry-after': String(retryAfter) });
    }
    if (result?.mode === 'unavailable') return fail(403, 'This application cannot be submitted right now.');
    if (result?.mode === 'approved') return json({ approved: true, pending: false, review: 'manual' });
    return json({ approved: false, pending: true, review: 'manual', gstVerification });
  } catch (error) {
    console.error('Manual registration review request failed', { status: error.status, code: error.code });
    return fail(error.status || 500, error.status ? error.message : 'Could not submit your application. Please try again.');
  }
}
