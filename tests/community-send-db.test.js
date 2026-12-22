import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import api from '../api/[...route].js';

const migration = new URL('../supabase/migrations/20261222120000_batch_community_send.sql', import.meta.url);
const fixtureSchema = [
  'create role anon; create role authenticated; create role service_role bypassrls;',
  'create table sessions(id uuid primary key, user_id uuid not null, expires timestamptz not null);',
  'create function public.rigr_session_deadline(p_user uuid, p_session uuid) returns timestamptz',
  'language sql stable as $$ select expires from public.sessions where id = p_session and user_id = p_user $$;',
  'create table profiles(id uuid primary key, status text not null, alias_id uuid);',
  'create table authors(id uuid primary key references profiles, alias text not null);',
  'create table rooms(id text primary key);',
  'create table moderation_events (author_id uuid references profiles, verdict text, category text, masked_text text,',
  'original_text text, details jsonb, created_at timestamptz default now());',
  'create table post_log(user_id uuid not null references profiles, at timestamptz default now());',
  'create table blocks(blocker_id uuid, blocked_id uuid, primary key(blocker_id, blocked_id));',
  'create table thread_mutes(user_id uuid, thread_id uuid, primary key(user_id, thread_id));',
  'create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid references profiles,',
  'kind text, ref_id uuid, message_id uuid, text text);',
  'create table notification_outbox(notification_id uuid references notifications, user_id uuid references profiles,',
  'kind text, ref_id uuid, message_id uuid, text text);',
].join('\n');

async function communityFixture(db) {
  await db.exec(fixtureSchema);
  for (const [room, prefix] of [
    ['legacy', ''], ['general', 'community_general_'], ['delhi-ncr', 'community_delhi_ncr_'],
    ['breakdown-support', 'community_breakdown_support_'], ['excavator-technical', 'community_excavator_technical_'],
  ]) {
    const threads = prefix + 'threads';
    const messages = prefix + 'messages';
    await db.exec(
      "insert into rooms values ('" + room + "');" +
      'create table ' + threads + '(id uuid primary key default gen_random_uuid(), room_id text references rooms,' +
      'author_id uuid references profiles, title text, body text, kind text, status text, replies_locked boolean default false,' +
      'created_at timestamptz default now());' +
      'create table ' + messages + '(id uuid primary key default gen_random_uuid(), thread_id uuid references ' + threads +
      ' not null, parent_id uuid references ' + messages + ', author_id uuid references profiles not null, status text not null,' +
      'body text not null, tagged uuid[], created_at timestamptz default now());'
    );
  }
  await db.exec('grant all on all tables in schema public to service_role;');
  await db.exec(await readFile(migration, 'utf8'));
}

const allowedText = 'Check the hydraulic filter';
const blockedTexts = [
  ['fourty thousand', 'rates'], ['Taata pvt. ltd.', 'business'],
  ['Excavator available Adho Majra', 'location'], ['bc', 'abuse'],
];

