import test from 'node:test';
import assert from 'node:assert/strict';
import { moderate } from '../server/_moderation.js';

test('the existing AI review path receives the additional strict prompt', async t => {
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.SUPABASE_URL = 'https://verification.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  let prompt;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname } = new URL(url);
    if (pathname === '/rest/v1/rpc/increment_usage_counter') return Response.json(true);
    if (pathname === '/v1/moderations') return Response.json({ results: [{ flagged: false }] });
    if (pathname === '/v1/chat/completions') {
      const body = JSON.parse(options.body);
      prompt = body.messages[0].content;
      assert.equal(body.max_tokens, 120);
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        status: 'BLOCKED', violation_type: ['company_name'], severity: 'medium', show_warning_button: true,
        reason: 'Company details.', warning_message: 'Please remove company details.', suggestion: 'Discuss the technical issue.',
      }) } }] });
    }
    throw new Error('Unexpected request');
  });
  const result = await moderate('Explain this hypothetical equipment example');
  assert.match(prompt, /When in doubt, BLOCK/);
  assert.match(prompt, /Block requests for equipment prices/);
  assert.equal(result.v, 'block');
});
