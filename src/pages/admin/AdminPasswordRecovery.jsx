import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BackBtn, Brand, DemoFlag } from '../../components/ui.jsx';
import { db } from '../../lib/db.js';
import AdminSignInIcon from '../../components/admin/AdminSignInIcon.jsx';
import { useOtpCooldown } from '../../lib/useOtpCooldown.js';
import { t, useLang } from '../../lib/i18n.js';

export function AdminAuthFrame({ title, subtitle, children }) {
  useLang();
  return (
    <div className="auth-page">
      <DemoFlag />
      <header className="topbar"><Brand admin /></header>
      <main className="staff-signin admin-signin">
        <div className="staff-signin-shell">
          <div className="staff-signin-intro">
            <h1><AdminSignInIcon kind="shield" /><span>{t(title)}</span></h1>
            <p>{t(subtitle)}</p>
          </div>
          {children}
          <footer className="staff-signin-footer"><span className="admin-signin-security"><AdminSignInIcon kind="lock" />{t('Encrypted Session')}</span><Link to="/login">{t('Vendor Login')}</Link></footer>
        </div>
      </main>
    </div>
  );
}

export function AdminPasswordRecovery({ initialEmail, onBack }) {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, startCooldown] = useOtpCooldown();
  const emailInput = useRef(null);
  const recovery = useRef(null);
  const operation = useRef(null);

  useEffect(() => () => {
    const client = recovery.current;
    if (client) {
      Promise.resolve(operation.current).finally(() => client.then((flow) => flow.close())).catch(() => {});
    }
  }, []);

  async function run(action, getError = (err) => err.message) {
    if (operation.current) return;
    setBusy(true);
    setError('');
    const task = (async () => {
      try {
        recovery.current ??= db.auth.createPasswordRecovery();
        await action(await recovery.current);
      } catch (err) {
        setError(getError(err) || 'Something went wrong. Please try again.');
      }
    })();
    operation.current = task;
    await task;
    operation.current = null;
    setBusy(false);
  }

  function sendCode() {
    if (wait > 0 || !emailInput.current.reportValidity()) return;
    return run(async (flow) => {
      await flow.sendCode(email.trim());
      startCooldown();
      setCode('');
      setSent(true);
    });
  }

  function verifyEmail(event) {
    event.preventDefault();
    if (!sent || code.length < 6) return;
    return run(async (flow) => {
      await flow.verifyEmailCode(email.trim(), code);
      setCode('');
      setStep('authenticator');
    }, (err) => err.code === 'otp_expired'
      ? 'That email code is invalid or expired. Check the code or request a new one.'
      : err.message);
  }

  function verifyAuthenticator(event) {
    event.preventDefault();
    if (code.length !== 6) return;
    return run(async (flow) => {
      await flow.verifyAuthenticatorCode(code);
      setCode('');
      setStep('password');
    }, (err) => err.code === 'mfa_verification_failed'
      ? 'That authenticator code did not work. Try the newest code in your app.'
      : err.message);
  }

  function savePassword(event) {
    event.preventDefault();
    if (password !== confirmation) {
      setError('Passwords do not match.');
      return;
    }
    return run(async (flow) => {
      await flow.updatePassword(password);
      onBack(email.trim());
    });
  }

  const stepTitle = {
    email: 'Verify your email',
    authenticator: 'Verify your authenticator',
    password: 'Set a new password',
  }[step];

  return (
    <AdminAuthFrame title="Reset admin password" subtitle={stepTitle}>
      <div key={step} className="staff-signin-card stack admin-auth-step admin-password-recovery">
        {step === 'email' && (
          <form className="stack" onSubmit={verifyEmail}>
            <div className="admin-recovery-email">
              <label htmlFor="recovery-email">Registered email</label>
              <div className="admin-recovery-email-field">
                <input ref={emailInput} id="recovery-email" type="email" autoComplete="email" value={email} required autoFocus disabled={busy} onChange={(event) => {
                  setEmail(event.target.value);
                  setSent(false);
                  setCode('');
                  setError('');
                }} />
                <button type="button" className="btn admin-recovery-send" disabled={busy || wait > 0} aria-label={wait > 0 ? `Resend in ${wait}s` : undefined} onClick={sendCode}>
                  {!sent && !wait && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.5 22 12 3 3.5 3 10l12 2-12 2z" /></svg>}
                  <span>{wait > 0 ? `${wait}s` : sent ? 'Resend' : 'Send'}</span>
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="recovery-code">Enter the OTP sent to your Gmail</label>
              <input id="recovery-code" className="auth-otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} disabled={!sent || busy} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
            </div>
            {sent && <p className="alert-ok small" role="status">If this email is registered, check your inbox or spam folder for the reset code.</p>}
            {error && <div className="field-error" role="alert">{error}</div>}
            <button className="btn primary block" disabled={!sent || busy || code.length < 6}>{busy ? 'Please wait…' : 'Submit'}</button>
          </form>
        )}
        {step === 'authenticator' && (
          <form className="stack" onSubmit={verifyAuthenticator}>
            <div>
              <label htmlFor="recovery-authenticator">Authenticator app code</label>
              <input id="recovery-authenticator" className="auth-otp-input" inputMode="numeric" maxLength={6} value={code} autoFocus disabled={busy} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
            </div>
            {error && <div className="field-error" role="alert">{error}</div>}
            <button className="btn primary block" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify authenticator code'}</button>
          </form>
        )}
        {step === 'password' && (
          <form className="stack" onSubmit={savePassword}>
            <div>
              <label htmlFor="recovery-password">New password</label>
              <input id="recovery-password" type="password" autoComplete="new-password" minLength={8} required value={password} autoFocus disabled={busy} onChange={(event) => setPassword(event.target.value)} />
            </div>
            <div>
              <label htmlFor="recovery-confirm">Confirm new password</label>
              <input id="recovery-confirm" type="password" autoComplete="new-password" minLength={8} required value={confirmation} disabled={busy} onChange={(event) => setConfirmation(event.target.value)} />
            </div>
            {error && <div className="field-error" role="alert">{error}</div>}
            <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
          </form>
        )}
        <BackBtn disabled={busy} onClick={() => onBack()} label="Back to admin login" />
      </div>
    </AdminAuthFrame>
  );
}
