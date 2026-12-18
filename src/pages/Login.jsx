import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useLang } from '../lib/i18n.js';
import { useAuth } from '../lib/auth.jsx';
import { usePasswordAttemptLimit } from '../lib/usePasswordAttemptLimit.js';
import { Brand, DemoFlag } from '../components/ui.jsx';

export default function Login() {
  useLang();
  const { session, profile, loading, sessionError, refresh } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const limit = usePasswordAttemptLimit(email);
  const nav = useNavigate();
  const loc = useLocation();
  const notificationReturn = loc.state?.notificationReturn;
  const afterLogin = typeof notificationReturn === 'string' && /^\/app\/(me|parking|equipment|community\/t\/[a-f0-9-]+)\?notification=/i.test(notificationReturn) ? notificationReturn : '/app/equipment';

  if (!loading && session && profile) {
    if (profile.role === 'admin' || profile.role === 'super_admin') {
      return <Navigate to={profile.alias_id ? afterLogin : '/app/choose-username'} replace />;
    }
    if (profile.status === 'approved') return <Navigate to={afterLogin} replace />;
    if (profile.status === 'pending' || profile.status === 'suspended') return <Navigate to="/app/status" replace />;
    if (profile.status === 'rejected' || profile.status === 'draft') return <Navigate to="/register" replace />;
  }

  const signIn = async (event) => {
    event.preventDefault();
    if (busy || limit.seconds > 0) return;
    setErr('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !password) {
      setErr('Enter your email and password.');
      return;
    }
    setBusy(true);
    try {
      await db.auth.vendorLogin(email.trim().toLowerCase(), password);
      await refresh();
      nav(afterLogin, { replace: true });
    } catch (error) {
      setErr(limit.messageFor(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-page">
      <DemoFlag />
      <header className="topbar"><Brand /></header>
      <main className="staff-signin vendor-signin">
        <div className="staff-signin-shell">
        <div className="staff-signin-intro">
          <h1>Log In</h1>
          <p>Sign in with your vendor email and password.</p>
        </div>
        <div className="staff-signin-card stack">
          {sessionError && <div className="field-error" role="alert">
            <p>{sessionError}</p>
            <button type="button" className="btn small" onClick={refresh}>Retry session check</button>
          </div>}
          {loc.state?.applicationResult === 'pending' && <div className="alert-warn" role="status">Your documents are under review by the admin team. You can sign in after your account is approved.</div>}
          {loc.state?.applicationResult === 'approved' && <div className="alert-ok" role="status">Your application is approved. Sign in to continue.</div>}
          {loc.state?.applicationResult === 'rejected' && <div className="alert-error" role="status">Your application needs changes. Sign in to update it.</div>}
          {loc.state?.passwordResetComplete && <div className="alert-ok" role="status">Password updated. Sign in with your new password.</div>}
          <form onSubmit={signIn} className="stack" noValidate>
            <div><label htmlFor="vendor-email">Email address</label><input id="vendor-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
            <div><div className="staff-signin-label"><label htmlFor="vendor-password">Password</label><Link className="staff-signin-forgot" to="/forgot-password">Forgot password?</Link></div><div className="password-field"><input id="vendor-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button></div></div>
            {err && <div className="field-error" role="alert">{err}</div>}
            {limit.seconds > 0 && <div className="field-error" role="status">{limit.timerText}</div>}
            <button className="btn primary block" disabled={busy || limit.seconds > 0}>{busy ? 'Signing in…' : 'Log In'}</button>
          </form>
          <p className="small">New vendor? <Link to="/register">Create an account</Link></p>
        </div>
        <footer className="staff-signin-footer vendor-signin-footer">
          <Link to="/admin">Staff Login</Link>
        </footer>
        </div>
      </main>
    </div>
  );
}
