import test from 'node:test';
import assert from 'node:assert/strict';
import { moderate } from '../server/_moderation.js';
import { hasNumberSounds, hasImplicitValueRequest } from '../server/_numberWordPolicy.js';

test('omitted-vowel number spellings and amount suffixes block locally', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI call expected'); });
  for (const text of ['thusnd', 'thsnd', 'thousnd', 'thrty k', '@VarkeyYoda thrty k', 'frty k', 'hndrd', 'hundrd', 'handred', 'chls hzr', 'pchs hjar', 'thrtyk']) {
    assert.equal(hasNumberSounds(text), true, text);
    const result = await moderate(text);
    assert.equal(result.v, 'block', text);
    assert.ok(result.types.includes('rates'), text);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('implicit value requests and phonetic replies to an older pricing question are restricted', async () => {
  const question = 'I WAnt to know the value';
  assert.equal(hasImplicitValueRequest(question), true);
  assert.equal((await moderate(question)).v, 'block');
  const recent = [{ sender: 'other', text: question }];
  for (const text of ['thrty k', 'won', 'too', 'for', 'ate', 'fivty k']) {
    assert.equal(hasNumberSounds(text, recent), true, text);
    assert.equal((await moderate(text, recent)).v, 'block', text);
  }
  assert.equal(hasNumberSounds('won', [{ text: 'share your phone number' }]), true);
});

test('ordinary technical words and common homophones in prose stay outside the phonetic rule', () => {
  const recent = [{ text: 'I want to know the value' }];
  for (const text of ['Check the filter', 'The engine has thrust', 'I am thirsty', 'Take care', 'Movement is hindered', 'Check the tank', 'Check the fork', 'Thanks for the help', 'I ate lunch', 'The pump is too hot', 'Send it to me', 'Check the filter value', 'What is the pressure value?']) {
    assert.equal(hasNumberSounds(text, recent), false, text);
    assert.equal(hasImplicitValueRequest(text), false, text);
  }
  for (const text of ['won', 'to', 'too', 'for', 'ate']) assert.equal(hasNumberSounds(text), false, text);
});
