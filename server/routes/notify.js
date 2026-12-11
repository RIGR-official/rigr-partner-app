// Staff-triggered notification with generic wording. Also sends the phone push when the owner has turned it on.
import { authed, fail, isStaffRole, json, notifyUser, readJson } from '../_lib.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!isStaffRole(ctx, ['admin', 'super_admin', 'kyc', 'moderator'])) return fail(403, 'Not allowed.');
    const { userId, text, kind, refId } = await readJson(req, 1000);
    if (!/^[0-9a-f-]{36}$/i.test(String(userId)) || typeof text !== 'string' || !text || text.length > 140) return fail(400, 'Bad request.');
    await notifyUser(userId, text, ['status', 'warning', 'reply'].includes(kind) ? kind : 'status', refId && /^[0-9a-f-]{36}$/i.test(refId) ? refId : null);
    return json({ ok: true });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
