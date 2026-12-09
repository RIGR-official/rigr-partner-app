import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db } from '../../lib/db.js';
import { DEMO } from '../../lib/config.js';
import { useAuth } from '../../lib/auth.jsx';
import { Brand, DemoFlag, Spinner, TabBar, useConfirm } from '../../components/ui.jsx';
import { evaluateHealth } from '../../../shared/health.js';
import { Owners, Machines, Technician, Operator, Parking, Chat, Photos, Expert, Orders, Settings, Users, useHeldCommunityContent } from './Queues.jsx';

const TABS = [
  ['owners', 'Owner approvals', Owners, ['super_admin', 'admin', 'kyc']],
  ['machines', 'Machine requests', Machines, ['super_admin', 'admin']],
  ['tech', 'Technician requests', Technician, ['super_admin', 'admin']],
  ['operator', 'Operator requests', Operator, ['super_admin', 'admin']],
  ['parking', 'Parking requests', Parking, ['super_admin', 'admin']],
  ['chat', 'Flagged chat', Chat, ['super_admin', 'admin', 'moderator']],
  ['users', 'Staff', Users, ['super_admin']],
  ['settings', 'Settings', Settings, ['super_admin', 'admin']],
];

export default function Admin() {
  const { session, profile, loading, mfa, isStaff, isSuperAdmin, refresh } = useAuth();
  const [sp] = useSearchParams();
  const [tab, setTab] = useState(() => sp.get('tab'));
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const recoveryLink = window.location.hash.includes('type=recovery') || new URLSearchParams(window.location.search).get('type') === 'recovery';
  useEffect(() => {
    if (recoveryLink) {
      try { localStorage.setItem('rigr_password_recovery', '1'); } catch { /* ignore */ }
    }
  }, [recoveryLink]);
  useEffect(() => { const t = sp.get('tab'); setTab(t || null); }, [sp]);
  const [confirm, confirmEl] = useConfirm();
  const handleOut = async () => {
    const ok = await confirm('Log out?', 'Are you sure you want to log out of Admin?', 'Log out');
    if (ok) db.auth.signOut();
  };
  const enabled = !!session && !!profile && isStaff && !!mfa?.aal2;
  const canReview = enabled && ['admin', 'super_admin', 'moderator'].includes(profile.role);
  const heldQueue = useHeldCommunityContent(canReview ? profile.id : null);
  const otherCounts = useAdminCounts(enabled);
  const counts = { ...otherCounts, chat: heldQueue.failed ? null : heldQueue.rows?.length };
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile || !isStaff) {
    if (!recoveryLink) {
      try { sessionStorage.removeItem('rigr_password_recovery'); localStorage.removeItem('rigr_password_recovery'); } catch { /* ignore */ }
    }
    return <StaffLogin notStaff={!!session && !!profile && !isStaff} />;
  }
  let recovery = recoveryLink;
  try {
    recovery = recovery || sessionStorage.getItem('rigr_password_recovery') === '1' || localStorage.getItem('rigr_password_recovery') === '1';
  } catch { /* ignore */ }
  if (recovery) return <PasswordRecovery mfa={mfa} refresh={refresh} />;
  if (!mfa?.aal2) return <TwoStep mfa={mfa} refresh={refresh} />;
  const allowed = TABS.filter((x) => x[3].includes(profile.role));
  const current = allowed.find((x) => x[0] === tab) || allowed[0];
  const View = current[2];
  return (
    <div className="admin">
      <DemoFlag />
      {confirmEl}
      <header className="topbar">
        <div className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
          <Brand to={null} />
          <span className={isSuperAdmin ? 'chip navbar-super-admin' : 'chip'} style={isSuperAdmin ? undefined : { background: 'rgba(255,255,255,0.16)', color: '#fff', fontSize: '.72rem', fontWeight: 700 }}>
            {profile.role === 'super_admin' ? 'Super Admin' : 'Admin'}
          </span>
        </div>
        {profile.role !== 'super_admin' && <div className="row">
          <button
            type="button"
            onClick={handleOut}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '.35rem', padding: '.35rem .8rem', borderRadius: 999, border: '1px solid rgba(255,255,255,0.28)', background: 'rgba(255,255,255,0.12)', color: '#fff', fontSize: '.8rem', fontWeight: 600, cursor: 'pointer' }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Log out
          </button>
        </div>}
      </header>
      <main className={`admin-content ${!tab ? 'admin-dashboard-content' : ''}`}>
        {!tab ? (
          <>
            <AdminDashboard counts={counts} setTab={setTab} onNewRegistration={() => setRegistrationOpen(true)} />
            {registrationOpen && <Owners me={profile} registrationOnly onRegistrationClose={() => setRegistrationOpen(false)} />}
          </>
        ) : current[0] === 'users' ? (
          <div key="users" className="admin-panel"><View me={profile} /></div>
        ) : (
          <AdminQueueDashboard counts={counts} setTab={setTab} current={current} View={View} heldQueue={heldQueue} me={profile} />
        )}
      </main>
      <TabBar isAdmin isSuperAdmin={isSuperAdmin} />
    </div>
  );
}

