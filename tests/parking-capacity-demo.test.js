import test from 'node:test';
import assert from 'node:assert/strict';
import { PARKING_ERRORS } from '../shared/parkingCapacity.js';

test('real demo adapter rejects overbooking and preserves whole batch writes on failure', async () => {
  const storage = () => {
    const map = new Map();
    return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) };
  };
  const before = Object.fromEntries(['localStorage', 'sessionStorage', 'window', 'BroadcastChannel'].map(key => [key, globalThis[key]]));
  Object.assign(globalThis, { localStorage: storage(), sessionStorage: storage(), window: { dispatchEvent() {} }, BroadcastChannel: class { postMessage() {} } });
  try {
    const { demo } = await import('../src/lib/demo.js');
    const [yard] = await demo.from('parking_locations').select();
    await demo.from('parking_locations').update({ slots: 1 }, { eq: { id: yard.id } });
    const request = id => ({ id, owner_id: 'owner', location_id: yard.id, from_date: '2090-01-01', to_date: '2090-01-03' });
    await demo.from('parking_requests').insert([request('a'), request('b')]);
    await assert.rejects(demo.from('parking_requests').update({ status: 'approved' }, { eq: { owner_id: 'owner' } }), { message: PARKING_ERRORS.full });
    assert.deepEqual((await demo.from('parking_requests').select()).map(row => row.status), ['requested', 'requested']);
    await demo.from('parking_requests').update({ status: 'approved' }, { eq: { id: 'a' } });
    await assert.rejects(demo.from('parking_requests').update({ status: 'approved' }, { eq: { id: 'b' } }), { code: 'PT409' });
    await assert.rejects(demo.from('parking_locations').update({ slots: 0 }, { eq: { id: yard.id } }), { message: PARKING_ERRORS.reduction });
    assert.equal((await demo.from('parking_locations').select())[0].slots, 1);
    await demo.from('parking_requests').update({ status: 'cancelled' }, { eq: { id: 'a' } });
    await demo.from('parking_requests').update({ status: 'approved' }, { eq: { id: 'b' } });
    await demo.from('parking_requests').delete({ eq: { owner_id: 'owner' } });
    await assert.rejects(demo.from('parking_requests').insert([{ ...request('c'), status: 'approved' }, { ...request('d'), status: 'approved' }]), { code: 'PT409' });
    assert.equal((await demo.from('parking_requests').select()).length, 0);
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});
