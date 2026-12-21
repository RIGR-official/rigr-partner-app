import test from 'node:test';
import assert from 'node:assert/strict';
import { digitView, digitsOnly, findLinks, hasSensitiveLocation, hasSensitivePricing, isAllowedLink, normalize } from '../shared/normalize.js';
import { maskText, moderate } from '../server/_moderation.js';
import { hasIndianGeography, INDIA_GEOGRAPHY_COUNTS } from '../server/_indiaLocationPolicy.js';

test('disguised numbers are exposed to the agent through the digit view', () => {
  assert.match(digitsOnly('nau aath saat paanch char teen do ek shunya nau'), /9875432101?9?/);
  assert.equal(digitsOnly('९८७६५ 43210'), '9876543210');
  assert.equal(digitsOnly('9️⃣8️⃣7️⃣6️⃣5️⃣4️⃣3️⃣2️⃣1️⃣0️⃣'), '9876543210');
});
test('only rigr.in links are allowed', () => {
  assert.ok(findLinks('see https://rigr.in/x').every(isAllowedLink));
  assert.ok(!findLinks('visit www.example.com now').every(isAllowedLink));
});
test('masked text hides the original words from staff', () => {
  assert.ok(!maskText('this is badword here').includes('badword'));
});
test('community location policy blocks Indian regions and directions', () => {
  for (const text of [
    'Haryana', 'Karnataka capital', 'near Hanuman Mandir', 'opposite the market',
    'sector 43', 'Dilli NCR', 'local area', 'gaon ke paas', 'bagal mai school',
    'where are you from', 'kaha se ho',
  ]) {
    assert.equal(hasSensitiveLocation(text), true, text);
  }
  assert.equal(hasSensitiveLocation('Check the hydraulic filter'), false);
});
test('community pricing policy blocks requested money terms', () => {
  for (const text of ['price', 'kese hai', 'kitne ka hai', 'kitna hua', 'how much', 'paise']) {
    assert.equal(hasSensitivePricing(text), true, text);
  }
  assert.equal(hasSensitivePricing('Check the hydraulic filter'), false);
});

test('the local India dictionary blocks states, districts, and main cities without OpenAI', async () => {
  assert.deepEqual(INDIA_GEOGRAPHY_COUNTS, { states: 36, districts: 775, cities: 500 });
  for (const text of ['I am from Nawada', 'Machine available in Delhi', 'Available in Bengaluru']) {
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, 'location', text);
  }
});

test('listed address and disguised location formats block locally', async () => {
  for (const text of ['PIN code 800001', '25.5941, 85.1376', 'house no 12', 'H 0 U S E 12', 'near the market', 'maps.app.goo.gl/example', 'd\ne\nl\nh\ni', 'n a w a d a', 'sec-29', 'sectr\n']) {
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, 'location', text);
  }
});

test('common city, district, and state misspellings block locally', async () => {
  for (const text of ['delhii', 'nawda', 'haryan', 'bengaluruu', 'I am from nawda']) {
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, 'location', text);
  }
});

test('Hinglish greetings tolerate bahi as a typo without exempting the place name', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No provider call expected'); });
  for (const text of [
    'ha bahi kaisa hai',
    'ha bahi kaisa hai , kaisa chal rha h',
    'Haan, bahi! Kaise ho?',
    '@Mechanic bahi kya haal hai?',
  ]) assert.equal((await moderate(text)).v, 'allow', text);

  assert.equal(hasIndianGeography('Bahi'), true);
  for (const text of [
    'Bahi',
    'I am from Bahi',
    'machine Bahi me hai',
    'ha bahi kaisa hai, machine Bahi me hai',
    'ha bahi kaisa hai, I am in Delhi',
  ]) {
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, 'location', text);
  }
  assert.equal(network.mock.callCount(), 0);
});

test('Hinglish nothing-to-add replies are allowed while requests and references to places still block', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No provider call expected'); });
  const recent = [{ sender: 'other', text: 'bhai' }];
  for (const text of ['kuch na', 'Kuch nahi.', 'Kuch nahin', 'kuch nhi', 'bhai, kuch na', '@Mechanic kuch nahi bhai']) {
    assert.equal((await moderate(text, recent)).v, 'allow', text);
  }
  for (const text of ['Kuch', 'I am from Kuch', 'kuch na, machine Delhi me hai', 'kuch na, aap kidhar ho?']) {
    const verdict = await moderate(text, recent);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, 'location', text);
  }
  const contact = await moderate('kuch na, my number is 9876543210', recent);
  assert.equal(contact.v, 'block');
  assert.ok(contact.types.includes('phone_number'));
  assert.equal(network.mock.callCount(), 0);
});

test('chat recognizes combinations of casual clauses in Roman Hindi and Hindi script', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No provider call expected'); });
  const recent = [{ sender: 'other', text: 'bhai' }];
  for (const text of [
    'bahi bolo',
    'haan bilkul',
    'hanji',
    'kuch khaas nahi',
    'mujhe kuch bhi nahi pata',
    'kya kar rahe ho',
    'samajh gaya',
    'ab samajh aa gaya bhai',
    'samajh gaya, koi baat nahi',
    'arey waah',
    'tum batao',
    'हाँ भाई, सब ठीक है',
    'कुछ नहीं भाई',
    'भाई कैसे हो?',
    'सब बढ़िया, और तुम बताओ',
    'भाई samajh gaya, कोई बात नहीं',
  ]) assert.equal((await moderate(text, recent)).v, 'allow', text);

  for (const text of [
    'Gaya', 'Bahi',
    'samajh gaya bhai, I am from Bahi',
    'हाँ भाई, मशीन दिल्ली में है',
    'सब ठीक है, तुम कहाँ हो?',
    'kuch khaas nahi, live location bhejo',
  ]) {
    const verdict = await moderate(text, recent);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, 'location', text);
  }
  for (const [text, label] of [
    ['haan bhai, my number is 9876543210', 'phone_number'],
    ['koi baat nahi, thrty k', 'rates'],
    ['samajh gaya, Tata pvt. ltd.', 'company_name'],
  ]) {
    const verdict = await moderate(text, recent);
    assert.equal(verdict.v, 'block', text);
    assert.ok(verdict.types.includes(label), text);
  }
  assert.equal(network.mock.callCount(), 0);
});
