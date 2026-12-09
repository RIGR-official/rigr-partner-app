import { STAFF_ROLES } from './staffRoles.js';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

export function adminPasswordRecovery(client) {
  const { auth } = client;
  let factorId;

  return {
    async sendCode(email) {
      unwrap(await auth.resetPasswordForEmail(email));
    },
    async verifyEmailCode(email, token) {
      factorId = undefined;
      const { user, session } = unwrap(await auth.verifyOtp({ email, token, type: 'recovery' }));
      if (!user || !session) throw new Error('Could not verify the email code. Request a new code.');

      const profile = unwrap(await client.from('profiles').select('role').eq('id', user.id).maybeSingle());
      if (!STAFF_ROLES.includes(profile?.role)) {
        throw new Error('This account does not have access to admin password recovery.');
      }

      const { totp } = unwrap(await auth.mfa.listFactors());
      factorId = totp.find((factor) => factor.status === 'verified')?.id;
      if (!factorId) {
        throw new Error('No authenticator app is set up for this account. Contact your RIGR administrator for help.');
      }
    },
    async verifyAuthenticatorCode(code) {
      if (!factorId) throw new Error('Verify your email code first.');
      unwrap(await auth.mfa.challengeAndVerify({ factorId, code }));
    },
    async updatePassword(password) {
      const { currentLevel } = unwrap(await auth.mfa.getAuthenticatorAssuranceLevel());
      if (!factorId || currentLevel !== 'aal2') {
        throw new Error('Verify your authenticator code before setting a new password.');
      }
      unwrap(await auth.updateUser({ password }));
    },
    async close() {
      try {
        await auth.signOut({ scope: 'local' });
      } finally {
        await auth.dispose();
      }
    },
  };
}
