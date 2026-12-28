import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BackBtn, Brand } from '../components/ui.jsx';
import { db } from '../lib/db.js';
import { useOtpCooldown } from '../lib/useOtpCooldown.js';
import FeatureIcon from '../components/FeatureIcon.jsx';

function RecoveryFrame({ title, subtitle, children }) {
  return (
    <div className="auth-page">
      <header className="topbar"><Brand /></header>
      <main className="staff-signin vendor-signin">
        <div className="staff-signin-shell">
          <div className="staff-signin-intro">
            <h1 className="feature-heading"><FeatureIcon name="access" compact />{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="staff-signin-card stack">{children}</div>
        </div>
      </main>
    </div>
  );
}

export function ForgotVendorPassword() {
  const nav = useNavigate();
  const recovery = useRef(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('email');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [wait, startCooldown] = useOtpCooldown();
  const canVerifyCode = code.length >= 4 && code.length <= 10;
  useEffect(() => () => {
    recovery.current?.then((client) => client.close()).catch(() => {});
  }, []);

  const sendCode = async (client) => {
    await client.sendCode(email.trim().toLowerCase());
    startCooldown();
    setCode('');
    setStep('code');
  };
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (step === 'password' && (password.length < 8 || password !== confirmation)) {
      setError(password.length < 8 ? 'Use at least 8 characters.' : 'Passwords do not match.');
      return;
    }
    const resend = event.nativeEvent.submitter?.value === 'resend';
    if ((step === 'email' || resend) && wait > 0) return;
    if (step === 'code' && !resend && !canVerifyCode) return;
    setBusy(true);
    try {
      recovery.current ??= db.auth.createVendorPasswordRecovery();
      const client = await recovery.current;
      if (step === 'email' || resend) await sendCode(client);
      else if (step === 'code') {
        await client.verifyCode(email.trim().toLowerCase(), code);
        setStep('password');
      } else {
        await client.updatePassword(password);
        nav('/login', { replace: true, state: { passwordResetComplete: true } });
      }
    }
    catch (err) { setError(err.message || 'Could not complete password recovery.'); }
    finally { setBusy(false); }
  };
  const subtitle = {
    email: 'Enter Your Registered Email To Receive A One-Time Code.',
    code: `If an account uses ${email.trim()}, password recovery instructions were sent. Enter the email code below or open the reset link. Check your spam folder too.`,
    password: 'Choose a new password for your vendor account.',
  }[step];
  const title = { email: 'Forgot password?', code: 'Verify your email', password: 'Set a new password' }[step];
  return <RecoveryFrame title={title} subtitle={subtitle}>
    <form key={step} className="stack" onSubmit={submit}>
      {step === 'email' && <div><label htmlFor="forgot-vendor-email">Registered email</label><input id="forgot-vendor-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>}
      {step === 'code' && <div><label htmlFor="vendor-recovery-code">Email code</label><input id="vendor-recovery-code" className="auth-otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))} /></div>}
      {step === 'password' && <>
        <div><label htmlFor="forgot-vendor-password">New password</label><input id="forgot-vendor-password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <div><label htmlFor="forgot-vendor-confirm">Confirm new password</label><input id="forgot-vendor-confirm" type="password" autoComplete="new-password" required minLength={8} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></div>
      </>}
      {error && <div className="field-error" role="alert">{error}</div>}
      <button className="btn primary block" disabled={busy || (step === 'email' && wait > 0) || (step === 'code' && !canVerifyCode)}>{busy ? 'Please wait…' : { email: wait > 0 ? `Resend in ${wait}s` : 'Send OTP', code: 'Verify OTP', password: 'Update password' }[step]}</button>
      {step === 'code' && <div className="row wrap-r">
        <button type="submit" value="resend" className="btn small" disabled={busy || wait > 0}>{wait > 0 ? `Resend in ${wait}s` : 'Resend OTP'}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => { setStep('email'); setError(''); }}>Change email</button>
      </div>}
    </form>
    <BackBtn to="/login" label="Back to login" />
  </RecoveryFrame>;
}

export function ResetVendorPassword() {
  const nav = useNavigate();
  const [ready, setReady] = useState(false);
  const [valid, setValid] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const recoveryLink = params.has('code') || params.get('type') === 'recovery' || hash.get('type') === 'recovery';
    db.auth.getSession().then((session) => { if (active) { setValid(!!session && recoveryLink); setReady(true); } }).catch(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
  const submit = async (event) => {
    event.preventDefault(); setError('');
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirmation) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      await db.auth.updateVendorPassword(password);
      await db.auth.signOut();
      nav('/login', { replace: true, state: { passwordResetComplete: true } });
    } catch (err) { setError(err.message || 'Could not update your password. Request a new reset link.'); }
    finally { setBusy(false); }
  };
  return <RecoveryFrame title="Set a new password" subtitle="Choose a new password for your vendor account.">
    {!ready ? <p className="muted">Checking your reset link…</p> : !valid ? <div className="stack"><p className="alert-error" role="alert">This reset link is invalid or expired. Request a new one to continue.</p><Link className="btn primary block" to="/forgot-password">Request another link</Link></div> : <form className="stack" onSubmit={submit}>
      <div><label htmlFor="vendor-new-password">New password</label><input id="vendor-new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      <div><label htmlFor="vendor-confirm-password">Confirm new password</label><input id="vendor-confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} /></div>
      {error && <div className="field-error" role="alert">{error}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
    </form>}
    <BackBtn to="/login" label="Back to login" />
  </RecoveryFrame>;
}
