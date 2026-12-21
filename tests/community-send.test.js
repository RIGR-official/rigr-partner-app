import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import test from 'node:test';
import { moderate } from '../server/_moderation.js';
import { POST } from '../server/routes/post.js';

const threadId = randomUUID();
const parentId = randomUUID();
const messageId = randomUUID();
const other = randomUUID();
const unavailable = () => new Response(null, { status: 403 });
const modelResult = (content) => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }],
});

function services(t, options = {}) {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  process.env.OPENAI_API_KEY = 'test-key';
  const user = randomUUID();
  const claims = Buffer.from(JSON.stringify({ sub: user, session_id: randomUUID() })).toString('base64url');
  const events = [];
  const notifications = [];
  const writes = [];
  const audit = [];
  const unknown = [];
  t.after(() => assert.deepEqual(unknown, []));
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const { pathname } = new URL(input);
    switch (pathname) {
      case '/auth/v1/user':
        events.push('auth');
        return Response.json({ id: user });
      case '/rest/v1/rpc/rigr_chat_send_context': {
        events.push('checks');
        await options.threadGate;
        const { p_input: target } = JSON.parse(init.body);
        if (options.locked) return Response.json({ error: 'locked' });
        if (options.limit >= 150) return Response.json({ error: 'quota' });
        const parent = target.parent ? { author_id: other, status: 'ok', thread_id: threadId, ...options.parent } : null;
        if (parent && (parent.thread_id !== threadId || parent.status === 'held' && parent.author_id !== user)) {
          return Response.json({ error: 'parent' });
        }
        if (parent?.parent_id) return Response.json({ error: 'depth' });
        return Response.json({
          room: 'general', thread: { id: threadId, author_id: user }, flags: 0,
          recent: [{ sender: 'other', text: 'Equipment issue' },
            ...(parent?.body ? [{ sender: parent.author_id === user ? 'current_sender' : 'other', text: parent.body }] : [])],
          parent_author: parent?.author_id,
          held: parent?.status === 'held',
          tagged: !options.blocked && target.names.includes('mechanic') ? [other] : [],
        });
      }
      case '/rest/v1/rpc/rigr_chat_finish_send': {
        events.push('finish');
        await options.finishGate;
        const { p_input: target, p_context: context, p_text: text, p_event: event } = JSON.parse(init.body);
        if (options.finishError) return Response.json({ error: options.finishError });
        if (options.changed && events.filter(value => value === 'finish').length === 1 && event.verdict !== 'block') {
          return Response.json({ error: 'changed', context: { ...context, recent: [{ sender: 'other', text: options.changed }] } });
        }
        if (options.auditFailure) return unavailable();
        audit.push(event);
        if (event.verdict === 'block') return Response.json({ blocked: true });
        const status = context.held || event.verdict === 'hold' ? 'held' : 'ok';
        const tagged = [...new Set([context.parent_author !== user && context.parent_author, ...context.tagged].filter(Boolean))];
        const message = { id: messageId, thread_id: threadId, parent_id: target.parent, body: text, status, tagged };
        writes.push(message);
        if (status === 'ok' && !options.muted && !options.blocked && tagged.length) {
          notifications.push({ message_id: messageId, user_id: other });
        }
        return Response.json({ id: messageId, thread_id: threadId, status, message });
      }
      case '/rest/v1/rpc/increment_usage_counter': return Response.json(true);
      case '/v1/moderations':
        events.push('model');
        await (options.dedicatedGate ?? options.modelGate);
        return options.offline ? unavailable() : Response.json({ results: [{ flagged: !!options.flagged, categories: { harassment: !!options.flagged } }] });
      case '/v1/chat/completions':
        events.push('fallback');
        if (options.customResponse) return options.customResponse(init.signal);
        await options.modelGate;
        if (options.offline) return unavailable();
        return modelResult({ status: 'SAFE', violation_type: [], severity: 'none', show_warning_button: false, reason: '', warning_message: '', suggestion: '' });
      default:
        unknown.push(pathname);
        return unavailable();
    }
  });
  const send = (data = {}) => POST(new Request('https://rigr.invalid/api/post', {
    method: 'POST', headers: { authorization: `Bearer e30.${claims}.signature`, 'content-type': 'application/json' },
    body: JSON.stringify({ threadId, roomId: 'general', text: 'Check the hydraulic filter', ...data }),
  }));
  return { user, send, events, writes, audit, notifications };
}