function AdminDashboard({ counts, setTab, onNewRegistration }) {
  const items = [
    ['owners', 'Owner Approvals', '♙'], ['machines', 'Machine Requests', '⚒'],
    ['tech', 'Technician Requests', '♙'], ['operator', 'Operator Requests', '▣'],
    ['parking', 'Parking Requests', 'P'], ['chat', 'Flagged Chat', '⚑'],
  ];
  const pending = items.reduce((sum, [key]) => sum + (counts[key] || 0), 0);
  return (
    <section className="admin-dashboard" aria-label="Admin requests dashboard">
      <div className="admin-dashboard-heading"><div><h1>Requests</h1><p>Select a queue to review</p></div><span className="admin-pending-badge">● {pending} pending</span></div>
      <div className="admin-request-grid">
        {items.map(([key, label, icon]) => <button key={key} type="button" className={`admin-request-tile ${key === 'owners' ? 'active' : ''}`} onClick={() => setTab(key)}><span className="admin-request-icon">{icon}</span><strong>{counts[key] ?? '…'}</strong><span>{label}</span></button>)}
      </div>
      <div className="admin-owner-heading"><h2>Owner Approvals</h2><button type="button" className="btn small primary" onClick={onNewRegistration}>+ New Registration</button></div>
      <div className="admin-owner-empty">{counts.owners ? <><strong>{counts.owners} owner approval{counts.owners === 1 ? '' : 's'} waiting.</strong><span>Open Owner Approvals to review the pending registrations.</span></> : <><strong>Nothing waiting.</strong><span>All owner registration approvals are up to date.</span></>}</div>
    </section>
  );
}

function AdminQueueDashboard({ counts, setTab, current, View, me, heldQueue }) {
  const items = [
    ['owners', 'Owner Approvals', '♙'], ['machines', 'Machine Requests', '⚒'],
    ['tech', 'Technician Requests', '♙'], ['operator', 'Operator Requests', '▣'],
    ['parking', 'Parking Requests', 'P'], ['chat', 'Flagged Chat', '⚑'],
  ];
  return (
    <section className="admin-dashboard admin-queue-dashboard" aria-label="Admin request queue">
      <div className="admin-dashboard-heading"><div><h1>Requests</h1><p>Select a queue to review</p></div><span className="admin-pending-badge">● {counts[current[0]] ?? '…'} pending</span></div>
      <div className="admin-request-grid">{items.map(([key, label, icon]) => <button key={key} type="button" className={`admin-request-tile ${key === current[0] ? 'active' : ''}`} onClick={() => setTab(key)}><span className="admin-request-icon">{icon}</span><strong>{counts[key] ?? '…'}</strong><span>{label}</span></button>)}</div>
      <div key={current[0]} className="admin-panel admin-queue-panel"><View me={me} heldQueue={heldQueue} /></div>
    </section>
  );
}

