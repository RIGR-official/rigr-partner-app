import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityAction, guardAvailability } from '../shared/equipmentAvailability.js';

const live = { status: 'live', available: true, disabled_by_owner: false, disabled_by_admin: false };
test('availability stays locked until RIGR marks the machine live', () => {
  for (const status of ['draft', 'pending', 'rejected', 'paused']) {
    for (const available of [true, false]) {
      assert.equal(availabilityAction({ ...live, status, available }), 'awaiting-approval');
    }
  }
  assert.equal(availabilityAction(live), 'toggle');
});
test('ordinary availability toggles both ways without disabling or redirecting', () => {
  const unavailable = guardAvailability(live, { ...live, available: false });
  assert.equal(availabilityAction(unavailable), 'toggle');
  assert.equal(unavailable.disabled_by_owner, false);
  assert.equal(guardAvailability(unavailable, { ...unavailable, available: true }).available, true);
});
test('owner disable forces unavailable, routes to Edit, and can be enabled', () => {
  const disabled = guardAvailability(live, { ...live, disabled_by_owner: true });
  assert.equal(disabled.available, false);
  assert.equal(availabilityAction(disabled), 'edit');
  assert.equal(guardAvailability(disabled, { ...disabled, available: true }).available, false);
  const enabled = guardAvailability(disabled, { ...disabled, disabled_by_owner: false, available: true });
  assert.equal(enabled.available, true);
  assert.equal(availabilityAction(enabled), 'toggle');
});
test('RIGR disable cannot be removed or bypassed by the owner', () => {
  const disabled = guardAvailability(live, { ...live, disabled_by_admin: true }, true);
  assert.equal(disabled.available, false);
  assert.equal(availabilityAction({ ...disabled, disabled_by_owner: true }), 'blocked');
  assert.throws(() => guardAvailability(disabled, { ...disabled, available: true }), /disabled by RIGR/);
  assert.throws(() => guardAvailability(disabled, { ...disabled, disabled_by_admin: false }), /Only RIGR/);
  assert.throws(() => guardAvailability(disabled, { ...disabled, disabled_by_owner: true }), /disabled by RIGR/);
  assert.equal(guardAvailability(disabled, { ...disabled, city: 'Delhi' }).available, false);
});
