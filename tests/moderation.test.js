import test from 'node:test';
import assert from 'node:assert/strict';
import { digitView, digitsOnly, findLinks, hasSensitiveLocation, hasSensitivePricing, isAllowedLink, normalize } from '../shared/normalize.js';
import { maskText } from '../server/_moderation.js';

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