// Prompts the admin when something is running out or waiting too long. Checked on open and every 5 minutes.
function AdminAlerts({ go, role }) {
  const [alerts, setAlerts] = useState(null);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let on = true;
    const run = async () => {
      try {
        const [h, rows] = await Promise.all([db.rpc('admin_health'), role === 'admin' ? db.from('app_settings').select({}).catch(() => []) : Promise.resolve([])]);
        const limits = Object.fromEntries((rows || []).map((r) => [r.key, Number(r.value)]));
        if (on) setAlerts(evaluateHealth(h, limits));
      } catch { if (on) setAlerts([]); }
    };
    run(); const id = setInterval(run, 5 * 60 * 1000);
    return () => { on = false; clearInterval(id); };
  }, [role]);
  if (!alerts || alerts.length === 0) return null;
  const reds = alerts.filter((a) => a.level === 'red').length;
  return (
    <section className={`alerts ${reds ? 'red' : 'amber'}`} aria-label="Things that need attention">
      <button className="alerts-head" onClick={() => setOpen(!open)} aria-expanded={open}><strong>{reds ? '⚠ ' : ''}{alerts.length} {alerts.length === 1 ? 'thing needs' : 'things need'} your attention{reds ? ` (${reds} urgent)` : ''}</strong><span>{open ? 'Hide' : 'Show'}</span></button>
      {open && <ul>{alerts.map((a) => (
        <li key={a.key} className={a.level}><div><strong>{a.title}</strong>{a.detail && <div className="small">{a.detail}</div>}</div>{a.tab && <button className="btn small" onClick={() => go(a.tab)}>Open</button>}</li>
      ))}</ul>}
    </section>
  );
}

function useAdminCounts(enabled) {
  const [counts, setCounts] = useState({});
  useEffect(() => {
    if (!enabled) return undefined;
    let on = true;
    const run = async () => {
      const n = {};
      const c = async (key, table, eq, f) => { try { const r = await db.from(table).select({ eq, filter: f }); n[key] = r.length; } catch { n[key] = 0; } };
      await Promise.all([
        c('owners', 'profiles', { status: 'pending' }), c('machines', 'equipment', { status: 'pending' }),
        c('tech', 'technician_requests', { status: 'requested' }), c('operator', 'operator_requests', { status: 'requested' }),
        c('parking', 'parking_requests', { status: 'requested' }),
      ]);
      if (on) setCounts(n);
    };
    run();
    const off = db.subscribe(['profiles', 'equipment', 'technician_requests', 'operator_requests', 'parking_requests'], run);
    return () => { on = false; off(); };
  }, [enabled]);
  return counts;
}

function AdminKpis({ allowed, current, setTab, counts }) {
  const kpiKeys = ['owners', 'machines', 'tech', 'operator', 'parking', 'chat'];
  const items = allowed.filter(([k]) => kpiKeys.includes(k));
  if (!items.length) return null;
  return (
    <section className="admin-kpi-grid" aria-label="Pending summary">
      {items.map(([k, label]) => {
        const val = counts[k] ?? 0;
        return (
          <button
            key={k}
            type="button"
            className={`admin-kpi ${k === current ? 'active' : ''} ${val > 0 ? 'has-pending' : ''}`}
            onClick={() => setTab(k)}
          >
            <span className="admin-kpi-label">{label}</span>
            <span className="admin-kpi-val">{counts[k] ?? '…'}</span>
          </button>
        );
      })}
    </section>
  );
}

function AdminTabs({ allowed, current, setTab, counts }) {
  return (
    <nav className="admin-tabs" aria-label="Queues">
      {allowed.map(([k, label]) => (
        <button key={k} type="button" className={k === current ? 'active' : ''} onClick={() => setTab(k)}>
          <span>{label}</span>
          {counts[k] > 0 && <span className="count">{counts[k]}</span>}
        </button>
      ))}
    </nav>
  );
}

