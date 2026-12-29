import test from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardDestination } from '../src/lib/dashboardNavigation.js';
const session = { user: { id: 'current-user' } };
const state = (role = 'owner', status = 'approved') => ({ session, profile: { id: session.user.id, role, status } });

test('approved members return to their existing permitted workspace', () => {
  for (const role of ['owner', 'vendor', 'expert']) assert.equal(getDashboardDestination(state(role)), '/app/equipment');
  for (const role of ['super_admin', 'admin', 'kyc', 'moderator']) assert.equal(getDashboardDestination(state(role)), '/admin');
  assert.notEqual(getDashboardDestination(state('unrecognized-role')), '/admin');
});
test('non-approved vendors return to status or corrections rather than protected dashboards', () => {
  for (const status of ['pending', 'suspended', null]) assert.equal(getDashboardDestination(state('vendor', status)), '/app/status');
  for (const status of ['draft', 'rejected']) assert.equal(getDashboardDestination(state('owner', status)), '/register');
});
test('unresolved sessions and a different account profile never yield a dashboard link', () => {
  for (const auth of [{}, {session}, {...state(),loading:true}, {...state(),recovering:true}, {...state(),session:null}, {...state(),profile:{id:'different-user',status:'approved',role:'super_admin'}}]) assert.equal(getDashboardDestination(auth), null);
});
