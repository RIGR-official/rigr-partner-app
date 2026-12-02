import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { DEMO } from '../lib/config.js';
import { normMobile } from '../lib/validate.js';
import { t, useLang } from '../lib/i18n.js';
import { useAuth } from '../lib/auth.jsx';
import { Brand, DemoFlag, LangSwitch } from '../components/ui.jsx';

export default function Login() {
  useLang();
  const { session, profile, loading } = useAuth();
  const [sp] = useSearchParams();
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => { if (wait <= 0) return undefined; const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id); }, [wait]);

  if (!loading && session && profile) {
    if (profile.role === 'admin' || profile.role === 'super_admin') return <Navigate to="/admin" replace />;
    if (profile.status === 'approved') return <Navigate to="/app/equipment" replace />;
    if (profile.status === 'pending' || profile.status === 'suspended') return <Navigate to="/app/status" replace />;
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
      nav(sp.get('join') ? '/register' : '/login', { replace: true, state: { verified: true } });
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <div className="auth-page">
      <DemoFlag />
      <header className="topbar"><Brand /><LangSwitch /></header>
      <section className="auth-banner">
        <div className="auth-banner-inner">
          <div className="auth-banner-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </div>
          <h1>{sp.get('join') ? t('Join with your mobile number') : t('Log in')}</h1>
          <span className="auth-wa-pill">{!sent ? 'WhatsApp Verification' : `Code sent to +${normMobile(mobile)}`}</span>
        </div>
      </section>
      <main className="auth-main">
        <div className="auth-card stack">
          {!sent ? (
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
          <div className="auth-foot">

          </div>
        </div>
      </main>
    </div>
  );
}
