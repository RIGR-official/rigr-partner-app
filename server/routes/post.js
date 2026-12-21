// Only this server route can publish a community post. The database RPCs
// accept a moderation verdict only from the service role.
import { createHash } from 'node:crypto';
import { json, readJson, sbAdmin, throttle, verifiedCaller } from '../_lib.js';
import { moderate, moderationEvent } from '../_moderation.js';
import { MACHINE_CHANNELS } from '../../shared/communityTables.js';

const uuidRe = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const COMMUNITY_LABELS = {
  general: 'Technical',
  'delhi-ncr': 'Delhi/NCR',
  'breakdown-support': 'Gyan Center',
  'excavator-technical': 'Excavator / Poclain',
};
const errors = {
  session: [401, 'Please log in.'],
  account: [403, 'Your account is not active yet.'],
  quota: [429, "You have reached today's message limit."],
  room: [400, 'Unknown room.'],
  thread: [400, 'This post is not available.'],
  locked: [403, 'Replies are locked.'],
  parent: [400, 'That message is not available.'],
  chain: [400, 'That reply chain is not available.'],
  depth: [400, 'Replies can go up to 3 levels.'],
  mentions: [400, 'You can tag up to 3 people.'],
  changed: [409, 'This chat changed while your message was being checked. Please try again.'],
};

export async function POST(req) {
  const started = performance.now();
  const timings = [];
  const measure = async (name, run) => {
    const begin = performance.now();
    try {
      return await run();
    } finally {
      timings.push(name + ';dur=' + (performance.now() - begin).toFixed(2));
    }
  };
  const respond = (body, status = 200) => {
    const timing = [...timings, 'total;dur=' + (performance.now() - started).toFixed(2)].join(', ');
    if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
      console.info('Chat request timing', { verdict: body.verdict?.v, status, timing });
    }
    return json(body, status, { 'server-timing': timing });
  };
  const fail = (status, error) => respond({ error }, status);
  const databaseFailure = (operation, error) => {
    console.error('Community database operation failed', { operation, code: error?.code });
    return fail(503, error?.code === 'PGRST202'
      ? 'Chat storage is not ready. Apply the community send migration in Supabase.'
      : 'Could not complete chat storage. Please try again.');
  };
  const reject = code => fail(...(errors[code] || [503, 'Could not check the chat. Please try again.']));

  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const caller = await verifiedCaller(req, { reportBackendErrors: true, measure });
    if (!caller) return reject('session');
    const { user, sessionId } = caller;
    const b = await readJson(req, 6000);
    const room = typeof b.roomId === 'string' ? b.roomId : '';
    const text = String(b.text || '').trim();
    const title = String(b.title || '').trim();
    const channel = b.channel;
    if (!text || text.length > 500) return fail(400, 'Messages can be up to 500 characters.');
    if (b.title !== undefined && b.title !== '' && (!title || title.length > 25)) return fail(400, 'Titles can be up to 25 characters.');
    if (title && (b.threadId || b.parentId)) return fail(400, 'Replies cannot create a new post.');
    if (channel !== undefined && (room !== 'general' || !MACHINE_CHANNELS.includes(channel) || title || b.threadId || b.parentId)) return fail(400, 'Unknown channel.');
    if (room === 'general' && MACHINE_CHANNELS.includes(title) && text === title + ' discussion') {
      return fail(409, 'Refresh the app before opening this machine chat.');
    }
    if (!channel && !title && (typeof b.threadId !== 'string' || !uuidRe.test(b.threadId))) return fail(400, 'Unknown post.');
    if (b.parentId && (typeof b.parentId !== 'string' || !uuidRe.test(b.parentId))) return fail(400, 'Unknown reply target.');
    if (!throttle('post:' + user.id, 1, 2500)) return fail(429, 'Please wait a moment between messages.');

    const names = [...new Set([...text.matchAll(/@([\p{L}\p{N}_]+)/gu)].map(m => m[1].toLowerCase()))];
    const input = {
      room, title, channel: channel ?? null,
      thread: b.threadId || null, parent: b.parentId || null, names,
      channelId: channel ? createHash('sha256').update('rigr-channel:' + room + ':' + channel).digest('hex').slice(0, 32) : null,
    };
    const args = { p_user: user.id, p_session: sessionId, p_input: input };
    const sb = sbAdmin();
    const { data: preflight, error } = await measure('checks', () => sb.rpc('rigr_chat_send_context', args));
    if (error || !preflight) return databaseFailure('checks', error);
    if (preflight.error) return reject(preflight.error);

    let context = preflight;
    const message = title ? title + '\n' + text : text;
    for (let attempt = 0; attempt < 2; attempt++) {
      const label = COMMUNITY_LABELS[context.room] || 'Community';
      const verdict = await measure('moderation', () => moderate(message, context.recent, label, context.flags, measure));
      if (verdict.failed || !['allow', 'block', 'hold'].includes(verdict.v)) {
        return fail(503, 'Message checking is temporarily unavailable. Please try again.');
      }
      const { data: saved, error: saveError } = await measure(verdict.v === 'block' ? 'audit' : 'save', () =>
        sb.rpc('rigr_chat_finish_send', {
          ...args, p_context: context, p_text: text, p_event: moderationEvent(user.id, message, verdict),
        }));
      if (saveError || !saved) return databaseFailure('save', saveError);
      if (saved.error === 'changed' && saved.context && attempt === 0) {
        context = saved.context;
        continue;
      }
      if (saved.error) return reject(saved.error);
      if (verdict.v === 'block') return respond({ ok: false, verdict: { v: 'block', c: verdict.c } });
      return respond({
        ok: true, id: saved.id, ...(channel ? { threadId: saved.thread_id } : {}),
        ...(saved.message ? { message: saved.message } : {}),
        verdict: { v: saved.status === 'held' ? 'hold' : verdict.v, c: verdict.c },
      });
    }
    return reject('changed');
  } catch (error) {
    console.error('Community post handler failed', { name: error?.name, code: error?.code, status: error?.status });
    return fail(error.status || 500, error.status ? error.message : 'Chat could not be completed. Please try again.');
  }
}
