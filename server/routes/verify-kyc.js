// Registration review is manual only. This route deliberately performs no AI,
// document extraction, image analysis, or external document upload.
import { authed, fail, json, sbAdmin, throttle } from '../_lib.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!ctx || !['owner', 'vendor'].includes(ctx.profile.role)) return fail(403, 'Not allowed.');
    if (!throttle(`manual-registration-review:${ctx.user.id}`, 5, 3600e3)) return fail(429, 'Too many review submissions. Please try again later.');

    const { data: result, error } = await sbAdmin().rpc('begin_vendor_review', { p_owner: ctx.user.id });
    if (error) {
      console.error('Manual registration review failed', { code: error.code });
      return fail(503, 'Could not send your application for manual review. Please try again.');
    }
    if (result?.mode === 'incomplete') return fail(400, 'Complete your details and upload all required documents before submitting.');
    if (result?.mode === 'rate_limited') return fail(429, 'Too many registration attempts. Please try again later.');
    if (result?.mode === 'unavailable') return fail(403, 'This application cannot be submitted right now.');
    if (result?.mode === 'approved') return json({ approved: true, pending: false, review: 'manual' });
    return json({ approved: false, pending: true, review: 'manual' });
  } catch (error) {
    console.error('Manual registration review request failed', { status: error.status, code: error.code });
    return fail(error.status || 500, error.status ? error.message : 'Could not submit your application. Please try again.');
  }
}
