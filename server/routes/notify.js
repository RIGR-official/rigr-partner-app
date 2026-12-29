// Staff-triggered notification with generic wording. Also sends the phone push when the owner has turned it on.
import { authed, fail, isStaffRole, json, notifyUser, readJson, sbAdmin, throttle } from '../_lib.js';

const requests = {
  parking: { table: 'parking_requests', label: 'parking', cancelled: 'cancelled' },
  operator: { table: 'operator_requests', label: 'operator', cancelled: 'closed' },
  technician: { table: 'technician_requests', label: 'technician', cancelled: 'closed' },
};
const staffNoticeKinds = new Set([
  'status', 'warning', 'reply', 'machine_update', 'order_update',
  'request_parking_approved', 'request_parking_declined',
  'request_operator_matching', 'request_operator_provided', 'request_operator_declined',
  'request_technician_assigned', 'request_technician_visited', 'request_technician_declined',
]);
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(403, 'Not allowed.');
    const { userId, text, kind, refId, receipt } = await readJson(req, 1000);
    if (receipt) {
      if (ctx.profile.status !== 'approved') return fail(403, 'Not allowed.');
      const request = Object.hasOwn(requests, receipt.type) ? requests[receipt.type] : null;
      if (!request || !uuid.test(String(refId)) || !['received', 'cancelled'].includes(receipt.event)) return fail(400, 'Bad request.');
      if (!throttle(`notify-receipt:${ctx.user.id}`, 30, 60000)) return fail(429, 'Try again later.');
      const { data, error } = await sbAdmin().from(request.table).select('status')
        .eq('id', refId).eq('owner_id', ctx.user.id).maybeSingle();
      if (error) return fail(503, 'Could not verify the request.');
      if (!data || (receipt.event === 'cancelled' && data.status !== request.cancelled)) return fail(404, 'Request unavailable.');
      const ok = await notifyUser(ctx.user.id, `Your ${request.label} request was ${receipt.event}.`,
        `request_${receipt.type}_${receipt.event}`, refId, `${receipt.type}:${refId}:${receipt.event}`);
      return ok ? json({ ok: true }) : fail(503, 'Could not save the notification.');
    }
    if (!isStaffRole(ctx, ['admin', 'super_admin', 'kyc', 'moderator'])) return fail(403, 'Not allowed.');
    if (!uuid.test(String(userId)) || typeof text !== 'string' || !text || text.length > 140) return fail(400, 'Bad request.');
    const saved = await notifyUser(userId, text, staffNoticeKinds.has(kind) ? kind : 'status', uuid.test(String(refId)) ? refId : null);
    return saved ? json({ ok: true }) : fail(503, 'Could not save the notification.');
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
