// The ONLY way a thread or message is created. Moderation runs first; the browser can never insert directly.
import { authed, json, notifyUser, readJson, sbAdmin, throttle } from '../_lib.js';
import { conversationHistory, moderate, moderationEvent, recentModerationFlags } from '../_moderation.js';
import { createHash } from 'node:crypto';
import { getCommunityTables, MACHINE_CHANNELS } from '../../shared/communityTables.js';

const DAILY_CAP = 150;
const uuidRe = /^[0-9a-f-]{36}$/i;
const COMMUNITY_LABELS = {
  general: 'Technical',
  'delhi-ncr': 'Delhi/NCR',
  'breakdown-support': 'Gyan Center',
  'excavator-technical': 'Excavator / Poclain',
};

export async function POST(req) {
  const started = performance.now();
  let stageStarted = started;
  const timings = [];
  const details = [];
  const mark = (name) => {
    const now = performance.now();
    timings.push(`${name};dur=${(now - stageStarted).toFixed(2)}`);
    stageStarted = now;
  };
  const measure = async (name, run) => {
    const start = performance.now();
    try {
      return await run();
    } finally {
      details.push(`${name};dur=${(performance.now() - start).toFixed(2)}`);
    }
  };
  // Durations only: never expose message text, user IDs, tokens or DB details.
  const measuredJson = (body, status = 200) => {
    const timing = [...timings, `total;dur=${(performance.now() - started).toFixed(2)}`, ...details].join(', ');
    if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
      console.info('Chat request timing', { verdict: body.verdict?.v, status, timing });
    }
    return json(body, status, { 'server-timing': timing });
  };
  const fail = (status, error) => measuredJson({ error }, status);
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { measure });
    mark('auth');
    if (!ctx) return fail(401, 'Please log in.');
    const { profile, user } = ctx;
    if (profile.status !== 'approved' || !profile.alias_id) return fail(403, 'Your account is not active yet.');
    const sb = sbAdmin();

    const b = await readJson(req, 6000);
    const tbl = getCommunityTables(String(b.roomId || ''));
    const text = String(b.text || '').trim();
    const title = String(b.title || '').trim();
    const channel = b.channel;
    if (!text || text.length > 500) return fail(400, 'Messages can be up to 500 characters.');
    if (b.title !== undefined && b.title !== '' && (!title || title.length > 25)) return fail(400, 'Titles can be up to 25 characters.');
    if (title && (b.threadId || b.parentId)) return fail(400, 'Replies cannot create a new post.');
    if (channel !== undefined && (b.roomId !== 'general' || !MACHINE_CHANNELS.includes(channel) || title || b.threadId || b.parentId)) return fail(400, 'Unknown channel.');
    if (b.roomId === 'general' && MACHINE_CHANNELS.includes(title) && text === `${title} discussion`) {
      return fail(409, 'Refresh the app before opening this machine chat.');
    }

    // about one message per 3 seconds, and a daily cap
    if (!throttle(`post:${user.id}`, 1, 2500)) return fail(429, 'Please wait a moment between messages.');
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    if (!channel && !title && (typeof b.threadId !== 'string' || !uuidRe.test(b.threadId))) return fail(400, 'Unknown post.');
    if (b.parentId && (typeof b.parentId !== 'string' || !uuidRe.test(b.parentId))) return fail(400, 'Unknown reply target.');

    // Parse mentions here, never from the client's tagged array. The character
    // allowlist also excludes PostgREST operators. Recheck exact aliases below.
    const names = [...new Set([...text.matchAll(/@([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase()))];
    const destination = channel
      ? sb.from(tbl.threads).select('id, author_id, replies_locked').eq('room_id', b.roomId).eq('title', channel).eq('status', 'ok').order('created_at').limit(1).maybeSingle()
      : title
        ? sb.from('rooms').select('id').eq('id', String(b.roomId || '')).maybeSingle()
        : sb.from(tbl.threads).select('id,room_id,author_id,replies_locked,status').eq('id', b.threadId).maybeSingle();
    // No provider call or write until the destination, limits and reply chain
    // are validated. Only channel lookups need the destination to read history.
    const [limit, target, parentResult, authors, history, recentFlags] = await Promise.all([
      measure('check_quota', () => sb.from('post_log').select('*', { count: 'exact', head: true }).eq('user_id', user.id).gte('at', since)),
      measure('check_target', () => destination),
      b.parentId ? measure('check_parent', () => sb.from(tbl.messages).select('id, thread_id, parent_id, author_id, status, body').eq('id', b.parentId).maybeSingle()) : null,
      names.length ? measure('check_aliases', () => sb.from('authors').select('id, alias').or(names.map((name) => `alias.ilike.${name}`).join(','))) : { data: [] },
      b.threadId ? measure('check_history', () => conversationHistory(sb, tbl.messages, b.threadId, user.id)) : [],
      measure('check_flags', () => recentModerationFlags(sb, user.id)),
    ]);
    if (limit.error || limit.count == null) {
      console.error('Community post limit lookup failed', { code: limit.error?.code });
      return fail(503, 'Chat storage is not ready. Check the post_log table in Supabase.');
    }
    if (limit.count >= DAILY_CAP) return fail(429, 'You have reached today\'s message limit.');

    // Resolve the destination room or the specific thread being replied to.
    const { data, error } = target;
    let thread = null; let parent = null; let room = null;
    let heldAncestor = false;
    if (channel) {
      room = b.roomId;
      if (error) return fail(500, 'Could not open the chat.');
      if (data?.replies_locked) return fail(403, 'Replies are locked.');
      thread = data;
    } else if (title) {
      if (error || !data) return fail(400, 'Unknown room.');
      room = data.id;
    } else {
      if (error || !data || data.status !== 'ok' || (b.roomId && b.roomId !== data.room_id)) return fail(400, 'This post is not available.');
      if (data.replies_locked) return fail(403, 'Replies are locked.');
      thread = data;
      if (b.parentId) {
        const p = parentResult.data;
        if (parentResult.error || !p || p.thread_id !== thread.id || (p.status !== 'ok' && !(p.status === 'held' && p.author_id === user.id))) return fail(400, 'That message is not available.');
        let depth = 0; let cur = p;
        heldAncestor = p.status === 'held';
        while (cur.parent_id && depth < 3) {
          depth++;
          const { data: ancestor, error } = await measure(`check_ancestor_${depth}`, () => sb.from(tbl.messages).select('id, parent_id, status').eq('id', cur.parent_id).eq('thread_id', thread.id).maybeSingle());
          if (error || !ancestor) return fail(400, 'That reply chain is not available.');
          heldAncestor ||= ancestor.status === 'held';
          cur = ancestor;
        }
        if (depth >= 3) return fail(400, 'Replies can go up to 3 levels.');
        parent = p;
      }
    }

    if (authors.error) return fail(503, 'Could not check mentions. Please try again.');
    const mentions = authors.data.filter((a) => names.includes(a.alias.toLowerCase()) && a.id !== user.id).map((a) => a.id);
    if (mentions.length > 3) return fail(400, 'You can tag up to 3 people.');

    // moderation
    const communityId = room || thread?.room_id || String(b.roomId || '');
    const communityLabel = COMMUNITY_LABELS[communityId] || 'Community';
    const message = title ? `${title}\n${text}` : text;
    const recent = channel && thread ? await measure('check_history', () => conversationHistory(sb, tbl.messages, thread.id, user.id)) : history;
    const context = parent?.body ? [...recent, { sender: parent.author_id === user.id ? 'current_sender' : 'other', text: parent.body }] : recent;
    mark('checks');
    const [verdict, blocks] = await Promise.all([
      measure('moderation_policy', () => moderate(message, context, communityLabel, recentFlags, measure)),
      mentions.length ? measure('check_mention_blocks', () => sb.from('blocks').select('blocker_id').eq('blocked_id', user.id).in('blocker_id', mentions)) : { data: [] },
    ]);
    mark('moderation');
    if (verdict.failed) return fail(503, 'Message checking is temporarily unavailable. Please try again.');
    const { error: moderationLogError } = await sb.from('moderation_events').insert(moderationEvent(user.id, message, verdict));
    mark('audit');
    if (moderationLogError) {
      console.error('Community moderation event write failed', { code: moderationLogError.code, message: moderationLogError.message });
      return fail(503, 'Chat moderation storage is not ready. Check the moderation_events table in Supabase.');
    }
    if (verdict.v === 'block') {
      return measuredJson({ ok: false, verdict: { v: 'block', c: verdict.c } });
    }
    if (blocks.error) return fail(503, 'Could not check mentions. Please try again.');
    const blockedMe = new Set(blocks.data.map((x) => x.blocker_id));
    const manual = mentions.filter((id) => !blockedMe.has(id));
    const auto = parent && parent.author_id !== user.id ? [parent.author_id] : [];
    const tagged = [...new Set([...auto, ...manual])];
    const status = verdict.v === 'hold' || heldAncestor ? 'held' : 'ok';

    if (channel && !thread) {
      // A stable primary key makes simultaneous first sends share one channel.
      const channelId = createHash('sha256').update(`rigr-channel:${room}:${channel}`).digest('hex').slice(0, 32);
      const { error } = await measure('channel_create', () => sb.from(tbl.threads).upsert({ id: channelId, room_id: room, title: channel, body: `${channel} discussion`, kind: 'post', status: 'ok' }, { onConflict: 'id', ignoreDuplicates: true }));
      if (error) {
        console.error('Community channel creation failed', { table: tbl.threads, code: error.code, message: error.message });
        return fail(503, 'Could not open this chat. Check that the community tables are installed in Supabase.');
      }
      const { data } = await measure('channel_confirm', () => sb.from(tbl.threads).select('id, author_id, replies_locked').eq('id', channelId).eq('status', 'ok').maybeSingle());
      if (!data || data.replies_locked) return fail(403, 'Replies are locked or this chat is unavailable.');
      thread = data;
    }

    let id;
    let savedMessage = null;
    let messageWrite;
    if (title) {
      messageWrite = sb.from(tbl.threads).insert({ room_id: room, author_id: user.id, title, body: text, kind: 'post', status }).select('id').single();
    } else {
      messageWrite = sb.from(tbl.messages)
        .insert({ thread_id: thread.id, parent_id: parent?.id || null, author_id: user.id, body: text, status, tagged })
        .select('id,thread_id,parent_id,author_id,body,status,tagged,edited_at,created_at,helpful_count,solved')
        .single();
    }
    // All authorization, moderation and its audit have succeeded. These two
    // durable writes are independent: overlap their network waits and await
    // both before returning. A failed message write may conservatively consume
    // one quota slot; never omit a quota write to make sending faster.
    const [saved, limitWrite] = await Promise.all([
      measure('save_message', () => messageWrite),
      measure('save_quota', () => sb.from('post_log').insert({ user_id: user.id })),
    ]);
    if (title) {
      const { data, error } = saved;
      if (error) {
        console.error('Community thread insert failed', { table: tbl.threads, code: error.code, message: error.message });
        return fail(503, 'Could not save the post. Check the community database tables in Supabase.');
      }
      id = data.id;
    } else {
      const { data, error } = saved;
      if (error) {
        console.error('Community message insert failed', { table: tbl.messages, code: error.code, message: error.message });
        return fail(503, 'Could not save the message. Check the community database tables in Supabase.');
      }
      id = data.id;
      savedMessage = data;
    }
    // The rate-limit write and notification work do not depend on each other.
    mark('save');
    // Start both after the message is durable instead of making them another
    // serial pair of network round trips on the send critical path.

    const ids = [...new Set([...tagged, !title && thread?.author_id, parent?.author_id].filter((x) => x && x !== user.id))];
    let notificationPromise = Promise.resolve();
    if (status === 'ok' && ids.length) {
      notificationPromise = (async () => {
        const targetThreadId = title ? id : thread.id;
        const [{ data: blockers, error: blockError }, { data: muted, error: muteError }] = await Promise.all([
          sb.from('blocks').select('blocker_id').eq('blocked_id', user.id).in('blocker_id', ids),
          sb.from('thread_mutes').select('user_id').eq('thread_id', targetThreadId).in('user_id', ids),
        ]);
        if (blockError || muteError) return;
        const skip = new Set([...(blockers || []).map((x) => x.blocker_id), ...(muted || []).map((x) => x.user_id)]);
        await Promise.allSettled(ids.filter((u) => !skip.has(u)).map((u) => {
          const mention = manual.includes(u);
          return notifyUser(u, mention ? 'You were mentioned in a post.' : 'Someone replied to your chat.',
            mention ? 'mention' : 'reply', targetThreadId, null, { push: false, queuePush: true, messageId: id });
        }));
      })();
    }
    // The message is already durable at this point. Keep the rate-limit write
    // on the response path, but do not make the sender wait for optional
    // mention/reply notification fan-out (which can involve several users and
    // push-queue writes). This preserves moderation and abuse controls while
    // making the chat response return as soon as the post is safely recorded.
    void notificationPromise.catch((error) => {
      console.error('Community notification fan-out failed', { name: error?.name, message: error?.message });
    });
    const { error: logWriteError } = limitWrite;
    mark('rate_log');
    if (logWriteError) {
      console.error('Community post limit write failed', { code: logWriteError.code, message: logWriteError.message });
      return fail(503, 'Chat message saved, but the message limit could not be recorded. Check the post_log table in Supabase.');
    }
    return measuredJson({ ok: true, id, ...(channel ? { threadId: thread.id } : {}), ...(savedMessage ? { message: savedMessage } : {}), verdict: { v: status === 'held' ? 'hold' : verdict.v, c: verdict.c } });
  } catch (e) {
    console.error('Community post handler failed', {
      name: e?.name,
      message: e?.message,
      code: e?.code,
      status: e?.status,
    });
    return fail(e.status || 500, e.status ? e.message : 'Chat could not be completed. Check the Vercel Function logs for “Community post handler failed”.');
  }
}