test('a price answer to an older parent is blocked even when recent messages are harmless', async (t) => {
  const { send, writes, notifications, audit, events } = services(t, { parent: { body: 'I want to know your equipment value' } });
  const response = await send({ text: '@Mechanic 30000', parentId });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).verdict.v, 'block');
  assert.equal(writes.length, 0);
  assert.equal(notifications.length, 0);
  assert.equal(audit[0].category, 'rates');
  assert.ok(!events.includes('model'));
});

test('reply waits for the batched checks and moderation before committing or notifying', async (t) => {
  const thread = Promise.withResolvers();
  const model = Promise.withResolvers();
  const commit = Promise.withResolvers();
  const { send, events, writes, notifications } = services(t, {
    threadGate: thread.promise, modelGate: model.promise, finishGate: commit.promise,
  });
  const result = send({ text: '@Mechanic is this a hypothetical machine filter example?', parentId, tagged: [randomUUID()] });
  await nextTurn();
  assert.deepEqual(events, ['auth', 'checks']);
  thread.resolve();
  await nextTurn();
  assert.ok(events.includes('fallback'));
  assert.ok(!events.includes('finish'));
  assert.equal(writes.length, 0);
  model.resolve();
  await nextTurn();
  assert.equal(writes.length, 0);
  commit.resolve();
  const response = await (await result).json();
  await nextTurn();
  assert.equal(response.ok, true);
  assert.deepEqual(response.message, { ...writes[0], id: messageId });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].parent_id, parentId);
  assert.deepEqual(writes[0].tagged, [other]);
  assert.equal(events.filter(e => e === 'finish').length, 1);
  assert.equal(notifications[0].message_id, messageId);
  assert.equal((await send()).status, 429);
});

for (const [name, options, status] of [
  ['locked thread', { locked: true }, 403],
  ['daily limit', { limit: 150 }, 429],
  ['parent in another thread', { parent: { thread_id: randomUUID() } }, 400],
  ['held parent from another author', { parent: { status: 'held' } }, 400],
  ['excessive reply depth', { parent: { parent_id: parentId } }, 400],
]) {
  test(`${name} prevents model calls and saving`, async (t) => {
    const { send, events, writes } = services(t, options);
    assert.equal((await send({ parentId })).status, status);
    assert.ok(!events.includes('model'));
    assert.equal(writes.length, 0);
  });
}

test('blocked message is audited and never saved or notified', async (t) => {
  const { send, audit, writes, notifications } = services(t);
  const response = await (await send({ text: 'bc', parentId })).json();
  assert.equal(response.ok, false);
  assert.equal(response.verdict.v, 'block');
  assert.equal(audit[0].verdict, 'block');
  assert.equal(writes.length + notifications.length, 0);
});

test('ordinary equipment messages use the local path and never call OpenAI', async (t) => {
  const { send, events, writes } = services(t);
  const response = await send({ text: 'Check the hydraulic filter' });
  assert.equal(response.status, 200);
  const timing = response.headers.get('server-timing');
  for (const stage of ['auth_user', 'checks', 'moderation', 'save', 'total']) {
    assert.match(timing, new RegExp(`(?:^|, )${stage};dur=\\d+\\.\\d+`));
  }
  assert.equal(events.filter((event) => event === 'model' || event === 'fallback').length, 0);
  assert.equal(writes.length, 1);
});

test('a spelled-out amount is audited and never saved or notified', async t => {
  const { send, writes, notifications, audit, events } = services(t);
  const response = await (await send({ text: 'fourty thousand' })).json();
  assert.equal(response.ok, false);
  assert.equal(response.verdict.c, 'rates');
  assert.equal(audit[0].verdict, 'block');
  assert.equal(writes.length + notifications.length, 0);
  assert.ok(!events.includes('model') && !events.includes('fallback'));
});

