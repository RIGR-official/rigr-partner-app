import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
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
  useEffect(() => { if (wait <= 0) return undefined; const id = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(id); }, [wait]);

  if (!loading && session && profile) {
    return <Navigate to={profile.status === 'approved' ? '/app/equipment' : profile.status === 'pending' || profile.status === 'suspended' ? '/app/status' : '/register'} replace />;
  }

  const send = async (e) => {
    e?.preventDefault();
    const m = normMobile(mobile);
    if (!m) { setErr('Enter a 10-digit Indian mobile number.'); return; }
    setBusy(true); setErr('');
    try {
      if (DEMO) {
        // Dev / testing mode bypass: log in immediately without OTP
        await db.auth.verifyOtp(m, '123456');
        nav('/login', { replace: true });
        return;
      }
      await db.auth.sendOtp(m); setSent(true); setWait(30);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const verify = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await db.auth.verifyOtp(normMobile(mobile), code.trim()); nav('/login', { replace: true }); } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <div>
      <DemoFlag />
      <header className="topbar"><Brand /><LangSwitch /></header>
      <main className="wrap nobar stack">
        <h1>{sp.get('join') ? t('Join with your mobile number') : t('Log in')}</h1>
        {DEMO && (
          <div className="card stack" style={{ background: '#f0fdf4', borderColor: '#86efac', borderStyle: 'solid', borderWidth: '1px' }}>
            <strong>⚡ Dev Bypass (Testing / Development)</strong>
            <p className="small muted" style={{ margin: 0 }}>Skip login and OTP to enter immediately.</p>
            <div className="row" style={{ gap: '.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn primary" style={{ flex: 1, minWidth: '130px' }} onClick={async () => {
                await db.auth.bypassLogin('owner');
                nav('/login', { replace: true });
              }}>
                ⚡ Log in as Owner
              </button>
              <button type="button" className="btn" style={{ flex: 1, minWidth: '130px' }} onClick={async () => {
                await db.auth.bypassLogin('admin');
                nav('/admin', { replace: true });
              }}>
                ⚡ Log in as Admin
              </button>
            </div>
          </div>
        )}
        {!sent ? (
          <form onSubmit={send} className="stack" noValidate>
            <div><label htmlFor="mob">{t('Mobile number')}</label><input id="mob" type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXXXXXXX" value={mobile} onChange={(e) => setMobile(e.target.value)} /><p className="hint">Code comes on WhatsApp.</p></div>
            {err && <div className="field-error" role="alert">{err}</div>}
            <button className="btn primary block" disabled={busy}>{busy ? '...' : t('Send code')}</button>
            {sp.get('join') && (<div className="card"><strong>Keep Ready</strong><ul className="small" style={{ margin: '.3rem 0 0', paddingLeft: '1.1rem' }}><li>PAN and GST (photo)</li><li>Cancelled cheque</li><li>Address proof</li></ul></div>)}
          </form>
        ) : (
          <form onSubmit={verify} className="stack" noValidate>
            <p>Code sent to +{normMobile(mobile)}. {DEMO && <strong>Demo code: 123456</strong>}</p>
            <div><label htmlFor="otp">6-digit code</label><input id="otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></div>
            {err && <div className="field-error" role="alert">{err}</div>}
            <button className="btn primary block" disabled={busy || code.length < 6}>{busy ? '...' : t('Verify')}</button>
            <button type="button" className="btn block" disabled={wait > 0 || busy} onClick={send}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</button>
          </form>
        )}
        <p className="small muted center"><Link to="/admin">RIGR staff login</Link></p>
      </main>
    </div>
  );
}
