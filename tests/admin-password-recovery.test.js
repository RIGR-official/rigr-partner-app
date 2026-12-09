import assert from 'node:assert/strict';
import test from 'node:test';
import { adminPasswordRecovery } from '../src/lib/adminPasswordRecovery.js';

const email = 'admin@example.com';
const success = (data) => ({ data, error: null });

function setup({ role = 'admin', enrolled = true } = {}) {
  let currentLevel = 'aal1';
  const calls = [];
  const auth = {
    async resetPasswordForEmail(address) {
      calls.push(['recover', address]);
      return success({});
    },
    async verifyOtp(params) {
      calls.push(['verify', params]);
      if (params.token !== '012345') return { error: new Error('Invalid email code') };
      return success({ session: {}, user: { id: 'staff-id' } });
    },
    mfa: {
      async listFactors() {
        return success({ totp: enrolled ? [{ id: 'totp-id', status: 'verified' }] : [] });
      },
      async challengeAndVerify(params) {
        calls.push(['mfa', params]);
        if (params.code !== '654321') return { error: new Error('Invalid authenticator code') };
        currentLevel = 'aal2';
        return success({});
      },
      async getAuthenticatorAssuranceLevel() { return success({ currentLevel }); },
    },
    async updateUser(params) {
      calls.push(['update', params]);
      return success({});
    },
    async signOut(params) { calls.push(['signOut', params]); },
    async dispose() { calls.push(['dispose']); },
  };
  const profileQuery = {
    select: () => profileQuery,
    eq: (column, id) => {
      assert.deepEqual([column, id], ['id', 'staff-id']);
      return profileQuery;
    },
    maybeSingle: async () => success({ role }),
  };
  return { flow: adminPasswordRecovery({ auth, from: () => profileQuery }), calls };
}

test('admin password recovery sends a recovery code and updates the password after both checks', async () => {
  const { flow, calls } = setup();
  await flow.sendCode(email);
  await assert.rejects(flow.verifyEmailCode(email, '999999'), /Invalid email code/);
  await assert.rejects(flow.verifyAuthenticatorCode('654321'), /Verify your email code first/);
  await flow.verifyEmailCode(email, '012345');
  await assert.rejects(flow.updatePassword('example-password'), /Verify your authenticator code/);
  await assert.rejects(flow.verifyAuthenticatorCode('999999'), /Invalid authenticator code/);
  await assert.rejects(flow.updatePassword('example-password'), /Verify your authenticator code/);
  await flow.verifyAuthenticatorCode('654321');
  await flow.updatePassword('example-password');
  await flow.close();

  assert.deepEqual(calls, [
    ['recover', email],
    ['verify', { email, token: '999999', type: 'recovery' }],
    ['verify', { email, token: '012345', type: 'recovery' }],
    ['mfa', { factorId: 'totp-id', code: '999999' }],
    ['mfa', { factorId: 'totp-id', code: '654321' }],
    ['update', { password: 'example-password' }],
    ['signOut', { scope: 'local' }],
    ['dispose'],
  ]);
});

test('admin password recovery requires a staff account with an existing authenticator', async () => {
  const nonStaff = setup({ role: 'owner' });
  await assert.rejects(nonStaff.flow.verifyEmailCode(email, '012345'), /does not have access/);
  await assert.rejects(nonStaff.flow.verifyAuthenticatorCode('654321'), /Verify your email code first/);

  const noAuthenticator = setup({ enrolled: false });
  await assert.rejects(noAuthenticator.flow.verifyEmailCode(email, '012345'), /No authenticator app is set up/);
  await assert.rejects(noAuthenticator.flow.updatePassword('example-password'), /Verify your authenticator code/);
});