test('a phonetic price reply to an older generic value question is never saved', async t => {
  const { send, writes, notifications, audit, events } = services(t, { parent: { body: 'I WAnt to know the value' } });
  const response = await (await send({ text: '@Mechanic thrty k', parentId })).json();
  assert.equal(response.ok, false);
  assert.equal(response.verdict.c, 'rates');
  assert.equal(audit[0].verdict, 'block');
  assert.equal(writes.length + notifications.length, 0);
  assert.ok(!events.includes('model') && !events.includes('fallback'));
});

test('a disguised company reference is audited before any message or notification is saved', async t => {
  const { send, audit, writes, notifications, events } = services(t);
  const result = await (await send({ text: 'Taata pvt. ltd.' })).json();
  assert.equal(result.ok, false);
  assert.equal(result.verdict.c, 'business');
  assert.equal(audit[0].verdict, 'block');
  assert.equal(writes.length + notifications.length, 0);
  assert.ok(!events.includes('model') && !events.includes('fallback'));
});

test('locality in a reply is blocked before message storage, push or AI calls', async t => {
  const { send, events, writes, notifications, audit } = services(t);
  const response = await send({ text: 'Excavator available Adho Majra', parentId });
  const timing = response.headers.get('server-timing');
  assert.match(timing, /audit;dur=/);
  assert.match(timing, /total;dur=/);
  assert.doesNotMatch(timing, /(?:save|rate_log);dur=/);
  const result = await response.json();
  assert.equal(result.ok, false);
  assert.equal(result.verdict.c, 'location');
  assert.equal(audit[0].verdict, 'block');
  assert.equal(writes.length + notifications.length, 0);
  assert.ok(!events.includes('model') && !events.includes('fallback'));
});

test('a mixed language location request is stopped even without a place name', async t => {
  const { send, events, writes, notifications, audit } = services(t);
  const result = await (await send({ text: 'Bhai JCB कहाँ खड़ी है?', parentId })).json();
  assert.equal(result.ok, false);
  assert.equal(result.verdict.c, 'location');
  assert.equal(audit[0].verdict, 'block');
  assert.equal(writes.length + notifications.length, 0);
  assert.ok(!events.includes('model') && !events.includes('fallback'));
});

test('basic greetings and polite replies use the local path', async (t) => {
  const { send, events, writes } = services(t);
  assert.equal((await send({ text: 'hi hello how are you fine thank you' })).status, 200);
  assert.equal(events.filter((event) => event === 'model' || event === 'fallback').length, 0);
  assert.equal(writes.length, 1);
});

test('a greeting with additional policy-sensitive content is reviewed', async (t) => {
  const { send, events } = services(t);
  assert.equal((await send({ text: 'hi explain this hypothetical example' })).status, 200);
  assert.ok(events.includes('model') || events.includes('fallback'));
});

const paragraph = 'Check the hydraulic filter and inspect the return line for trapped air. While the machine is parked, clean the oil cooler fins and see whether the operating temperature stays steady after the engine warms up.';

test('a paragraph waits for the custom verdict and reports both model and database timings', async (t) => {
  const gate = Promise.withResolvers();
  const { send, events, writes } = services(t, { customResponse: () => gate.promise });
  const result = send({ text: paragraph });
  await nextTurn();
  assert.ok(events.includes('model') && events.includes('fallback'));
  assert.equal(writes.length, 0);
  gate.resolve(modelResult({ status: 'SAFE', violation_type: [], severity: 'none', show_warning_button: false, reason: '', warning_message: '', suggestion: '' }));
  const response = await result;
  assert.equal((await response.json()).ok, true);
  const timing = response.headers.get('server-timing');
  for (const stage of ['auth_user', 'checks', 'safety_model', 'custom_model', 'safety_quota', 'custom_quota', 'save']) {
    assert.match(timing, new RegExp(`(?:^|, )${stage};dur=\\d+\\.\\d+`));
  }
});

