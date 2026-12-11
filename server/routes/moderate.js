// Draft check while typing. Same agent as the final check; the result is advice for the screen only.
import { authed, fail, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { conversationHistory, moderate, recentModerationFlags } from '../_moderation.js';
import { getCommunityTables } from '../../shared/communityTables.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx || ctx.profile.status !== 'approved') return fail(401, 'Please log in.');
    if (!throttle(`mod:${ctx.user.id}`, 40, 60e3)) return fail(429, 'Slow down.');
    const { text, roomId, threadId } = await readJson(req, 4000);
    if (typeof text !== 'string' || !text.trim() || text.length > 700) return fail(400, 'Enter a valid message.');
    if (threadId && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(threadId)) return fail(400, 'Unknown conversation.');
    const sb = sbAdmin();
    const [recent, recentFlags] = await Promise.all([
      conversationHistory(sb, getCommunityTables(roomId).messages, threadId, ctx.user.id),
      recentModerationFlags(sb, ctx.user.id),
    ]);
    const r = await moderate(text, recent, String(roomId || 'Community'), recentFlags);
    return json({ v: r.v, c: r.c });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
