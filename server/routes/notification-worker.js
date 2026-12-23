// Delivers queued phone notifications without slowing down chat sends.
import { cronAuthorized, notificationPath, pushTo, sbAdmin } from '../_lib.js';
import { submitVendorVerification } from '../_vendorVerification.js';

async function retryVendorVerification(sb) {
  const { error: cleanupError } = await sb.from('vendor_gst_prechecks').delete().lt('expires_at', new Date().toISOString());
  if (cleanupError) console.error('GST precheck cleanup failed', { code: cleanupError.code });
  const { data: jobs, error } = await sb.rpc('claim_vendor_verification_retries', { p_limit: 2 });
  if (error) {
    console.error('Vendor verification retry claim failed', { code: error.code });
    return;
  }
  await Promise.allSettled((jobs || []).map(async job => {
    try {
      const { data: profile, error: loadError } = await sb.from('profiles').select('*').eq('id', job.owner_id).maybeSingle();
      if (loadError) throw loadError;
      if (!profile) return;
      const result = await submitVendorVerification(sb, profile, job);
      if (['changed', 'incomplete', 'pending', 'approved', 'suspended', 'unchanged', 'invalid_file_size'].includes(result.mode)) {
        const { error: clearError } = await sb.from('vendor_verification_retries').delete()
          .eq('owner_id', job.owner_id).eq('retry_at', job.retry_at);
        if (clearError) throw clearError;
      }
    } catch (error) {
      console.error('Vendor verification retry failed', { status: error.status, code: error.code });
    }
  }));
}

export async function GET(req) {
  if (!cronAuthorized(req)) return new Response('forbidden', { status: 403 });
  const sb = sbAdmin();
  await retryVendorVerification(sb);
  const { data: jobs, error } = await sb.rpc('claim_notification_outbox', { p_limit: 50 });
  if (error) {
    console.error('Notification outbox claim failed', { code: error.code });
    return new Response('notification worker unavailable', { status: 503 });
  }

  let delivered = 0;
  for (const job of jobs || []) {
    const baseUrl = notificationPath(job.kind, job.ref_id);
    const params = new URLSearchParams({ notification: job.notification_id });
    if (job.ref_id) params.set('notification_ref', job.ref_id);
    if (job.message_id) params.set('notification_message', job.message_id);
    if (job.kind) params.set('notification_kind', job.kind);
    const ok = await pushTo(job.user_id, 'RIGR', job.text, `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${params.toString()}`);
    const terminal = !ok && job.attempts >= 3;
    const next = ok || terminal ? new Date().toISOString() : new Date(Date.now() + Math.min(15, 2 ** job.attempts) * 60e3).toISOString();
    const { error: updateError } = await sb.from('notification_outbox').update({
      sent_at: ok || terminal ? new Date().toISOString() : null,
      next_attempt_at: next,
      locked_at: null,
      last_error: ok ? null : terminal ? 'Push delivery failed after three attempts.' : 'Push delivery failed; retry scheduled.',
    }, { eq: { id: job.id } });
    if (updateError) console.error('Notification outbox update failed', { code: updateError.code });
    if (ok) delivered++;
  }
  return new Response(`processed ${jobs?.length || 0}; delivered ${delivered}`);
}
