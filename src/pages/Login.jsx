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
  const { session, profile, loading } = useAuth();
  const [sp] = useSearchParams();
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [method, setMethod] = useState(sp.get('join') || sp.get('setup') ? 'otp' : 'email');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => { if (wait <= 0) return undefined; const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id); }, [wait]);

  if (!loading && session && profile) {
    if (profile.role === 'admin' || profile.role === 'super_admin') {
      return <Navigate to={profile.alias_id ? '/app/equipment' : '/app/choose-username'} replace />;
    }
    if (profile.status === 'approved') return <Navigate to={sp.get('setup') ? '/register?setup=email' : '/app/equipment'} replace />;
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
      nav(sp.get('join') ? '/register' : sp.get('setup') ? '/register?setup=email' : '/login', { replace: true, state: { verified: true } });
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const emailLogin = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const session = await (method === 'staff' ? db.auth.staffLogin(email, password) : db.auth.vendorLogin(email, password));
      const [vendorProfile] = await db.from('profiles').select({ eq: { id: session.user.id } });
      if (!vendorProfile) {
        await db.auth.signOut();
        throw new Error('Your vendor profile could not be found. Please contact RIGR support.');
      }
      if (method === 'staff' && !['admin', 'super_admin'].includes(vendorProfile.role)) {
        await db.auth.signOut();
        throw new Error('Staff login is only for Admin and Super Admin accounts.');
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
      <section className="auth-banner">
        <div className="auth-banner-inner">
          <div className="auth-banner-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </div>
          <h1>{sp.get('join') ? t('Join with your mobile number') : t('Log in')}</h1>
          <span className="auth-wa-pill">{method === 'email' ? 'Vendor email sign in' : !sent ? 'WhatsApp Verification' : `Code sent to +${normMobile(mobile)}`}</span>
        </div>
      </section>
      <main className="auth-main">
        <div className="auth-card stack">
          {loc.state?.passwordResetComplete && <div className="alert-ok" role="status">Your password was updated. Sign in with the new password.</div>}
          {!sp.get('join') && <div className="login-method-switch" role="tablist" aria-label="Login method">
            <button type="button" role="tab" aria-selected={method === 'email'} className={method === 'email' ? 'active' : ''} onClick={() => { setMethod('email'); setErr(''); }}>Email &amp; Password</button>
            <button type="button" role="tab" aria-selected={method === 'otp'} className={method === 'otp' ? 'active' : ''} onClick={() => { setMethod('otp'); setErr(''); }}>WhatsApp OTP</button>
          </div>}
          {loc.state?.applicationResult === 'pending' && <div className="alert-warn" role="status">Your documents are under review by the admin team. You can sign in after your account is approved.</div>}
          {loc.state?.applicationResult === 'approved' && <div className="alert-ok" role="status">Your application is approved. Log in with your registered mobile number to continue.</div>}
          {loc.state?.applicationResult === 'rejected' && <div className="alert-error" role="status">Your application needs changes. Log in with your registered mobile number to update it.</div>}
          {method === 'email' && !sp.get('join') ? (
            <form onSubmit={emailLogin} className="stack" noValidate>
              <div><label htmlFor="vendor-email">Email</label><input id="vendor-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div><label htmlFor="vendor-password">Password</label><input id="vendor-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              {err && <div className="field-error" role="alert">{err}</div>}
              <Link className="login-forgot-link" to="/forgot-password">Forgot password?</Link>
              <button className="btn primary block" disabled={busy || !email.trim() || !password}>{busy ? 'Signing in…' : 'Log in'}</button>
              <Link className="btn login-register-button" to="/register">Register</Link>
            </form>
          ) : !sent ? (
            <form onSubmit={send} className="stack" noValidate>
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
            <form onSubmit={verify} className="stack" noValidate>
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
          {method === 'otp' && !sp.get('join') && <p className="small muted" style={{ textAlign: 'center', margin: 0 }}>Want to add email sign-in? <Link to="/login?setup=email">Set it up after verifying your OTP.</Link></p>}
          <div className="auth-foot" style={{ display: 'flex', justifyContent: 'center', paddingTop: '.5rem', borderTop: '1px solid #f1f5f9' }}>
            <Link to="/admin" style={{ display: 'inline-flex', alignItems: 'center', gap: '.4rem', padding: '.45rem .95rem', borderRadius: 999, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#334155', fontSize: '.82rem', fontWeight: 600, textDecoration: 'none' }}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
              Staff Login
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
