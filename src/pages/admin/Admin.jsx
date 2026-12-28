import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useNotificationHighlight } from '../../lib/useNotificationHighlight.js';
import { ADMIN_NOTIFICATION_TABS, notificationPath } from '../../../shared/notificationPaths.js';
import { db } from '../../lib/db.js';
import { DEMO } from '../../lib/config.js';
import { useAuth, useRows } from '../../lib/auth.jsx';
import { useOtpCooldown } from '../../lib/useOtpCooldown.js';
import { usePasswordAttemptLimit } from '../../lib/usePasswordAttemptLimit.js';
import { Brand, DemoFlag, Spinner, TabBar, useConfirm } from '../../components/ui.jsx';
import { evaluateHealth } from '../../../shared/health.js';
import { ACTIVE_OPERATOR_STATUSES, ACTIVE_TECHNICIAN_STATUSES } from '../../../shared/requestStatuses.js';
import { Owners, Machines, Technician, Operator, Parking, Chat, Photos, Expert, Orders, Settings, Users, useHeldCommunityContent } from './Queues.jsx';
import AdminSignInIcon from '../../components/admin/AdminSignInIcon.jsx';
import { AdminAuthFrame, AdminPasswordRecovery } from './AdminPasswordRecovery.jsx';
import { t, useLang } from '../../lib/i18n.js';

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
  // Keep every admin view subscribed so switching language updates headings,
  // buttons, queue labels, and empty states immediately.
  useLang();
  const { session, profile, loading, mfa, isStaff, isSuperAdmin, refresh, sessionError } = useAuth();
  const [sp] = useSearchParams();
  const [tab, setTab] = useState(() => sp.get('tab'));
  const highlightedRequest = useNotificationHighlight();
  useEffect(() => { const t = sp.get('tab'); setTab(t || null); }, [sp]);
  const [confirm, confirmEl] = useConfirm();
  const handleOut = async () => {
    const ok = await confirm('Log out?', 'Are you sure you want to log out of Admin?', 'Log out');
    if (ok) db.auth.signOut();
  };
  const enabled = !!session && !!profile && isStaff && !!mfa?.aal2;
  const canReview = enabled && ['admin', 'super_admin', 'moderator'].includes(profile.role);
  const { rows: staffNotifications, reload: reloadStaffNotifications } = useRows(
    'notifications',
    { eq: { user_id: profile?.id || '-', read: false }, order: ['created_at', false], limit: 50 },
    [profile?.id],
    enabled && ['admin', 'super_admin'].includes(profile?.role),
    'user_id',
  );
  const heldQueue = useHeldCommunityContent(canReview ? profile.id : null);
  const { counts: otherCounts, error: countsError, reload: reloadCounts } = useAdminCounts(enabled, profile?.role);
  const counts = { ...otherCounts, chat: heldQueue.failed ? null : heldQueue.rows?.length };
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile || !isStaff) {
    return <StaffLogin notStaff={!!session && !!profile && !isStaff} sessionError={sessionError} retrySession={refresh} />;
  }
  if (!mfa?.aal2) return <TwoStep mfa={mfa} refresh={refresh} />;
  const allowed = TABS.filter((x) => x[3].includes(profile.role));
  const current = allowed.find((x) => x[0] === tab) || allowed[0];
  const View = current[2];
  return (
    <div className="admin">
      <DemoFlag />
      {confirmEl}
      <header className="topbar admin-topbar">
        <div className="admin-topbar-left">
          <div className="row" style={{ gap: '.5rem', alignItems: 'center' }}>
            <Brand to={null} />
            <span className={isSuperAdmin ? 'chip navbar-super-admin' : 'chip admin-role-chip'}>
              {profile.role === 'super_admin' ? 'Super Admin' : 'Admin'}
            </span>
          </div>
        </div>
        <div className="row admin-topbar-actions">
          {['admin', 'super_admin'].includes(profile.role) && (
            <StaffNotificationsBell rows={staffNotifications || []} reload={reloadStaffNotifications} setTab={setTab} />
          )}
          <button
            type="button"
            className="admin-logout-btn"
            onClick={handleOut}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>Log out</span>
          </button>
        </div>
      </header>
      <main className={`admin-content ${!tab ? 'admin-dashboard-content' : ''} ${current[0] === 'users' ? 'admin-staff-content' : ''}`}>
        {current[0] === 'users' ? (
          <div key="users" className="admin-panel admin-staff-panel"><View me={profile} /></div>
        ) : (
          <AdminQueueDashboard counts={counts} countsError={countsError || (canReview && heldQueue.failed)} reloadCounts={() => { reloadCounts(); heldQueue.reload(); }} setTab={setTab} current={current} View={View} heldQueue={heldQueue} me={profile} highlightedRequest={highlightedRequest} />
        )}
      </main>
      <TabBar isAdmin isSuperAdmin={isSuperAdmin} />
    </div>
  );
}

