import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionIdentity, sessionRequest, isTemporarySessionError, isSessionRejection } from '../src/lib/sessionRecovery.js';

test('a refreshed token keeps its server session identity while a new login does not', () => {
  const make = (user, id, exp) => ({ user: { id: user }, access_token: 'e30.' + Buffer.from(JSON.stringify({ session_id: id, exp })).toString('base64url') + '.test' });
  assert.equal(sessionIdentity(make('owner', 'session-1', 100)), sessionIdentity(make('owner', 'session-1', 200)));
  assert.notEqual(sessionIdentity(make('owner', 'session-1', 100)), sessionIdentity(make('owner', 'session-2', 100)));
  assert.notEqual(sessionIdentity(make('owner', 'session-1', 100)), sessionIdentity(make('other-owner', 'session-1', 100)));
});

test('temporary transport failures are distinguished from confirmed rejection', () => {
  for (const error of [new TypeError('Failed to fetch'), { name: 'AuthRetryableFetchError' }, { status: 503 }, { status: 429 }]) {
    assert.equal(isTemporarySessionError(error), true);
    assert.equal(isSessionRejection(error), false);
  }
  for (const error of [{ status: 401 }, { code: 'PT401' }, { code: 'refresh_token_not_found' }]) assert.equal(isSessionRejection(error), true);
  assert.equal(isTemporarySessionError({ status: 403, message: 'Forbidden' }), false);
});

test('stalled checks time out and abort their transport without deleting any credentials', async () => {
  let signal;
  await assert.rejects(sessionRequest(value => { signal = value; return new Promise(() => {}); }, 15), { name: 'TimeoutError' });
  assert.equal(signal.aborted, true);
  assert.equal(await sessionRequest(async () => 'ok', 100), 'ok');
});
