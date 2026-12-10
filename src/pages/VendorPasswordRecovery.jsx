import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Brand } from '../components/ui.jsx';
import { db } from '../lib/db.js';

function RecoveryFrame({ title, subtitle, children }) {
  return <div className="auth-page"><header className="topbar"><Brand /></header><section className="auth-banner"><div className="auth-banner-inner"><h1>{title}</h1><span className="auth-wa-pill">Vendor account</span></div></section><main className="auth-main"><div className="auth-card stack">{subtitle && <p className="muted" style={{ margin: 0 }}>{subtitle}</p>}{children}</div></main></div>;
}

export function ForgotVendorPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await db.auth.requestVendorPasswordReset(email); setSent(true); }
    catch (err) { setError(err.message || 'Could not send the reset email.'); }
    finally { setBusy(false); }
  };
  return <RecoveryFrame title="Forgot password?" subtitle={sent ? 'If an account uses that email, a password reset link has been sent. Check your inbox and spam folder.' : 'Enter the email address you registered with. We’ll send you a secure password reset link.'}>
    {!sent && <form className="stack" onSubmit={submit}>
      <div><label htmlFor="forgot-vendor-email">Registered email</label><input id="forgot-vendor-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      {error && <div className="field-error" role="alert">{error}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
    </form>}
    <Link className="login-back-link" to="/login">Back to login</Link>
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
    <Link className="login-back-link" to="/login">Back to login</Link>
  </RecoveryFrame>;
}