const NOTIFICATION_TAB_META = {
  admin_registration: { tab: 'owners', label: 'Owner Approvals' },
  admin_machine: { tab: 'machines', label: 'Machine Requests' },
  admin_technician: { tab: 'tech', label: 'Technician Requests' },
  admin_operator: { tab: 'operator', label: 'Operator Requests' },
  admin_parking: { tab: 'parking', label: 'Parking Requests' },
};

function StaffNotificationsBell({ rows, reload, setTab }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);
  const closeTimerRef = useRef(null);
  const count = rows.length;

  const openPanel = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setOpen(true);
  };

  const closePanel = () => {
    if (!open || closing) return;
    setClosing(true);
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
      closeTimerRef.current = null;
    }, 150);
  };

  const togglePanel = () => {
    if (open && !closing) closePanel();
    else openPanel();
  };

  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) closePanel();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closePanel();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closing]);

  const markRead = async (notification) => {
    const tab = Object.hasOwn(ADMIN_NOTIFICATION_TABS, notification.kind) ? ADMIN_NOTIFICATION_TABS[notification.kind] : null;
    closePanel();
    if (tab) {
      const params = new URLSearchParams({ notification: notification.id, notification_kind: notification.kind });
      if (notification.ref_id) params.set('notification_ref', notification.ref_id);
      setTab(tab);
      navigate(notificationPath(notification.kind, notification.ref_id) + '&' + params);
    }
    await db.from('notifications').update({ read: true }, { eq: { id: notification.id, read: false } }).catch(() => { });
    await reload();
  };

  const markAllRead = async () => {
    if (!count || busy) return;
    setBusy(true);
    try {
      await Promise.all(rows.map((row) => db.from('notifications').update({ read: true }, { eq: { id: row.id, read: false } }).catch(() => { })));
      await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`admin-notif-btn ${open && !closing ? 'is-open' : ''}`}
        aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
        aria-expanded={open && !closing}
        aria-haspopup="dialog"
        onClick={togglePanel}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {count > 0 && (
          <span className="admin-notif-badge tabular" aria-hidden="true">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <section className={`admin-notif-panel ${closing ? 'is-closing' : 'is-opening'}`} role="dialog" aria-label="New admin requests">
          <div className="admin-notif-head">
            <div className="admin-notif-title">
              <strong>Notifications</strong>
              {count > 0 && <span className="admin-notif-pill tabular">{count}</span>}
            </div>
            <div className="admin-notif-head-actions">
              {count > 0 && (
                <button type="button" className="admin-notif-clear" disabled={busy} onClick={markAllRead}>
                  {busy ? 'Clearing…' : 'Mark all read'}
                </button>
              )}
              <button
                type="button"
                className="admin-notif-close"
                aria-label="Close notifications"
                onClick={closePanel}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>

          <div className="admin-notif-list">
            {count === 0 ? (
              <div className="admin-notif-empty">
                <strong>You&apos;re all caught up</strong>
                <span>No unread admin requests right now.</span>
              </div>
            ) : rows.map((row) => {
              const meta = NOTIFICATION_TAB_META[row.kind];
              return (
                <button
                  type="button"
                  className="admin-notif-item"
                  key={row.id}
                  onClick={() => markRead(row)}
                >
                  <span className="admin-notif-dot" aria-hidden="true" />
                  <span className="admin-notif-body">
                    <strong>{row.text}</strong>
                    <span className="admin-notif-meta">
                      {meta?.label && <span className="admin-notif-kind">{meta.label}</span>}
                      <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString('en-IN')}</time>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

const QUEUE_ICONS = {
  owners: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  machines: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  tech: 'M12 2a4 4 0 0 1 4 4v2H8V6a4 4 0 0 1 4-4zM5 10h14l-1 10H6L5 10z',
  operator: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  parking: 'M5 3h9a5 5 0 0 1 0 10H5zM5 13v8',
  chat: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
};

function QueueIcon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={QUEUE_ICONS[name] || QUEUE_ICONS.owners} />
    </svg>
  );
}

function AdminQueueDashboard({ counts, countsError, reloadCounts, setTab, current, View, me, heldQueue, highlightedRequest }) {
  useLang();
  const items = [
    ['owners', 'Owner Approvals'], ['machines', 'Machine Requests'],
    ['tech', 'Technician Requests'], ['operator', 'Operator Requests'],
    ['parking', 'Parking Requests'], ['chat', 'Flagged Chat'],
  ].filter(([key]) => TABS.some(([tabKey, , , roles]) => tabKey === key && roles.includes(me.role)));
  const pending = items.every(([key]) => Number.isFinite(counts[key]))
    ? items.reduce((sum, [key]) => sum + counts[key], 0) : null;
  return (
    <section className="admin-dashboard admin-queue-dashboard admin-overview" aria-label="Admin request queue">
      <div className="admin-dashboard-heading">
        <div>
          <h1>{t('Requests')}</h1>
          <p>{t('Choose a queue to review')}</p>
        </div>
        <span className="admin-pending-badge" role="status">
          <span className="admin-pending-dot" aria-hidden="true" />
          {pending === null ? t(countsError ? 'Counts unavailable' : 'Loading counts…') : <><span className="tabular">{pending}</span> {t('pending')}</>}
        </span>
      </div>
      <div className="admin-request-grid">
        {items.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`admin-request-tile ${key === current[0] ? 'active' : ''}`}
            aria-pressed={key === current[0]}
            onClick={() => setTab(key)}
          >
            <div className="admin-request-tile-top">
              <span className="admin-request-icon"><QueueIcon name={key} /></span>
              <strong className="tabular">{counts[key] === null ? '—' : counts[key] ?? '…'}</strong>
            </div>
            <span className="admin-request-label">{t(label)}</span>
          </button>
        ))}
      </div>
      {countsError && <div className="owner-data-warning" role="status">{t('Some queue counts are unavailable.')} <button type="button" className="btn small" onClick={reloadCounts}>{t('Retry counts')}</button></div>}
      <div key={current[0]} className="admin-panel admin-queue-panel"><View me={me} heldQueue={heldQueue} highlightedRequest={highlightedRequest} onReviewed={reloadCounts} /></div>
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

function useAdminCounts(enabled, role) {
  const [counts, setCounts] = useState({});
  const [error, setError] = useState(false);
  const reload = useRef(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    let generation = 0;
    setCounts({}); setError(false);
    const run = async () => {
      const request = ++generation;
      const next = {}; let failed = false;
      const count = async (key, table, eq) => {
        // Do not request counts for queues this staff role cannot access.
        if (!TABS.some(([tab, , , roles]) => tab === key && roles.includes(role))) return;
        try { next[key] = (await db.from(table).select({ eq })).length; }
        catch { next[key] = null; failed = true; }
      };
      await Promise.all([
        count('owners', 'profiles', { status: 'pending' }), count('machines', 'equipment', { status: 'pending' }),
        count('tech', 'technician_requests', { status: ACTIVE_TECHNICIAN_STATUSES }),
        count('operator', 'operator_requests', { status: ACTIVE_OPERATOR_STATUSES }),
        count('parking', 'parking_requests', { status: 'requested' }),
      ]);
      if (active && request === generation) { setCounts(next); setError(failed); }
    };
    reload.current = run;
    void run();
    const off = db.subscribe(['profiles', 'equipment', 'technician_requests', 'operator_requests', 'parking_requests'], run);
    return () => { active = false; reload.current = null; off(); };
  }, [enabled, role]);
  return { counts, error, reload: () => reload.current?.() };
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
function StaffLogin({ notStaff, sessionError, retrySession }) {
  const [mode, setMode] = useState(DEMO ? 'otp' : 'email'); // 'email' | 'otp'
  const [showPassword, setShowPassword] = useState(false);
  const [f, setF] = useState({ email: '', password: '', mobile: '', code: '', sent: false, trust: false });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);
  const [wait, startCooldown] = useOtpCooldown();
  const passwordLimit = usePasswordAttemptLimit(f.email);

  const submitEmail = async (e) => {
    e.preventDefault();
    if (busy || passwordLimit.seconds) return;
    setBusy(true); setErr('');
    try {
      await db.auth.staffLogin(f.email.trim(), f.password);
      try { sessionStorage.setItem('rigr_trust_pending', f.trust ? '1' : ''); } catch { /* ignore */ }
    } catch (x) { setErr(passwordLimit.messageFor(x)); }
    setBusy(false);
  };

  const sendOtp = async (e) => {
    e.preventDefault();
    if (busy || wait > 0) return;
    setBusy(true); setErr('');
    try {
      const digits = f.mobile.replace(/\D/g, '').slice(-10);
      if (digits.length !== 10) throw new Error('Enter a valid 10-digit mobile number.');
      const mobile = `91${digits}`;
      const rows = await db.from('profiles').select({ eq: { mobile } }).catch(() => []);
      const allowed = (rows || []).some((p) => p.role === 'admin' || p.role === 'super_admin');
      if (!allowed) throw new Error('Not authorised for admin login.');
      await db.auth.sendOtp(mobile);
      startCooldown();
      setF((s) => ({ ...s, sent: true, code: '' }));
    } catch (x) { setErr(x.message || 'Not authorised for admin login.'); }
    setBusy(false);
  };

  const verifyOtp = async (e, submittedCode = f.code) => {
    e?.preventDefault(); setBusy(true); setErr('');
    try {
      const digits = f.mobile.replace(/\D/g, '').slice(-10);
      const mobile = `91${digits}`;
      await db.auth.verifyOtp(mobile, submittedCode.trim(), {});
      const rows = await db.from('profiles').select({ eq: { mobile } }).catch(() => []);
      const allowed = (rows || []).some((p) => p.role === 'admin' || p.role === 'super_admin');
      if (!allowed) {
        await db.auth.signOut().catch(() => { });
        throw new Error('Not authorised for admin login.');
      }
    } catch (x) { setErr(x.message || 'Not authorised for admin login.'); }
    setBusy(false);
  };

  if (forgot) {
    return <AdminPasswordRecovery
      initialEmail={f.email}
      onBack={(resetEmail) => {
        if (resetEmail) {
          setF((current) => ({ ...current, email: resetEmail, password: '' }));
          setResetComplete(true);
        }
        setForgot(false);
      }}
    />;
  }

  return (
    <AdminAuthFrame title="Welcome Back, Admin" subtitle="Sign In To Manage Your Fleet Network.">
      <div className="staff-signin-card stack">
        {sessionError && <div className="field-error" role="alert">
          <p>{sessionError}</p>
          <button type="button" className="btn small" onClick={retrySession}>Retry session check</button>
        </div>}
        {notStaff && <div className="alert-error">Not authorised for admin login.</div>}
        {resetComplete && <div className="alert-ok small" role="status">Password updated. Sign in with your new password.</div>}
        <div className="staff-signin-tabs" role="group" aria-label="Sign-in method">
          <button type="button" aria-pressed={mode === 'email'} disabled={busy} onClick={() => { setMode('email'); setErr(''); }}><AdminSignInIcon kind="email" /><span>Email &amp; Pass</span></button>
          <button type="button" aria-pressed={mode === 'otp'} disabled={busy} onClick={() => { setMode('otp'); setErr(''); }}><AdminSignInIcon kind="phone" /><span>Mobile &amp; OTP</span></button>
        </div>
        {DEMO && <div className="alert-ok small">Demo Admin: <strong>9999900000</strong> · Super Admin: <strong>9999900001</strong> · Code: <strong>123456</strong></div>}
        {mode === 'email' ? (
          <form key="email" onSubmit={submitEmail} className="stack staff-signin-email">
            <div><label htmlFor="ae">Work email</label><input id="ae" type="email" autoComplete="username" placeholder="admin@rigr.in" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
            <div><div className="staff-signin-label"><label htmlFor="ap">Password</label><button type="button" className="staff-signin-forgot" disabled={busy} onClick={() => { setForgot(true); setResetComplete(false); setErr(''); }}>Forgot password?</button></div><div className="password-field"><input id="ap" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 4.2A10.8 10.8 0 0 1 12 4c5.2 0 8.7 4 10 8a12.7 12.7 0 0 1-2.3 4.1M6.2 6.2C4.4 7.4 3.2 9.2 2 12c1.3 4 4.8 8 10 8 1.4 0 2.7-.3 3.9-.8" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" /></svg>}</button></div></div>
            {err && <div className="field-error" role="alert">{err}</div>}

            {passwordLimit.seconds > 0 && <p className="field-error">Too many incorrect password attempts. {passwordLimit.timerText}</p>}
            <button className="btn primary block" disabled={busy || !!passwordLimit.seconds}>{busy ? 'Signing in…' : 'Sign In to Console'} <AdminSignInIcon kind="arrow" /></button>
          </form>
        ) : (
          <form key="otp" onSubmit={f.sent ? verifyOtp : sendOtp} className="stack staff-signin-otp">
            <div>
              <label htmlFor="am">Mobile number</label>
              <div className="auth-phone-wrap">
                <span className="auth-cc">+91</span>
                <input id="am" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98XXXXXXXX" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} disabled={f.sent} />
              </div>
            </div>
            {f.sent && <div><div className="otp-code-heading"><label htmlFor="ac">6-character WhatsApp code</label><span aria-live="polite">{wait > 0 ? `Resend in ${wait}s` : 'You can resend now'}</span></div><input id="ac" className="auth-otp-input" inputMode="text" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={f.code} onChange={(e) => { const next = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6); setF((current) => ({ ...current, code: next })); if (next.length === 6 && !busy) verifyOtp(null, next); }} autoFocus /></div>}
            {err && <div className="field-error" role="alert">{err}</div>}
            <button className="btn primary block" disabled={busy}>{busy ? '...' : (f.sent ? 'Verify & Log In' : 'Send code')}</button>
            {f.sent && <button type="button" className="btn block" disabled={busy || wait > 0} onClick={sendOtp}>Resend code</button>}
          </form>
        )}
      </div>
    </AdminAuthFrame>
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
    <AdminAuthFrame title="Two-step verification" subtitle={enroll ? 'Set up your authenticator app.' : 'Enter the current code from your authenticator app.'}>
      <div className="staff-signin-card stack">
        {enroll ? (
          <div className="stack">
            <p>{t('Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator or similar), then enter the 6-digit code.')}</p>
            <img alt={t('QR code to set up the authenticator app')} src={enroll.totp?.qr_code} style={{ width: 200, height: 200, background: '#fff' }} />
            <p className="small muted">{t('Cannot scan? Enter this key:')} <code>{enroll.totp?.secret}</code></p>
          </div>
        ) : null}
        <form onSubmit={verify} className="stack">
          <div><label htmlFor="staff-authenticator-code">{t('6-digit code')}</label><input id="staff-authenticator-code" className="auth-otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy || code.length < 6}>{t('Verify')}</button>
        </form>
        <button type="button" className="staff-signin-forgot" onClick={() => db.auth.signOut()}>{t('Use a different account')}</button>
      </div>
    </AdminAuthFrame>
  );
}
