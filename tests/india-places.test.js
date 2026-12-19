import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { INDIAN_STATES } from '../shared/indiaGeography.js';
import { hasDirectoryPlace } from '../server/_placeDirectory.js';
import { BUCKETS, placeBucket } from '../server/_placeKeys.js';
import { moderate } from '../server/_moderation.js';

test('the bundled index is complete, correctly partitioned and searchable', () => {
  const file = readFileSync(new URL('../server/data/india-places.bin', import.meta.url));
  const stats = JSON.parse(readFileSync(new URL('../server/data/india-places.json', import.meta.url)));
  let total = 0;
  for (let i = 0; i < BUCKETS; i++) {
    const offset = 8 + 4 * i;
    const chunk = file.subarray(file.readUInt32LE(offset), file.readUInt32LE(offset + 4));
    const names = gunzipSync(chunk).toString('utf8').split('\n');
    assert.ok(names.every(name => name && placeBucket(name) === i));
    total += names.length;
  }
  assert.equal(total, stats.unique);
  assert.ok(total > 1_400_000);
  assert.equal(stats.byType.State, 28);
  assert.equal(stats.byType['Union territory'], 8);
  assert.equal(stats.rows, Object.values(stats.byType).reduce((a, b) => a + b, 0));
});

test('states, union territories, capitals and alternate names are present in the index', () => {
  const capitals = [
    'Srinagar', 'Jammu', 'Shimla', 'Dharamshala', 'Chandigarh', 'Dehradun', 'Gairsain',
    'Bhararisain', 'New Delhi', 'Jaipur', 'Lucknow', 'Patna', 'Gangtok', 'Itanagar', 'Kohima',
    'Imphal', 'Shillong', 'Dispur', 'Kolkata', 'Ranchi', 'Bhubaneswar', 'Raipur', 'Bhopal',
    'Gandhinagar', 'Mumbai', 'Nagpur', 'Amaravati', 'Bengaluru', 'Panaji', 'Kavaratti',
    'Thiruvananthapuram', 'Chennai', 'Puducherry', 'Sri Vijaya Puram', 'Hyderabad', 'Leh', 'Daman',
  ];
  for (const name of [...INDIAN_STATES, ...capitals, 'Keralam', 'Port Blair', 'श्री विजयपुरम']) {
    assert.ok(hasDirectoryPlace(name), name);
  }
});

test('local-script names, villages, panchayats, wards and neighbourhoods block locally', async () => {
  for (const name of [
    'Adho Majra', 'Ahema', 'Baniabahal', 'Chhabīānu', 'Chhabianu', 'Bohwa', 'B T R Library',
    'ALUR-SK', 'Whitefield', 'DLF Phase 3', 'HSR Layout', 'Bandra Kurla Complex', '102 E Ramireddygaripalle',
    'बैजनाथपुर', 'ଅନୁଗୋଳ ଟାଉନ', 'अंबेवांगण', 'ಬೆಂಗಳೂರು', 'சென்னை', 'কলকাতা', 'బెంగళూరు',
    'Adho—Majra', 'Baijna\u200bthpur', 'c h h a b i a n u',
  ]) {
    const result = await moderate('Excavator ' + name);
    assert.equal(result.v, 'block', name);
    assert.equal(result.c, 'location', name);
  }
});

test('common words, equipment terms and substrings do not trigger location blocks', async () => {
  for (const message of [
    'Check the hydraulic filter', 'Do you need an operator', 'My Sany tipper needs service',
    'Please check engine power', 'JCB ka spare part chahiye', 'Bhai machine kaam nahi kar rahi hai',
    'Thank you sir', 'Tata Hitachi', 'Check the gear box', 'Machine available for monthly rental',
  ]) {
    const result = await moderate(message);
    if (['My Sany tipper needs service', 'JCB ka spare part chahiye', 'Tata Hitachi'].includes(message)) {
      assert.equal(result.v, 'block', message);
      assert.ok(result.types.includes('company_name'), message);
    } else assert.equal(result.v, 'allow', message);
  }
  assert.equal(hasDirectoryPlace('मेरी मशीन काम नहीं कर रही है'), false);
  assert.equal(hasDirectoryPlace('xchhabianux'), false);
});
