// Moderated edit for a specific message owned by the caller.
import { authed, fail, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { conversationHistory, moderate, moderationEvent, recentModerationFlags } from '../_moderation.js';
import { getCommunityTables } from '../../shared/communityTables.js';

const uuidRe = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export async function POST(req) {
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
    const text = String(b.text || '').trim();
    if (!uuidRe.test(messageId)) return fail(400, 'Unknown message.');
    if (!text || text.length > 500) return fail(400, 'Messages can be up to 500 characters.');

    const tbl = getCommunityTables(String(b.roomId || ''));
    const { data: existing, error: readError } = await sb.from(tbl.messages)
      .select('id,author_id,thread_id,parent_id,status,edited_at').eq('id', messageId).maybeSingle();
    if (readError) return fail(503, 'Could not load the message. Please try again.');
    if (!existing) return fail(404, 'Message not found.');
    if (existing.author_id !== user.id) return fail(403, 'You can only edit your own messages.');

    const [recent, recentFlags, parentResult] = await Promise.all([
      conversationHistory(sb, tbl.messages, existing.thread_id, user.id, messageId),
      recentModerationFlags(sb, user.id),
      existing.parent_id ? sb.from(tbl.messages).select('body,author_id').eq('id', existing.parent_id).eq('thread_id', existing.thread_id).maybeSingle() : null,
    ]);
    if (parentResult?.error) return fail(503, 'Could not check the original reply. Please try again.');
    const parent = parentResult?.data;
    const verdict = await moderate(text, parent?.body ? [...recent, { sender: parent.author_id === user.id ? 'current_sender' : 'other', text: parent.body }] : recent, String(b.roomId || 'Community'), recentFlags);
    if (verdict.failed || !['allow', 'block'].includes(verdict.v)) {
      return fail(503, 'Message checking is temporarily unavailable. Please try again.');
    }
    const { error: logError } = await sb.from('moderation_events').insert(moderationEvent(user.id, text, verdict));
    if (logError) return fail(503, 'Could not record the moderation result. Please try again.');
    if (verdict.v === 'block') return json({ ok: false, verdict: { v: 'block', c: verdict.c } });

    const edit = sb.from(tbl.messages).update({ body: text, edited_at: new Date().toISOString() })
      .eq('id', messageId).eq('author_id', user.id).eq('status', existing.status);
    const currentEdit = existing.edited_at ? edit.eq('edited_at', existing.edited_at) : edit.is('edited_at', null);
    const { data: saved, error } = await currentEdit.select('body,status,edited_at').maybeSingle();
    if (error) return fail(500, 'Could not update message.');
    if (!saved) return fail(409, 'This message changed while it was being checked. Reopen the editor and try again.');

    return json({ ok: true, ...saved, verdict: { v: 'allow', c: null } });
  } catch (e) {
    return fail(e.status || 500, e.status ? e.message : 'Something went wrong.');
  }
}
