import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../api/[...route].js';
import { INTERFACE_COPY } from '../shared/interfaceCopy.js';

const userId = 'a0000000-0000-0000-0000-000000000001';
const messageId = 'a0000000-0000-0000-0000-000000000002';
const threadId = 'a0000000-0000-0000-0000-000000000003';
const sessionId = 'a0000000-0000-0000-0000-000000000004';
const claims = Buffer.from(JSON.stringify({ sub: userId, session_id: sessionId })).toString('base64url');
const request = (route, body) => handler(new Request(`https://rigr.invalid/api/${route}`, {
  method: 'POST',
  headers: { authorization: `Bearer e30.${claims}.signature`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
}));

function mockServices(t, handle) {
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
  process.env.OPENAI_API_KEY = 'test-openai';
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: userId });
    if (url.pathname === '/rest/v1/rpc/rigr_session_deadline') return Response.json('2099-01-01T00:00:00Z');
    if (url.pathname === '/rest/v1/profiles') return Response.json([{ id: userId, role: 'vendor', status: 'approved', alias_id: 'present' }]);
    if (url.pathname === '/rest/v1/rpc/increment_usage_counter') return Response.json(true);
    return handle(url, init);
  });
}

const modelResult = (content) => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }],
});

test('chat edits write only after moderation allows them and preserve the message status', async (t) => {
  const message = { id: messageId, thread_id: threadId, author_id: userId, status: 'ok', edited_at: null, body: 'Original text' };
  let decision = 'BLOCKED';
  let modelCalls = 0;
  const writes = [];
  const flags = [];
  mockServices(t, ({ pathname, searchParams }, init) => {
    if (pathname === '/rest/v1/community_general_messages') {
      if (init.method !== 'PATCH') return Response.json(searchParams.get('id') === `eq.${messageId}` ? [message] : []);
      const update = JSON.parse(init.body);
      assert.equal(searchParams.get('id'), `eq.${messageId}`);
      assert.equal(searchParams.get('author_id'), `eq.${userId}`);
      assert.equal(searchParams.get('status'), `eq.${message.status}`);
      assert.equal(searchParams.get('edited_at'), message.edited_at ? `eq.${message.edited_at}` : 'is.null');
      assert.equal(Object.hasOwn(update, 'status'), false);
      assert.equal(decision, 'SAFE');
      writes.push(update);
      Object.assign(message, update);
      return Response.json([message]);
    }
    if (pathname === '/rest/v1/moderation_events') {
      if (init.method === 'HEAD') return new Response(null, { headers: { 'content-range': '*/0' } });
      flags.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    // Exercise the fallback classifier, including its required response fields.
    if (pathname === '/v1/moderations') return new Response(null, { status: 503 });
    if (pathname === '/v1/chat/completions') {
      modelCalls++;
      if (decision === 'offline') return new Response(null, { status: 503 });
      const blocked = decision === 'BLOCKED';
      return modelResult({
        status: decision, violation_type: blocked ? ['abuse'] : [], severity: blocked ? 'high' : 'none',
        show_warning_button: blocked, reason: '', warning_message: '', suggestion: '',
      });
    }
    throw new Error(`Unexpected request to ${pathname}`);
  });
  const edit = (text) => request('edit-message', { roomId: 'general', messageId, text });

  const blocked = await edit('This edit is classified as abuse by the test model');
  assert.equal((await blocked.json()).verdict.v, 'block');
  assert.equal(flags[0].category, 'abuse');
  assert.equal(message.body, 'Original text');
  assert.equal(writes.length, 0);

  const spelledOutAmount = await edit('fourty thousand');
  assert.equal((await spelledOutAmount.json()).verdict.c, 'rates');
  assert.equal(writes.length, 0);
  assert.equal(message.body, 'Original text');

  const phoneticAmount = await edit('thusnd');
  assert.equal((await phoneticAmount.json()).verdict.c, 'rates');
  assert.equal(writes.length, 0);
  assert.equal(message.body, 'Original text');

  const companyEdit = await edit('Tata pvt. ltd.');
  assert.equal((await companyEdit.json()).verdict.c, 'business');
  assert.equal(writes.length, 0);
  assert.equal(message.body, 'Original text');

  decision = 'offline';
  assert.equal((await edit('Hydraulic test after a threat')).status, 503);
  assert.equal(writes.length, 0);
  assert.equal(message.body, 'Original text');

  decision = 'SAFE';
  const safe = await edit('Check the hydraulic oil after a threat');
  assert.equal(safe.status, 200);
  assert.equal((await safe.json()).body, 'Check the hydraulic oil after a threat');
  assert.equal(writes.length, 1);

  message.status = 'held';
  const held = await edit('Check the air filter after a threat');
  assert.equal((await held.json()).status, 'held');
  assert.equal(writes.length, 2);
  assert.equal(modelCalls, 4);
});

test('interface translation uses app copy only and rejects changes to protected terms', async (t) => {
  let providerCalls = 0;
  mockServices(t, ({ pathname }, init) => {
    assert.equal(pathname, '/v1/chat/completions');
    providerCalls++;
    const payload = JSON.parse(JSON.parse(init.body).messages[1].content);
    assert.equal(payload.target_language, 'hi');
    assert.deepEqual(payload.strings.map(({ text }) => text), ['Owner details', 'Send OTP']);
    assert.ok(payload.strings.every(({ user_generated }) => user_generated === false));
    return modelResult({ target_language: 'hi', translations: [
      { key: 'ui.0', text: 'मालिक की डिटेल' },
      { key: 'ui.1', text: 'कोड भेजें' },
    ] });
  });

  const translate = (keys) => request('translate-interface', { target_language: 'hi', keys });
  assert.equal((await translate(['Example user text'])).status, 400);
  assert.equal(providerCalls, 0);
  const result = await translate(['Owner details', 'Send OTP']);
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).translations, [
    { key: 'Owner details', text: 'मालिक की डिटेल' },
    { key: 'Send OTP', text: INTERFACE_COPY['Send OTP'] },
  ]);
  assert.equal(providerCalls, 1);
});
