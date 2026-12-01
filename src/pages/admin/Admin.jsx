import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../../lib/db.js';
import { DEMO } from '../../lib/config.js';
import { useAuth } from '../../lib/auth.jsx';
import { Brand, DemoFlag, Spinner } from '../../components/ui.jsx';
import { evaluateHealth } from '../../../shared/health.js';
import { Owners, Machines, Technician, Operator, Parking, Chat, Photos, Expert, Orders, Settings } from './Queues.jsx';

const TABS = [
  ['owners', 'Owner approvals', Owners, ['admin', 'kyc']],
  ['machines', 'Machine requests', Machines, ['admin']],
  ['tech', 'Technician requests', Technician, ['admin']],
  ['operator', 'Operator requests', Operator, ['admin']],
  ['parking', 'Parking requests', Parking, ['admin']],
  ['chat', 'Flagged chat', Chat, ['admin', 'moderator']],
  ['photos', 'Flagged photos', Photos, ['admin']],
  ['expert', 'Expert questions', Expert, ['admin', 'moderator', 'expert']],
  ['orders', 'Orders and advices', Orders, ['admin']],
  ['settings', 'Settings', Settings, ['admin']],
];

export default function Admin() {
  const { session, profile, loading, mfa, isStaff, refresh } = useAuth();
  const [tab, setTab] = useState(null);
  const counts = useAdminCounts(!!session && !!profile && isStaff && !!mfa?.aal2);
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile || !isStaff) return <StaffLogin notStaff={!!session && !!profile && !isStaff} />;
  if (!mfa?.aal2) return <TwoStep mfa={mfa} refresh={refresh} />;
  const allowed = TABS.filter((x) => x[3].includes(profile.role));
  const current = allowed.find((x) => x[0] === tab) || allowed[0];
  const View = current[2];
  return (
    <div className="admin">
      <DemoFlag />
      <header className="topbar"><Brand to={null} admin /><div className="row"><button className="linkbtn" onClick={() => db.auth.signOut()}>Log out</button></div></header>
      <div className="admin-sidebar">
        <AdminTabs allowed={allowed} current={current[0]} setTab={setTab} counts={counts} />
      </div>
      <main className="admin-content">
        <AdminAlerts go={setTab} role={profile.role} />
        <AdminKpis allowed={allowed} current={current[0]} setTab={setTab} counts={counts} />
        <div key={current[0]} className="admin-panel"><View me={profile} /></div>
      </main>
    </div>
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
        c('parking', 'parking_requests', { status: 'requested' }), c('chat', 'threads', { status: 'held' }), c('photos', 'equipment_photos', { flagged: true }),
      ]);
      try { n.chat += (await db.from('messages').select({ eq: { status: 'held' } })).length; } catch { /* ignore */ }
      if (on) setCounts(n);
    };
    run();
    const off = db.subscribe(['profiles', 'equipment', 'technician_requests', 'operator_requests', 'parking_requests', 'threads', 'messages', 'equipment_photos'], run);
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
            <span className="admin-kpi-val">{val}</span>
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
  const [f, setF] = useState({ email: '', password: '', trust: false });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await db.auth.staffLogin(f.email.trim(), f.password);
      try { sessionStorage.setItem('rigr_trust_pending', f.trust ? '1' : ''); } catch { /* ignore */ }
    } catch (x) { setErr(/invalid/i.test(x.message) ? 'Email or password is not right.' : x.message); }
    setBusy(false);
  };
  return (
    <main className="wrap nobar stack" style={{ maxWidth: 420, margin: '0 auto', paddingTop: '2rem' }}>
      <DemoFlag />
      <Brand to={null} admin onLight />
      <h1>Staff Login</h1>
      {notStaff && <div className="alert-error">This account is not a staff account.</div>}
      <div className="card stack" style={{ background: '#f0fdf4', borderColor: '#86efac', borderStyle: 'solid', borderWidth: '1px' }}>
        <strong>⚡ Dev Bypass: Admin</strong>
        <p className="small muted" style={{ margin: 0 }}>Jump directly into the Admin dashboard with MFA satisfied.</p>
        <button type="button" className="btn primary block" onClick={async () => { if (db.auth.bypassLogin) await db.auth.bypassLogin('admin'); else { localStorage.removeItem('rigr_demo_logged_out'); sessionStorage.setItem('rigr_demo_aal2', '1'); localStorage.setItem('rigr_demo_session', 'u_admin'); window.dispatchEvent(new Event('rigr-auth')); } }}>
          ⚡ Enter Admin Panel Immediately →
        </button>
      </div>
      <form onSubmit={submit} className="stack">
        <div><label htmlFor="ae">Email</label><input id="ae" type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div><label htmlFor="ap">Password</label><input id="ap" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
        <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" checked={f.trust} onChange={(e) => setF({ ...f, trust: e.target.checked })} /> Trust this device for 30 days</label>
        {err && <div className="field-error" role="alert">{err}</div>}
        <button className="btn primary block" disabled={busy}>Continue</button>
      </form>
      {DEMO && <p className="small muted">Demo: any email and password. Then use the code 123456.</p>}
      <p className="small"><Link to="/">← RIGR</Link></p>
    </main>
  );
}

// ------------------------------------------------------------------ step 2: authenticator code
function TwoStep({ mfa, refresh }) {
  const [enroll, setEnroll] = useState(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (mfa && !mfa.enrolled) db.auth.mfaEnroll().then(setEnroll).catch((e) => setErr(e.message)); }, [mfa]);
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