// ------------------------------------------------------------------ step 1: email and password
function StaffLogin({ notStaff }) {
  const [mode, setMode] = useState(DEMO ? 'otp' : 'email'); // 'email' | 'otp'
  const [showPassword, setShowPassword] = useState(false);
  const [f, setF] = useState({ email: '', password: '', mobile: '', code: '', sent: false, trust: false });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  const submitEmail = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await db.auth.staffLogin(f.email.trim(), f.password);
      try { sessionStorage.setItem('rigr_trust_pending', f.trust ? '1' : ''); } catch { /* ignore */ }
    } catch (x) { setErr(/invalid/i.test(x.message) ? 'Email or password is not right.' : x.message); }
    setBusy(false);
  };

  const requestReset = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      if (!f.email.trim()) throw new Error('Enter your admin email first.');
      if (DEMO) throw new Error('Password reset email is unavailable in Demo Mode.');
      await db.auth.resetPasswordForEmail(f.email.trim(), window.location.origin + '/admin');
      setErr('Please check your Gmail. A password reset link was sent there.');
    } catch (x) { setErr(x.message || 'Could not send the reset email.'); }
    setBusy(false);
  };

  const sendOtp = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const digits = f.mobile.replace(/\D/g, '').slice(-10);
      if (digits.length !== 10) throw new Error('Enter a valid 10-digit mobile number.');
      const mobile = `91${digits}`;
      const rows = await db.from('profiles').select({ eq: { mobile } }).catch(() => []);
      const allowed = (rows || []).some((p) => p.role === 'admin' || p.role === 'super_admin');
      if (!allowed) throw new Error('Not authorised for admin login.');
      await db.auth.sendOtp(mobile);
      setF((s) => ({ ...s, sent: true }));
    } catch (x) { setErr(x.message || 'Not authorised for admin login.'); }
    setBusy(false);
  };

  const verifyOtp = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const digits = f.mobile.replace(/\D/g, '').slice(-10);
      const mobile = `91${digits}`;
      await db.auth.verifyOtp(mobile, f.code.trim(), {});
      const rows = await db.from('profiles').select({ eq: { mobile } }).catch(() => []);
      const allowed = (rows || []).some((p) => p.role === 'admin' || p.role === 'super_admin');
      if (!allowed) {
        await db.auth.signOut().catch(() => {});
        throw new Error('Not authorised for admin login.');
      }
    } catch (x) { setErr(x.message || 'Not authorised for admin login.'); }
    setBusy(false);
  };

  return (
    <div className="auth-page">
      <DemoFlag />
      <header className="topbar"><Brand admin /></header>
      <section className="auth-banner">
        <div className="auth-banner-inner">
          <div className="auth-banner-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </div>
          <h1 style={{ whiteSpace: 'nowrap' }}>Admin Login</h1>
          <span className="auth-wa-pill">{mode === 'email' ? 'Operations Console' : (!f.sent ? 'WhatsApp Verification' : `Code sent to +91${f.mobile.replace(/\D/g, '').slice(-10)}`)}</span>
        </div>
      </section>
      <main className="auth-main">
        <div className="auth-card stack">
          {notStaff && <div className="alert-error">Not authorised for admin login.</div>}
          {true && (
            <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', background: '#f1f5f9', padding: '4px', borderRadius: 12 }}>
              <div aria-hidden="true" style={{ position: 'absolute', top: 4, bottom: 4, left: 4, width: 'calc(50% - 4px)', borderRadius: 9, background: '#fff', boxShadow: '0 1px 3px rgba(15,23,42,0.08)', transform: mode === 'email' ? 'translateX(0%)' : 'translateX(100%)', transition: 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)' }} />
              <button type="button" onClick={() => { setMode('email'); setErr(''); }} style={{ position: 'relative', zIndex: 1, padding: '.45rem', borderRadius: 9, border: 'none', fontWeight: 700, cursor: 'pointer', background: 'transparent', color: mode === 'email' ? '#0f172a' : '#000', transition: 'color 0.2s ease' }}>Email &amp; Password</button>
              <button type="button" onClick={() => { setMode('otp'); setErr(''); }} style={{ position: 'relative', zIndex: 1, padding: '.45rem', borderRadius: 9, border: 'none', fontWeight: 700, cursor: 'pointer', background: 'transparent', color: mode === 'otp' ? '#0f172a' : '#000', transition: 'color 0.2s ease' }}>Mobile &amp; OTP</button>
            </div>
          )}
          {DEMO && <div className="alert-ok small">Demo Admin: <strong>9999900000</strong> · Super Admin: <strong>9999900001</strong> · Code: <strong>123456</strong></div>}
          <div style={{ overflow: 'hidden' }}>
            <div style={{ display: 'flex', width: '200%', transform: mode === 'email' ? 'translateX(0%)' : 'translateX(-50%)', transition: 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)' }}>
              {(
                <form onSubmit={submitEmail} className="stack" style={{ width: '50%', flexShrink: 0, paddingRight: 2 }}>
                  <div><label htmlFor="ae">Email</label><input id="ae" type="email" autoComplete="username" placeholder="admin@rigr.in" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
                  <div><label htmlFor="ap">Password</label><div className="password-field"><input id="ap" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 4.2A10.8 10.8 0 0 1 12 4c5.2 0 8.7 4 10 8a12.7 12.7 0 0 1-2.3 4.1M6.2 6.2C4.4 7.4 3.2 9.2 2 12c1.3 4 4.8 8 10 8 1.4 0 2.7-.3 3.9-.8" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" /></svg>}</button></div></div>
                  {err && <div className={err.startsWith('Please check your Gmail') ? 'alert-ok small' : 'field-error'} role="alert">{err}</div>}
                  <button type="button" className="linkbtn" onClick={() => { setForgot(true); setErr(''); }}>Forgot password?</button>
                  <button className="btn primary block" disabled={busy}>{busy ? '...' : 'Continue'}</button>
                </form>
              )}
              <form onSubmit={f.sent ? verifyOtp : sendOtp} className="stack" style={{ width: '50%', flexShrink: 0, paddingLeft: 2 }}>
                <div>
                  <label htmlFor="am">Mobile number</label>
                  <div className="auth-phone-wrap">
                    <span className="auth-cc">+91</span>
                    <input id="am" type="tel" inputMode="numeric" placeholder="98XXXXXXXX" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} disabled={f.sent} />
                  </div>
                </div>
                {f.sent && <div><label htmlFor="ac">6-digit code</label><input id="ac" className="auth-otp-input" inputMode="numeric" maxLength={6} placeholder="••••••" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} autoFocus /></div>}
                {err && <div className="field-error" role="alert">{err}</div>}
                <button className="btn primary block" disabled={busy}>{busy ? '...' : (f.sent ? 'Verify & Log In' : 'Send code')}</button>
              </form>
            </div>
          </div>
          {forgot && <form onSubmit={requestReset} className="stack" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '.8rem' }}>
            <strong>Reset admin password</strong>
            <p className="small muted" style={{ margin: 0 }}>We will email a secure reset link. After opening it, verify your authenticator app code before setting a new password.</p>
            <button className="btn small" disabled={busy}>{busy ? 'Sending...' : 'Send reset email'}</button>
          </form>}
          <div className="auth-foot" style={{ display: 'flex', justifyContent: 'center', paddingTop: '.5rem', borderTop: '1px solid #f1f5f9' }}>
            <Link to="/login" style={{ display: 'inline-flex', alignItems: 'center', gap: '.4rem', padding: '.45rem .95rem', borderRadius: 999, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#334155', fontSize: '.82rem', fontWeight: 600, textDecoration: 'none' }}>Login</Link>
          </div>
        </div>
      </main>
    </div>
  );
}