test('batched community send commits safely in PostgreSQL and measures local HTTP responses', {
  skip: !process.env.RIGR_PGLITE_MODULE, timeout: 50000,
}, async t => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
  const db = new PGlite();
  t.after(() => db.close());
  await communityFixture(db);

  const authTokens = new Map();
  async function users(count) {
    const result = [];
    await db.transaction(async tx => {
      for (let i = 0; i < count; i++) {
        const id = randomUUID();
        const session = randomUUID();
        const token = 'e30.' + Buffer.from(JSON.stringify({ sub: id, session_id: session })).toString('base64url') + '.test';
        await tx.query("insert into profiles values ($1, 'approved', $2)", [id, randomUUID()]);
        await tx.query("insert into sessions values ($1,$2,now() + interval '1 hour')", [session, id]);
        authTokens.set(token, id);
        result.push({ id, session, token });
      }
    });
    return result;
  }
  const [owner, ...senders] = await users(84);
  const threadId = randomUUID();
  await db.query("insert into community_general_threads (id,room_id,author_id,title,status) values ($1,'general',$2,'Tools','ok')",
    [threadId, owner.id]);

  process.env.NODE_ENV = 'production';
  process.env.SUPABASE_URL = 'https://chat-db.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
  process.env.OPENAI_API_KEY = '';

  const upstream = globalThis.fetch;
  const operations = [];
  let beforeFinish;
  let networkDelay = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const endpoint = new URL(url);
    if (endpoint.hostname === '127.0.0.1') return upstream(url, init);
    assert.equal(endpoint.hostname, 'chat-db.invalid', 'local-policy messages must make no AI request');
    if (networkDelay) await new Promise(resolve => setTimeout(resolve, networkDelay));
    if (endpoint.pathname === '/auth/v1/user') {
      operations.push('auth');
      const token = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '');
      const id = authTokens.get(token);
      return id ? Response.json({ id }) : Response.json({ message: 'Invalid token' }, { status: 401 });
    }
    const p = JSON.parse(init.body);
    const context = endpoint.pathname.endsWith('/rigr_chat_send_context');
    assert.ok(context || endpoint.pathname.endsWith('/rigr_chat_finish_send'));
    operations.push(context ? 'checks' : 'finish');
    if (!context) await beforeFinish?.();
    const sql = context
      ? 'select public.rigr_chat_send_context($1,$2,$3::jsonb) as result'
      : 'select public.rigr_chat_finish_send($1,$2,$3::jsonb,$4::jsonb,$5,$6::jsonb) as result';
    const params = [p.p_user, p.p_session, JSON.stringify(p.p_input)];
    if (!context) params.push(JSON.stringify(p.p_context), p.p_text, JSON.stringify(p.p_event));
    try {
      const rows = await db.transaction(async tx => {
        await tx.exec('set local role service_role');
        return (await tx.query(sql, params)).rows;
      });
      return Response.json(rows[0].result);
    } catch (error) {
      t.diagnostic('PostgreSQL rejected a chat operation: ' + error.code + ' ' + error.message);
      return Response.json({ code: error.code, message: error.message }, { status: 400 });
    }
  });

  const server = createServer(api);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/post';
  const send = async (sender, text = allowedText, options = {}) => {
    const start = performance.now();
    const response = await fetch(endpoint, {
      method: 'POST', headers: { authorization: 'Bearer ' + sender.token, 'content-type': 'application/json' },
      body: JSON.stringify({ roomId: 'general', threadId, text, ...options }),
    });
    const body = await response.json();
    return { status: response.status, body, ms: performance.now() - start, timing: response.headers.get('server-timing') };
  };

  const times = { block: [], allow: [] };
  const summary = values => {
    values.sort((a, b) => a - b);
    return {
      samples: values.length,
      median: +values[Math.ceil(values.length / 2) - 1].toFixed(1),
      p95: +values[Math.ceil(values.length * .95) - 1].toFixed(1),
    };
  };
  for (let i = 0; i < 62; i++) {
    const [blocked, category] = blockedTexts[Math.floor(i / 2) % blockedTexts.length];
    const isBlock = i % 2 === 0;
    const result = await send(senders[i], isBlock ? blocked : allowedText, { verdict: 'allow', tagged: [randomUUID()] });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.deepEqual(operations.splice(0), ['auth', 'checks', 'finish']);
    if (isBlock) {
      assert.deepEqual(result.body, { ok: false, verdict: { v: 'block', c: category } });
      assert.match(result.timing, /audit;dur=/);
      if (i > 1) times.block.push(result.ms);
    } else {
      assert.equal(result.body.verdict.v, 'allow');
      assert.deepEqual(result.body.message.tagged, []);
      assert.match(result.timing, /save;dur=/);
      if (i > 1) times.allow.push(result.ms);
    }
  }
  t.diagnostic('Local HTTP + PostgreSQL elapsed milliseconds (Auth stub): ' + JSON.stringify({
    blocked: summary(times.block), allowed: summary(times.allow),
  }));
  const counts = async () => (await db.query(
    "select (select count(*) from community_general_messages)::int as messages," +
    "(select count(*) from moderation_events where verdict = 'block')::int as blocked," +
    "(select count(*) from post_log)::int as quota," +
    "(select count(*) from notification_outbox)::int as queued"
  )).rows[0];
  assert.deepEqual(await counts(), { messages: 31, blocked: 31, quota: 31, queued: 31 });
  assert.ok((await db.query('select bool_and(body = $1) as safe from community_general_messages', [allowedText])).rows[0].safe);

  // Deliberately simulated network delay, kept separate from measured loopback time.
  if (process.env.RIGR_TEST_CHAT_RTT) {
    networkDelay = Number(process.env.RIGR_TEST_CHAT_RTT);
    const simulated = { block: [], allow: [] };
    for (let i = 62; i < 68; i++) {
      const vote = i % 2 ? 'allow' : 'block';
      const result = await send(senders[i], vote === 'allow' ? allowedText : 'fourty thousand');
      assert.equal(result.body.verdict.v, vote, JSON.stringify(result.body));
      assert.deepEqual(operations.splice(0), ['auth', 'checks', 'finish']);
      simulated[vote].push(result.ms);
    }
    t.diagnostic('Simulated ' + networkDelay + ' ms per upstream call: ' + JSON.stringify({
      blocked: summary(simulated.block), allowed: summary(simulated.allow),
    }));
    networkDelay = 0;
  }

  await db.exec('set role authenticated;');
  try {
    await assert.rejects(db.query('select public.rigr_chat_send_context($1,$2,$3::jsonb)', [senders[68].id, senders[68].session, '{}']), { code: '42501' });
    await assert.rejects(db.query("select public.rigr_chat_finish_send($1,$2,'{}','{}','hi','{}')", [senders[68].id, senders[68].session]), { code: '42501' });
  } finally {
    await db.exec('reset role;');
  }
  assert.equal((await send({ token: 'unknown' })).status, 401);
  await db.query("update sessions set expires = now() - interval '1 hour' where id = $1", [senders[68].session]);
  assert.equal((await send(senders[68])).status, 401);
  await db.query("update profiles set status = 'suspended' where id = $1", [senders[69].id]);
  assert.equal((await send(senders[69])).status, 403);

  const beforeFailure = await counts();
  beforeFinish = async () => {
    beforeFinish = undefined;
    await db.query('update community_general_threads set replies_locked = true where id = $1', [threadId]);
  };
  assert.equal((await send(senders[70])).status, 403);
  assert.deepEqual(await counts(), beforeFailure);
  await db.query('update community_general_threads set replies_locked = false where id = $1', [threadId]);

  await db.exec("create function fail_chat_quota() returns trigger language plpgsql as $$ begin raise exception 'fixture rollback'; end $$;" +
    'create trigger fail_chat_quota before insert on post_log for each row execute function fail_chat_quota();');
  assert.equal((await send(senders[71])).status, 503);
  assert.deepEqual(await counts(), beforeFailure);
  await db.exec('drop trigger fail_chat_quota on post_log;');

  beforeFinish = async () => {
    beforeFinish = undefined;
    await db.query('insert into post_log(user_id) select $1::uuid from generate_series(1,150)', [senders[72].id]);
  };
  assert.equal((await send(senders[72])).status, 429);
  assert.equal((await counts()).messages, beforeFailure.messages);

  const parent = randomUUID();
  await db.query("insert into community_general_messages(id,thread_id,author_id,status,body) values ($1,$2,$3,'held','Check the pump')",
    [parent, threadId, senders[73].id]);
  const queued = (await counts()).queued;
  assert.equal((await send(senders[73], allowedText, { parentId: parent })).body.verdict.v, 'hold');
  assert.equal((await counts()).queued, queued);
  assert.equal((await send(senders[74], allowedText, { parentId: parent })).status, 400);

  const firstChannel = await send(senders[75], allowedText, { threadId: null, channel: 'Jcb' });
  assert.equal(firstChannel.status, 200, JSON.stringify(firstChannel.body));
  const existingChannel = await send(senders[76], allowedText, { threadId: null, channel: 'Jcb' });
  assert.equal(existingChannel.body.threadId, firstChannel.body.threadId);
  assert.equal((await db.query("select count(*)::int as n from community_general_threads where title = 'Jcb'")).rows[0].n, 1);

  const newPost = await send(senders[77], allowedText, { roomId: 'legacy', threadId: null, title: 'Hydraulic troubleshooting' });
  assert.equal(newPost.status, 200, JSON.stringify(newPost.body));
  assert.ok((await db.query('select id from threads where id = $1', [newPost.body.id])).rows.length);

  // The same text is harmless in isolation and a blocked quote after the
  // question changes. The first verdict must never be used to publish it.
  const editedParent = randomUUID();
  await db.query("insert into community_general_messages(id,thread_id,author_id,status,body) values ($1,$2,$3,'ok','How many washers are left?')",
    [editedParent, threadId, owner.id]);
  beforeFinish = async () => {
    beforeFinish = undefined;
    await db.query("update community_general_messages set body = 'What is the price?' where id = $1", [editedParent]);
  };
  operations.length = 0;
  const changed = await send(senders[78], 'for', { parentId: editedParent });
  assert.deepEqual(changed.body, { ok: false, verdict: { v: 'block', c: 'rates' } });
  assert.deepEqual(operations, ['auth', 'checks', 'finish', 'finish']);
  assert.equal((await db.query("select count(*)::int as n from community_general_messages where body = 'for'")).rows[0].n, 0);

  await db.query("insert into authors values ($1, 'Mechanic')", [owner.id]);
  await db.query('insert into thread_mutes values ($1,$2)', [owner.id, threadId]);
  const mutedQueue = (await counts()).queued;
  const mentioned = await send(senders[79], '@Mechanic check the oil');
  assert.deepEqual(mentioned.body.message.tagged, [owner.id]);
  assert.equal((await counts()).queued, mutedQueue);
  await db.query('insert into blocks values ($1,$2)', [owner.id, senders[80].id]);
  const blockedMention = await send(senders[80], '@Mechanic check the oil');
  assert.deepEqual(blockedMention.body.message.tagged, []);
  assert.equal((await counts()).queued, mutedQueue);
});
