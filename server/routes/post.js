// The ONLY way a thread or message is created. Moderation runs first; the browser can never insert directly.
import { authed, fail, json, notifyUser, readJson, sbAdmin, throttle } from '../_lib.js';
import { maskText, moderate } from '../_moderation.js';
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
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!ctx) return fail(401, 'Please log in.');
    const { profile, user } = ctx;
    if (profile.status !== 'approved' || !profile.alias_id) return fail(403, 'Your account is not active yet.');
    if (profile.muted_until && new Date(profile.muted_until) > new Date()) return fail(403, 'You are muted for a while because of the community rules.');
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
    // Start these independent reads together while resolving the destination below.
    const postLimitPromise = Promise.resolve(sb.from('post_log').select('*', { count: 'exact', head: true }).eq('user_id', user.id).gte('at', since));
    const recentMessagesPromise = Promise.resolve(sb.from(tbl.messages).select('body').eq('author_id', user.id).order('created_at', { ascending: false }).limit(20));

    // Resolve the destination room or the specific thread being replied to.
    let thread = null; let parent = null; let room = null;
    let heldAncestor = false;
    if (channel) {
      room = b.roomId;
      const { data, error } = await sb.from(tbl.threads).select('id, author_id, replies_locked').eq('room_id', room).eq('title', channel).eq('status', 'ok').order('created_at').limit(1).maybeSingle();
      if (error) return fail(500, 'Could not open the chat.');
      if (data?.replies_locked) return fail(403, 'Replies are locked.');
      thread = data;
    } else if (title) {
      const { data } = await sb.from('rooms').select('id').eq('id', String(b.roomId || '')).maybeSingle();
      if (!data) return fail(400, 'Unknown room.');
      room = data.id;
    } else {
      if (!uuidRe.test(String(b.threadId || ''))) return fail(400, 'Unknown post.');
      const { data } = await sb.from(tbl.threads).select('*').eq('id', b.threadId).maybeSingle();
      if (!data || data.status !== 'ok' || (b.roomId && b.roomId !== data.room_id)) return fail(400, 'This post is not available.');
      if (data.replies_locked) return fail(403, 'Replies are locked.');
      thread = data;
      if (b.parentId) {
        if (!uuidRe.test(String(b.parentId))) return fail(400, 'Unknown reply target.');
        const { data: p } = await sb.from(tbl.messages).select('id, thread_id, parent_id, author_id, status').eq('id', b.parentId).maybeSingle();
        if (!p || p.thread_id !== thread.id || (p.status !== 'ok' && !(p.status === 'held' && p.author_id === user.id))) return fail(400, 'That message is not available.');
        let depth = 0; let cur = p;
        heldAncestor = p.status === 'held';
        while (cur.parent_id && depth < 5) {
          depth++;
          const { data: ancestor, error } = await sb.from(tbl.messages).select('id, parent_id, status').eq('id', cur.parent_id).eq('thread_id', thread.id).maybeSingle();
          if (error || !ancestor) return fail(400, 'That reply chain is not available.');
          heldAncestor ||= ancestor.status === 'held';
          cur = ancestor;
        }
        if (depth >= 3) return fail(400, 'Replies can go up to 3 levels.');
        parent = p;
      }
    }

    const { count, error: logReadError } = await postLimitPromise;
    if (logReadError) {
      console.error('Community post limit lookup failed', { code: logReadError.code, message: logReadError.message });
      return fail(503, 'Chat storage is not ready. Check the post_log table in Supabase.');
    }
    if ((count || 0) >= DAILY_CAP) return fail(429, 'You have reached today\'s message limit.');

    // tags: parsed from the text on the server (never trusted from the browser). Max 3 manual; auto-tag of the replied-to author is extra.
    const names = [...new Set([...text.matchAll(/@([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase()))];
    const authorsQuery = names.length ? sb.from('authors').select('id, alias') : Promise.resolve({ data: [] });
    const [{ data: auth }, { data: mine }] = await Promise.all([authorsQuery, recentMessagesPromise]);
    let manual = [];
    if (names.length) {
      manual = (auth || []).filter((a) => names.includes(a.alias.toLowerCase()) && a.id !== user.id).map((a) => a.id);
    }
    if (manual.length > 3) return fail(400, 'You can tag up to 3 people.');
    if (manual.length) {
      const { data: blockedMe } = await sb.from('blocks').select('blocker_id').eq('blocked_id', user.id).in('blocker_id', manual);
      const set = new Set((blockedMe || []).map((x) => x.blocker_id));
      manual = manual.filter((id) => !set.has(id)); // a blocked alias cannot tag the person who blocked them
    }
    const auto = parent && parent.author_id !== user.id ? [parent.author_id] : [];
    const tagged = [...new Set([...auto, ...manual])];

    // moderation
    const communityId = room || thread?.room_id || String(b.roomId || '');
    const communityLabel = COMMUNITY_LABELS[communityId] || 'Community';
    const verdict = await moderate(title ? `${title}\n${text}` : text, (mine || []).map((m) => m.body).reverse(), `Community section: ${communityLabel}. General city/region discussion is allowed here; exact personal locations are not.`);
    const { error: moderationLogError } = await sb.from('moderation_events').insert({ author_id: user.id, masked_text: verdict.v === 'allow' ? null : maskText(text), verdict: verdict.v, category: verdict.c });
    if (moderationLogError) {
      console.error('Community moderation event write failed', { code: moderationLogError.code, message: moderationLogError.message });
      return fail(503, 'Chat moderation storage is not ready. Check the moderation_events table in Supabase.');
    }
    if (verdict.v === 'block') {
      if (verdict.c === 'abuse' || verdict.c === 'sexual') {
        const strikes = (profile.strikes || 0) + 1;
        const patch = { strikes };
        if (strikes >= 2) patch.muted_until = new Date(Date.now() + 24 * 3600e3).toISOString();
        await sb.from('profiles').update(patch).eq('id', user.id);
        if (strikes === 1) await notifyUser(user.id, 'A reminder about the community rules.', 'warning');
        if (strikes === 2) await notifyUser(user.id, 'You are muted for 24 hours for breaking the community rules.', 'warning');
        if (strikes >= 3) await sb.from('audit_log').insert({ actor_id: null, action: 'needs_review', target: user.id });
      }
      return json({ ok: false, verdict: { v: 'block', c: verdict.c } });
    }
    const status = verdict.v === 'hold' || heldAncestor ? 'held' : 'ok';

    if (channel && !thread) {
      // A stable primary key makes simultaneous first sends share one channel.
      const channelId = createHash('sha256').update(`rigr-channel:${room}:${channel}`).digest('hex').slice(0, 32);
      const { error } = await sb.from(tbl.threads).upsert({ id: channelId, room_id: room, title: channel, body: `${channel} discussion`, kind: 'post', status: 'ok' }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) {
        console.error('Community channel creation failed', { table: tbl.threads, code: error.code, message: error.message });
        return fail(503, 'Could not open this chat. Check that the community tables are installed in Supabase.');
      }
      const { data } = await sb.from(tbl.threads).select('id, author_id, replies_locked').eq('id', channelId).eq('status', 'ok').maybeSingle();
      if (!data || data.replies_locked) return fail(403, 'Replies are locked or this chat is unavailable.');
      thread = data;
    }

    let id;
    if (title) {
      const { data, error } = await sb.from(tbl.threads).insert({ room_id: room, author_id: user.id, title, body: text, kind: 'post', status }).select('id').single();
      if (error) {
        console.error('Community thread insert failed', { table: tbl.threads, code: error.code, message: error.message });
        return fail(503, 'Could not save the post. Check the community database tables in Supabase.');
      }
      id = data.id;
    } else {
      const { data, error } = await sb.from(tbl.messages).insert({ thread_id: thread.id, parent_id: parent?.id || null, author_id: user.id, body: text, status, tagged }).select('id').single();
      if (error) {
        console.error('Community message insert failed', { table: tbl.messages, code: error.code, message: error.message });
        return fail(503, 'Could not save the message. Check the community database tables in Supabase.');
      }
      id = data.id;
    }
    const { error: logWriteError } = await sb.from('post_log').insert({ user_id: user.id });
    if (logWriteError) {
      console.error('Community post limit write failed', { code: logWriteError.code, message: logWriteError.message });
      return fail(503, 'Chat message saved, but the message limit could not be recorded. Check the post_log table in Supabase.');
    }

    if (status === 'ok' && thread) {
      const want = new Set([...tagged, thread.author_id, parent?.author_id].filter((x) => x && x !== user.id));
      const ids = [...want];
      const [{ data: blockers }, { data: muted }] = await Promise.all([
        sb.from('blocks').select('blocker_id').eq('blocked_id', user.id).in('blocker_id', ids),
        sb.from('thread_mutes').select('user_id').eq('thread_id', thread.id).in('user_id', ids),
      ]);
      const skip = new Set([...(blockers || []).map((x) => x.blocker_id), ...(muted || []).map((x) => x.user_id)]);
      await Promise.all(ids.filter((u) => !skip.has(u)).map((u) => notifyUser(u, tagged.includes(u) && u !== thread.author_id ? 'You were mentioned in a post.' : 'New reply to your post.', 'reply', thread.id)));
    }
    return json({ ok: true, id, ...(channel ? { threadId: thread.id } : {}), verdict: { v: status === 'held' ? 'hold' : verdict.v, c: verdict.c } });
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
