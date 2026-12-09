// Draft check while typing. Same agent as the final check; the result is advice for the screen only.
import { authed, fail, json, readJson, sbAdmin, throttle } from '../server/_lib.js';
import { moderate } from '../server/_moderation.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx || ctx.profile.status !== 'approved') return fail(401, 'Please log in.');
    if (!throttle(`mod:${ctx.user.id}`, 40, 60e3)) return fail(429, 'Slow down.');
    const { text } = await readJson(req, 4000);
    if (!text || String(text).length > 700) return json({ v: 'allow', c: null });
    const { data: mine } = await sbAdmin().from('messages').select('body').eq('author_id', ctx.user.id).order('created_at', { ascending: false }).limit(20);
    const r = await moderate(text, (mine || []).map((m) => m.body).reverse());
    return json({ v: r.v, c: r.c });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
