import { publicReviewReasons } from '../../shared/registrationReview.js';
import { MAX_REGISTRATION_DOCUMENT_MB } from '../../shared/registrationDocuments.js';
import { authed, fail, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { recheckPendingAddress, submitVendorVerification } from '../_vendorVerification.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!ctx || !['owner', 'vendor'].includes(ctx.profile.role)) return fail(403, 'Not allowed.');
    const { user, profile } = ctx;
    const { prepare, requestNameReview, statusOnly } = await readJson(req, 200);
    if (statusOnly === true) {
      let reviewReasons = [];
      if (profile.status === 'pending') {
        const { data, error } = await sbAdmin().from('vendor_review_attempts').select('verification_report')
          .eq('owner_id', user.id).order('submitted_at', { ascending: false }).limit(1).maybeSingle();
        if (error) return fail(503, 'Could not load your review reason. Please check again.');
        reviewReasons = publicReviewReasons(data?.verification_report);
      }
      return json({ status: profile.status, reviewReasons,
        reason: profile.status === 'rejected' ? profile.reject_reason || 'Please review your details and documents.' : undefined });
    }
    if (prepare === true) {
      // Older clients may still send prepare requests. Never spend GST credits here.
      return json({ started: false, deferred: true });
    }
    if (profile.status === 'approved') return json({ approved: true, pending: false });
    if (profile.status === 'pending') {
      const updated = await recheckPendingAddress(sbAdmin(), profile);
      return updated.status === 'approved' ? json({ approved: true, pending: false })
        : json({ approved: false, pending: true, review: 'manual' });
    }
    if (!['draft', 'rejected'].includes(profile.status)) return fail(403, 'This application cannot be submitted right now.');

    if (!throttle(`registration-review:${user.id}`, 5, 3600e3)) return fail(429, 'Too many review submissions. Please try again later.');

    const result = await submitVendorVerification(sbAdmin(), profile, null, requestNameReview === true);
    if (result.mode === 'document_checks_unavailable') return fail(503, result.reason || 'Document checks are temporarily unavailable. Your uploads are saved.');
    if (result.mode === 'invalid_file_size') return fail(400, `A saved document is missing or exceeds ${MAX_REGISTRATION_DOCUMENT_MB} MB.`);
    if (result.mode === 'unchanged') return fail(409, requestNameReview
      ? 'We could not reopen this decision. Check your details or contact support for help.'
      : 'This application has no changes since the rejection. Update the affected details or document before submitting.');
    if (result.mode === 'incomplete') return fail(400, result.reason || 'Complete your details and upload all required documents before submitting.');
    if (result.mode === 'changed') return fail(409, 'Your saved application changed. Review your details and submit again.');
    if (result.mode === 'rate_limited') {
      const retryAfter = Math.max(1, Math.ceil(Number(result.retry_after) || 3600));
      return json({ error: 'Too many registration attempts. Please try again later.', retry_after: retryAfter }, 429, { 'retry-after': String(retryAfter) });
    }
    if (result.mode === 'exhausted') return json({ exhausted: true });
    if (result.mode === 'retry') return json({ retry: true, reason: 'Verification is pending. Your application is saved and will be checked again. You can also retry here.' });
    if (result.mode === 'rejected') {
      return json({ approved: false, pending: false, rejected: true, reason: result.reason, reasons: result.reasons });
    }
    if (result.mode === 'approved') return json({ approved: true, pending: false });
    if (['manual', 'pending'].includes(result.mode)) return json({ approved: false, pending: true, review: 'manual', ...(result.nameReview ? { nameReview: true } : {}) });
    return fail(403, 'This application cannot be submitted right now.');
  } catch (error) {
    console.error('Registration verification failed', { status: error.status, code: error.code });
    return json({ error: error.status ? error.message : 'Could not submit your application. Please try again.',
      code: error.code, document_kind: error.documentKind, retry_after: error.retryAfter },
      error.status || 500, error.retryAfter ? { 'retry-after': String(error.retryAfter) } : {});
  }
}
