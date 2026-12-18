import test from 'node:test';
import assert from 'node:assert/strict';
import { hasSensitivePricing } from '../shared/normalize.js';
import { moderate } from '../server/_moderation.js';

test('equipment valuation questions and monetary quotes are restricted', async () => {
  for (const text of ['I want to know your equipment value', 'What is your machine worth?', 'value of your excavator', 'machine ki keemat kya hai', 'Rs 30000', '₹30,000', '30000 rupees', '2 lakh']) {
    assert.equal(hasSensitivePricing(text), true, text);
    assert.ok((await moderate(text)).types.includes('rates'), text);
  }
});

test('bare amounts are blocked in price-reply context without blocking technical units', async () => {
  const recent = [{ sender: 'other', text: 'I want to know your equipment value' }];
  for (const text of ['30000', '@SinghamDuke 30000', '30,000', '30k', 'only 30000', '३००००']) {
    assert.equal(hasSensitivePricing(text, recent), true, text);
    assert.ok((await moderate(text, recent)).types.includes('rates'), text);
  }
  for (const text of ['30000 hours', 'Engine speed 1800 rpm', 'Hydraulic pressure 250 bar', 'Check the sensor value', 'The pressure value is 250']) {
    assert.equal(hasSensitivePricing(text, recent), false, text);
  }
  assert.equal(hasSensitivePricing('30000', [{ text: 'How many hours on the meter?' }]), false);
});
