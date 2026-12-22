import assert from 'node:assert/strict';
import test from 'node:test';
import { moderate } from '../server/_moderation.js';

test('ordinary English, Hinglish and equipment phrases allow locally alongside restricted near-matches', async t => {
  const provider = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No AI call expected'); });
  for (const text of [
    'there are some people here', 'please complete the work', 'here', 'easy',
    'the user said the plan will work', 'we need a spare car key',
    'peoples', 'the local team can help', 'wiring', 'check the wiring',
    'relay', 'check the relay', 'there is a fault in the wiring', 'fuel',
    'heat', 'breakissue', 'bucket', 'wipers', 'crawler', 'puncture',
    'fuel pipe blocked', 'engine fuel pipe blocked', 'heat breakissue',
    'check the gasket and radiator', 'inspect the undercarriage', 'haan bilkul',
    'kuch khaas nahi', 'jaldi batao', 'accha', 'kaisa', 'matlab', 'yaar',
  ]) {
    assert.equal((await moderate(text)).v, 'allow', text);
  }

  for (const [text, category] of [
    ['I am from Wiring', 'location'],
    ['machine Wiring mein hai', 'location'],
    ['Wiring village', 'location'],
    ['meeting at Wiring', 'location'],
    ['from Wiring', 'location'],
    ['main Wiring se hoon', 'location'],
    ['Dehri-on-Sone', 'location'],
    ['delhii', 'location'],
    ['I am from Bahi', 'location'],
    ['Bhai JCB कहाँ खड़ी है?', 'location'],
    ['check the wiring near the market', 'location'],
    ['Check the fuel pipe in Green Park', 'location'],
    ['Sharma Fuel Services', 'business'],
    ['Sharma Relay Solutions', 'business'],
    ['M/s Relay', 'business'],
    ['Relay Limited', 'business'],
    ['JCB Pvt. Ltd.', 'business'],
    ['contact me at person@example.com', 'contact'],
    ['fourty thousand', 'rates'],
  ]) {
    const verdict = await moderate(text);
    assert.equal(verdict.v, 'block', text);
    assert.equal(verdict.c, category, text);
  }
  assert.equal(provider.mock.callCount(), 0);
});