// ------------------------------------------------------------------ step 2: authenticator code
function TwoStep({ mfa, refresh }) {
  const [enroll, setEnroll] = useState(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!mfa || mfa.enrolled) return undefined;
    let active = true;
    const setup = async () => {
      try {
        const pending = (mfa.factors || []).find((factor) => factor.factor_type === 'totp' && factor.status !== 'verified');
        if (pending) await db.auth.mfaUnenroll(pending.id);
        const next = await db.auth.mfaEnroll();
        if (active) setEnroll(next);
      } catch (e) {
        if (active) setErr(e.message || 'Could not create the authenticator setup code.');
      }
    };
    setup();
    return () => { active = false; };
  }, [mfa]);
  const verify = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await db.auth.mfaVerify(code.trim(), enroll?.id);
      let trust = false; try { trust = !!sessionStorage.getItem('rigr_trust_pending'); sessionStorage.removeItem('rigr_trust_pending'); } catch { /* ignore */ }
      if (trust) await db.auth.trustDevice();
      await refresh();
    } catch (x) { setErr('That code did not work. Check the time on your phone and try the newest code.'); }
    setBusy(false);
  };
  return (
    <main className="wrap nobar stack" style={{ maxWidth: 420, margin: '0 auto', paddingTop: '2rem' }}>
      <DemoFlag />
      <h1>Two-step verification</h1>
      {enroll ? (
        <div className="stack">
          <p>Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator or similar), then enter the 6-digit code.</p>
          <img alt="QR code to set up the authenticator app" src={enroll.totp?.qr_code} style={{ width: 200, height: 200, background: '#fff' }} />
          <p className="small muted">Cannot scan? Enter this key: <code>{enroll.totp?.secret}</code></p>
        </div>
      ) : <p>Open your authenticator app and enter the current 6-digit code.</p>}
      <form onSubmit={verify} className="stack">
        <input aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        {err && <div className="field-error" role="alert">{err}</div>}
        <button className="btn primary block" disabled={busy || code.length < 6}>Verify</button>
      </form>
      <button className="linkbtn" onClick={() => db.auth.signOut()}>Use a different account</button>
    </main>
  );
}

