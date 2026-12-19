import test from 'node:test';
import assert from 'node:assert/strict';
import { hasWrittenNumber, NUMBER_WORD_LANGUAGES } from '../server/_numberWordPolicy.js';
import { moderate } from '../server/_moderation.js';

test('screenshot amounts, English typos, transliteration and separated letters block without AI', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI call expected'); });
  for (const text of [
    'hundred', 'thousand', 'fourty thousand', 'forty thousand', 'one hundred', 'twenty five',
    'hunderd', 'thousend', 'h u n d r e d', 't.h.o.u.s.a.n.d', 'hun\u200bdred', 'fortythousand', 'thou sand',
    'chalis hazaar', 'chaalis hajar', 'pachaas lakh', 'pannas hajar', 'chollish hajar',
    'nalabhai veyyi', 'narpathu aayiram', 'nalvattu saavira', 'nalpathu aayiram',
    'forty100', '@VarkeyYoda fourty thousand', 'The amount is forty thousand',
  ]) {
    assert.equal(hasWrittenNumber(text), true, text);
    const result = await moderate(text);
    assert.equal(result.v, 'block', text);
    assert.ok(result.types.includes('rates'), text);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('native-script number words and their inflected compounds block locally', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI call expected'); });
  const examples = {
    en: 'hundred', hi: 'चालीस हज़ार', mr: 'चाळीस हजार', bn: 'চল্লিশ হাজার',
    gu: 'ચાળીસ હજાર', pa: 'ਚਾਲੀ ਹਜ਼ਾਰ', or: 'ଚାଳିଶ ହଜାର', ta: 'நூறு',
    te: 'వెయ్యి', kn: 'ನೂರು', ml: 'ആയിരം', ur: 'ہزار', ne: 'सय',
  };
  assert.deepEqual(Object.keys(examples).sort(), [...NUMBER_WORD_LANGUAGES].sort());
  for (const text of [...Object.values(examples), 'शंभर', 'चालीसहजार', 'চল্লিশহাজার', 'நாற்பது ஆயிரம்', 'നാൽപ്പത് ആയിരം']) {
    assert.equal(hasWrittenNumber(text), true, text);
    assert.equal((await moderate(text)).v, 'block', text);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('number-word addition does not mistake ordinary words or existing technical digits for number words', () => {
  for (const text of [
    'Do you need an operator', 'Check the hydraulic filter', 'The engine block is hot',
    'someone', 'stone', 'Check the gear box', 'Engine speed 1800 rpm',
    'Hydraulic pressure 250 bar', '@OneHundred check the oil', 'Work completed this year',
  ]) assert.equal(hasWrittenNumber(text), false, text);
});
