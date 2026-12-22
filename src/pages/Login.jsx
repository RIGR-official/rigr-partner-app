import { useRef, useState } from 'react';
import { ArrowRight, CircleAlert, LoaderCircle, ShieldCheck, Smartphone } from 'lucide-react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useLang } from '../lib/i18n.js';
import { useAuth } from '../lib/auth.jsx';
import { normMobile } from '../lib/validate.js';
import { useOtpCooldown } from '../lib/useOtpCooldown.js';
import { Brand, DemoFlag, LangSwitch } from '../components/ui.jsx';

export default function Login() {
  useLang();
  const { session, profile, loading, sessionError, refresh } = useAuth();
  const [params] = useSearchParams();
  const joining = params.get('join') === '1';
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pending = useRef(false);
  const [wait, startCooldown] = useOtpCooldown();
  const loc = useLocation();
  const notificationReturn = loc.state?.notificationReturn;
  const afterLogin = typeof notificationReturn === 'string' && /^\/app\/(me|parking|equipment|community\/t\/[a-f0-9-]+)\?notification=/i.test(notificationReturn) ? notificationReturn : '/app/equipment';

  if (joining && !session) return <Navigate to="/register" replace />;

  if (!loading && session && profile) {
    if (['admin', 'super_admin'].includes(profile.role)) return <Navigate to={profile.alias_id ? afterLogin : '/app/choose-username'} replace />;
    if (profile.status === 'approved') return <Navigate to={afterLogin} replace />;
    if (['pending', 'suspended'].includes(profile.status)) return <Navigate to="/app/status" replace />;
    if (['draft', 'rejected'].includes(profile.status)) return <Navigate to="/register" replace />;
  }

  const send = async (event) => {
    event?.preventDefault();
    if (pending.current || wait > 0) return;
    const number = normMobile(mobile);
    if (!number) { setErr('Enter a 10-digit Indian mobile number.'); return; }
    pending.current = true; setBusy(true); setErr('');
    try {
      await db.auth.sendOtp(number);
      setSent(true); setCode(''); startCooldown();
    } catch (error) {
      setErr(error.message || 'Could not send the WhatsApp code. Please try again shortly.');
      if (error.retryAfter) startCooldown(error.retryAfter);
    } finally { pending.current = false; setBusy(false); }
  };
  const verify = async (event, value = code) => {
    event?.preventDefault();
    if (pending.current || !/^\d{6}$/.test(value)) return;
    pending.current = true; setBusy(true); setErr('');
    try {
      await db.auth.verifyOtp(normMobile(mobile), value, { join: joining });
      // The profile-based Navigate above handles all destinations, including notification returns.
      await refresh();
    } catch (error) { setErr(error.message || 'Could not verify the code.'); }
    finally { pending.current = false; setBusy(false); }
  };

  return <div className="owner-auth">
    <DemoFlag />
    <header className="topbar"><Brand /><LangSwitch /></header>
    <main className="owner-login">
      <div className="owner-login-panel">
        <div className="owner-login-photo" aria-hidden="true" />
        <div className="owner-login-form stack">
          <div className="owner-login-title">
            <h1>{joining ? 'Register' : 'Vendor login'}</h1>
            <p aria-live="polite">{sent ? <>WhatsApp code sent to +{normMobile(mobile)}</> : 'Verify your mobile number on WhatsApp.'}</p>
          </div>
          {sessionError && <div className="field-error" role="alert"><p>{sessionError}</p><button type="button" className="btn small" onClick={refresh}>Retry session check</button></div>}
          {loc.state?.applicationResult === 'pending' && <div className="alert-warn" role="status">Your documents are under review by the admin team.</div>}
          {loc.state?.applicationResult === 'approved' && <div className="alert-ok" role="status">Your application is approved. Sign in to continue.</div>}
          <form onSubmit={sent ? verify : send} className="stack" noValidate>
            <div>
              <label htmlFor="vendor-mobile">Mobile number</label>
              <div className="auth-phone-wrap">
                <span className="auth-cc"><Smartphone size={17} aria-hidden="true" />+91</span>
                <input id="vendor-mobile" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98XXXXXXXX" value={mobile} readOnly={sent} disabled={busy} onChange={(event) => setMobile(event.target.value)} required />
              </div>
            </div>
            {sent && <div><div className="otp-code-heading"><label htmlFor="vendor-otp">6-digit WhatsApp code</label><span aria-live="polite">{wait > 0 ? `Resend in ${wait}s` : 'You can resend now'}</span></div><input id="vendor-otp" className="auth-otp-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} disabled={busy} onChange={(event) => { const value = event.target.value.replace(/\D/g, '').slice(0, 6); setCode(value); if (value.length === 6) void verify(null, value); }} autoFocus /></div>}
            {err && <div className="field-error" role="alert"><CircleAlert aria-hidden="true" size={18} />{err}</div>}
            <button className="btn primary block" disabled={busy || (sent ? code.length !== 6 : wait > 0)}>
              {busy ? (sent ? 'Verifying…' : 'Sending…') : sent ? 'Verify Code' : wait > 0 ? `Wait ${wait}s` : 'Send Code'}
              {busy ? <LoaderCircle className="owner-auth-loader" size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
            </button>
            {sent && <><button type="button" className="btn block" disabled={busy || wait > 0} onClick={send}>Resend Code</button><button type="button" className="linkbtn" disabled={busy} onClick={() => { setSent(false); setCode(''); setErr(''); }}>Change mobile number</button></>}
          </form>
          <p className="owner-login-register">New vendor? <Link to="/register">Register</Link></p>
        </div>
      </div>
      <footer><Link to="/admin"><ShieldCheck aria-hidden="true" size={16} />RIGR staff login</Link></footer>
    </main>
  </div>;
}
