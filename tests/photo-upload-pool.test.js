import assert from 'node:assert/strict';
import test from 'node:test';
import { uploadPhotoPool } from '../shared/photoUploadPool.js';

test('photo pool fills free slots without waiting for the slowest upload', async () => {
  const started = [];
  const finish = new Map();
  let active = 0;
  let peak = 0;
  const pending = uploadPhotoPool([0, 1, 2, 3, 4], async value => {
    started.push(value);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => finish.set(value, resolve));
    active--;
    return value;
  });
  assert.deepEqual(started, [0, 1, 2]);
  finish.get(1)();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2, 3]);
  finish.get(3)();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2, 3, 4]);
  for (const id of [0, 2, 4]) finish.get(id)();
  const results = await pending;
  assert.equal(peak, 3);
  assert.deepEqual(results.map(result => result.value), [0, 1, 2, 3, 4]);
});

test('one failed photo does not discard other uploads or stop the queue', async () => {
  const results = await uploadPhotoPool([0, 1, 2, 3], async value => {
    if (value === 1) throw new Error('Storage unavailable');
    return value;
  });
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  assert.equal(results[1].reason.message, 'Storage unavailable');
  assert.deepEqual(await uploadPhotoPool([], () => assert.fail('No empty work')), []);
});
