import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { DEMO } from '../lib/config.js';
import { normMobile } from '../lib/validate.js';
import { t, useLang } from '../lib/i18n.js';
import { useAuth } from '../lib/auth.jsx';
import { Brand, DemoFlag } from '../components/ui.jsx';

export default function Login() {
  useLang();
  const { session, profile, loading, sessionError, refresh } = useAuth();
  const [sp] = useSearchParams();
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [method, setMethod] = useState(sp.get('join') || sp.get('setup') ? 'otp' : 'email');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const nav = useNavigate();
  const loc = useLocation();
  const notificationReturn = loc.state?.notificationReturn;
  const afterLogin = typeof notificationReturn === 'string' && /^\/app\/(me|parking|equipment|community\/t\/[a-f0-9-]+)\?notification=/i.test(notificationReturn) ? notificationReturn : '/app/equipment';
  useEffect(() => { if (wait <= 0) return undefined; const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id); }, [wait]);

  if (!loading && session && profile) {
    if (profile.role === 'admin' || profile.role === 'super_admin') {
      return <Navigate to={profile.alias_id ? afterLogin : '/app/choose-username'} replace />;
    }
    if (profile.status === 'approved') return <Navigate to={sp.get('setup') ? '/register?setup=email' : afterLogin} replace />;
    if (profile.status === 'pending' || profile.status === 'suspended') return <Navigate to="/app/status" replace />;
    if (profile.status === 'rejected') return <Navigate to="/register" replace />;
    if (sp.get('join') || loc.state?.verified) return <Navigate to="/register" replace />;
  }

  const send = async (e) => {
    e?.preventDefault();
    const m = normMobile(mobile);
    if (!m) { setErr('Enter a 10-digit Indian mobile number.'); return; }
    setBusy(true); setErr('');
    try {
      await db.auth.sendOtp(m); setSent(true); setWait(30);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const verify = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await db.auth.verifyOtp(normMobile(mobile), code.trim(), { join: !!sp.get('join') });
      nav(sp.get('join') ? '/register' : sp.get('setup') ? '/register?setup=email' : '/login', { replace: true, state: { verified: true, notificationReturn } });
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const emailLogin = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const session = await db.auth.vendorLogin(email, password);
      const [vendorProfile] = await db.from('profiles').select({ eq: { id: session.user.id } });
      if (!vendorProfile) {
        await db.auth.signOut();
        throw new Error('Your vendor profile could not be found. Please contact RIGR support.');
      }
      if (vendorProfile.role !== 'admin' && vendorProfile.role !== 'super_admin' && vendorProfile.status !== 'approved') {
        await db.auth.signOut();
        if (vendorProfile.status === 'pending' || vendorProfile.status === 'suspended') {
          throw new Error('Your documents are under review. You can sign in after an admin approves your account.');
        }
        nav('/register', { replace: true });
      }
    }
    catch (x) { setErr(/invalid/i.test(x.message) ? 'Email or password is not correct.' : x.message); }
    setBusy(false);
  };

  return (
    <div className="auth-page">
      <DemoFlag />
      <header className="topbar"><Brand /></header>
      <main className="staff-signin vendor-signin">
        <div className="staff-signin-shell">
        <div className="staff-signin-intro">
          <h1>{sp.get('join') ? t('Join with your mobile number') : t('Log in')}</h1>
          <p>{method === 'email' ? 'Sign in to manage equipment & bookings.' : !sent ? 'Verify your mobile number on WhatsApp.' : `Code sent to +${normMobile(mobile)}`}</p>
        </div>
        <div className="staff-signin-card stack">
          {sessionError && <div className="field-error" role="alert">
            <p>{sessionError}</p>
            <button type="button" className="btn small" onClick={refresh}>Retry session check</button>
          </div>}
          {loc.state?.passwordResetComplete && <div className="alert-ok" role="status">Your password was updated. Sign in with the new password.</div>}
          {!sp.get('join') && <div className="staff-signin-tabs" role="group" aria-label="Login method">
            <button type="button" aria-pressed={method === 'email'} disabled={busy} onClick={() => { setMethod('email'); setErr(''); }}>Email &amp; Password</button>
            <button type="button" aria-pressed={method === 'otp'} disabled={busy} onClick={() => { setMethod('otp'); setErr(''); }}>WhatsApp OTP</button>
          </div>}
          {loc.state?.applicationResult === 'pending' && <div className="alert-warn" role="status">Your documents are under review by the admin team. You can sign in after your account is approved.</div>}
          {loc.state?.applicationResult === 'approved' && <div className="alert-ok" role="status">Your application is approved. Log in with your registered mobile number to continue.</div>}
          {loc.state?.applicationResult === 'rejected' && <div className="alert-error" role="status">Your application needs changes. Log in with your registered mobile number to update it.</div>}
          {method === 'email' && !sp.get('join') ? (
            <form key="email" onSubmit={emailLogin} className="stack staff-signin-email" noValidate>
              <div><label htmlFor="vendor-email">Email</label><input id="vendor-email" type="email" autoComplete="username" placeholder="vendor@company.in" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div>
                <div className="staff-signin-label"><label htmlFor="vendor-password">Password</label><Link className="staff-signin-forgot" to="/forgot-password">Forgot password?</Link></div>
                <div className="password-field">
                  <input id="vendor-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" required value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" />{showPassword && <path d="m3 3 18 18" />}</svg>
                  </button>
                </div>
              </div>
              {err && <div className="field-error" role="alert">{err}</div>}
              <button className="btn primary block" disabled={busy || !email.trim() || !password}>{busy ? 'Signing in…' : 'Log in'} <span aria-hidden="true">→</span></button>
              <Link className="btn login-register-button" to="/register">Register</Link>
            </form>
          ) : !sent ? (
            <form key="mobile" onSubmit={send} className="stack staff-signin-otp" noValidate>
              <div>
                <label htmlFor="mob">{t('Mobile number')}</label>
                <div className="auth-phone-wrap">
                  <span className="auth-cc">+91</span>
                  <input id="mob" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={mobile} onChange={(e) => setMobile(e.target.value)} />
                </div>
              </div>
              {err && <div className="field-error" role="alert">{err}</div>}
              <button className="btn primary block" disabled={busy}>{busy ? '...' : t('Send code')}</button>
            </form>
          ) : (
            <form key="code" onSubmit={verify} className="stack staff-signin-otp" noValidate>
              {DEMO && <div className="alert-ok small">Demo code: <strong>123456</strong></div>}
              <div>
                <label htmlFor="otp">6-digit code</label>
                <input id="otp" className="auth-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
              </div>
              {err && <div className="field-error" role="alert">{err}</div>}
              <button className="btn primary block" disabled={busy || code.length < 6}>{busy ? '...' : t('Verify')}</button>
              <button type="button" className="btn block" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</button>
            </form>
          )}
        </div>
        <footer className="staff-signin-footer vendor-signin-footer">
          <Link to="/admin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4Z" /><path d="m9 12 2 2 4-4" /></svg> Staff Login</Link>
        </footer>
        </div>
      </main>
    </div>
  );
}
