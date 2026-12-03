// Moderated message edit endpoint — updates only the targeted community's messages table.
import { authed, fail, json, readJson, sbAdmin, throttle } from './_lib.js';
import { maskText, moderate } from './_moderation.js';
import { getCommunityTables } from '../../shared/communityTables.js';

const uuidRe = /^[0-9a-f-]{36}$/i;

export default async (req) => {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(401, 'Please log in.');
    const { profile, user } = ctx;
    if (profile.status !== 'approved' || !profile.alias_id) return fail(403, 'Your account is not active yet.');
    if (!throttle(`edit:${user.id}`, 15, 60e3)) return fail(429, 'Too many edits. Please wait a moment.');
    const sb = sbAdmin();

    const b = await readJson(req, 4000);
    const messageId = String(b.messageId || '');
    const roomId = String(b.roomId || '');
    const text = String(b.text || '').trim();
    if (!uuidRe.test(messageId)) return fail(400, 'Unknown message.');
    if (!text || text.length > 500) return fail(400, 'Messages can be up to 500 characters.');

    const tbl = getCommunityTables(roomId);
    const { data: existing } = await sb.from(tbl.messages).select('id, author_id, status').eq('id', messageId).maybeSingle();
    if (!existing) return fail(404, 'Message not found.');
    if (existing.author_id !== user.id) return fail(403, 'You can only edit your own messages.');

    const verdict = await moderate(text, []);
    await sb.from('moderation_events').insert({
      author_id: user.id,
      masked_text: verdict.v === 'allow' ? null : maskText(text),
      verdict: verdict.v,
      category: verdict.c,
    });
    if (verdict.v === 'block') return json({ ok: false, verdict: { v: 'block', c: verdict.c } });

    const editedAt = new Date().toISOString();
    const status = verdict.v === 'hold' ? 'held' : 'ok';
    const { error } = await sb.from(tbl.messages).update({ body: text, status, edited_at: editedAt }).eq('id', messageId);
    if (error) return fail(500, 'Could not update message.');

    return json({ ok: true, body: text, status, edited_at: editedAt, verdict: { v: verdict.v, c: verdict.c } });
  } catch (e) {
    return fail(e.status || 500, e.status ? e.message : 'Something went wrong.');
  }
};