test('a definitive safety block cancels the custom request and never saves the paragraph', { timeout: 1000 }, async (t) => {
  const dedicatedGate = Promise.withResolvers();
  const customStarted = Promise.withResolvers();
  const { send, writes, audit } = services(t, {
    dedicatedGate: dedicatedGate.promise,
    flagged: true,
    customResponse: (signal) => new Promise((_, reject) => {
      customStarted.resolve(signal);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  });
  const result = send({ text: `${paragraph.slice(0, -1)}!` });
  const customSignal = await Promise.race([customStarted.promise, result.then(() => null)]);
  assert.ok(customSignal && !customSignal.aborted);
  dedicatedGate.resolve();
  const response = await (await result).json();
  assert.equal(response.verdict.v, 'block');
  assert.equal(response.verdict.c, 'abuse');
  assert.equal(customSignal.aborted, true);
  assert.equal(audit.length, 1);
  assert.equal(writes.length, 0);
});

test('keyboard gibberish is blocked locally without OpenAI', async (t) => {
  const { send, events, writes } = services(t);
  const response = await (await send({ text: 'asdfgh' })).json();
  assert.equal(response.ok, false);
  assert.equal(response.verdict.v, 'block');
  assert.equal(response.verdict.c, 'spam');
  assert.equal(events.filter((event) => event === 'model' || event === 'fallback').length, 0);
  assert.equal(writes.length, 0);
});

test('a failed moderation audit prevents saving even an allowed message', async (t) => {
  const { send, writes } = services(t, { auditFailure: true });
  assert.equal((await send()).status, 503);
  assert.equal(writes.length, 0);
});

test('a reply to your own held message stays under review and sends no notification', async (t) => {
  const parent = { status: 'held' };
  const { send, notifications, user } = services(t, { parent });
  parent.author_id = user;
  const response = await (await send({ parentId, text: '@Mechanic inspect the alternator' })).json();
  await nextTurn();
  assert.equal(response.message.status, 'held');
  assert.equal(response.verdict.v, 'hold');
  assert.equal(notifications.length, 0);
});

test('a machine channel resolves and saves in the same number of calls as a normal thread', async (t) => {
  const { send, events } = services(t);
  const response = await (await send({ threadId: undefined, channel: 'Jcb', text: 'Check the fuel pump' })).json();
  assert.equal(response.threadId, threadId);
  assert.equal(response.message.thread_id, threadId);
  assert.deepEqual(events, ['auth', 'checks', 'finish']);
});

test('blocked mentions are filtered before storing the message', async (t) => {
  const { send, writes, notifications } = services(t, { blocked: true });
  assert.equal((await send({ text: '@Mechanic check the oil' })).status, 200);
  assert.deepEqual(writes[0].tagged, []);
  assert.equal(notifications.length, 0);
});

test('reply to a muted thread saves without notifying the muted user', async (t) => {
  const { send, notifications } = services(t, { muted: true });
  assert.equal((await send({ parentId })).status, 200);
  await nextTurn();
  assert.equal(notifications.length, 0);
});

test('provider outage fails closed and does not cache the failure', async (t) => {
  const options = { offline: true };
  const { send, events, writes } = services(t, options);
  const text = 'Check for hydraulic leaks after a threat report';
  const response = await send({ text });
  assert.equal(response.status, 503);
  assert.match(response.headers.get('server-timing'), /moderation;dur=/);
  assert.match(response.headers.get('server-timing'), /custom_model;dur=/);
  assert.ok(events.includes('fallback'));
  assert.equal(writes.length, 0);
  options.offline = false;
  assert.equal((await moderate(text, [{ sender: 'other', text: 'Equipment issue' }], 'Technical')).v, 'allow');
  assert.equal(events.filter((e) => e === 'fallback').length, 2);
});

test('only identical concurrent moderation inputs share provider work', async (t) => {
  const gate = Promise.withResolvers();
  const { events } = services(t, { modelGate: gate.promise });
  const text = 'This is a hypothetical example';
  const checks = [moderate(text), moderate(text), moderate(text, [], 'Technical'),
    moderate(text, [], 'Technical', 1), moderate(text, [{ sender: 'other', text: 'New context' }])];
  await nextTurn();
  assert.equal(events.filter((e) => e === 'fallback').length, 4);
  gate.resolve();
  assert.ok((await Promise.all(checks)).every((v) => v.v === 'allow'));
});