function PasswordRecovery({ mfa, refresh }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [verified, setVerified] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const verify = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await db.auth.mfaVerify(code.trim(), mfa?.factors?.find((f) => f.status === 'verified')?.id);
      setVerified(true);
    } catch { setErr('That authenticator code is not valid.'); }
    setBusy(false);
  };
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      if (password.length < 8) throw new Error('Password must be at least 8 characters.');
      if (password !== confirm) throw new Error('Passwords do not match.');
      await db.auth.updatePassword(password);
      sessionStorage.removeItem('rigr_password_recovery');
      localStorage.removeItem('rigr_password_recovery');
      await refresh();
    } catch (x) { setErr(x.message || 'Could not update the password.'); }
    setBusy(false);
  };
  return <main className="wrap nobar stack" style={{ maxWidth: 420, margin: '0 auto', paddingTop: '2rem' }}>
    <DemoFlag />
    <h1>Reset admin password</h1>
    {!verified ? <form onSubmit={verify} className="stack">
      <p>Enter the current 6-digit code from your authenticator app to continue.</p>
      <input aria-label="Authenticator app code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
      {err && <div className="field-error" role="alert">{err}</div>}
      <button className="btn primary block" disabled={busy || code.length < 6}>{busy ? 'Verifying...' : 'Verify code'}</button>
    </form> : <form onSubmit={save} className="stack">
      <p>Your authenticator code was verified. Choose a new password.</p>
      <input type="password" autoComplete="new-password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <input type="password" autoComplete="new-password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {err && <div className="field-error" role="alert">{err}</div>}
      <button className="btn primary block" disabled={busy}>{busy ? 'Saving...' : 'Save new password'}</button>
    </form>}
    <button className="linkbtn" onClick={() => db.auth.signOut()}>Cancel</button>
  </main>;
}
