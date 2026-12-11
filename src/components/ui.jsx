import { useEffect, useRef, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { t, useLang, setLang, getLang } from '../lib/i18n.js';
import { DEMO } from '../lib/config.js';
import { isInstalled, canPromptNatively, installNow, isIos, isInAppBrowser, onInstallChange, markAlreadyAdded, alreadyInstalledOnAndroid } from '../lib/install.js';

export function Toast({ msg, onDone }) {
  useEffect(() => { if (!msg) return undefined; const id = setTimeout(onDone, 3000); return () => clearTimeout(id); }, [msg, onDone]);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
export function useToast() {
  const [msg, setMsg] = useState('');
  return [msg, setMsg, <Toast key="t" msg={msg} onDone={() => setMsg('')} />];
}

export function Sheet({ title, onClose, closeDisabled = false, children }) {
  const ref = useRef(null);
  const [closing, setClosing] = useState(false);
  const handleClose = () => {
    if (closing || closeDisabled) return;
    setClosing(true);
    setTimeout(() => onClose(), 210);
  };
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && handleClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [closing, closeDisabled, onClose]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`sheet-back ${closing ? 'closing' : ''}`} onClick={handleClose}>
      <div className={`sheet ${closing ? 'closing' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="row between" style={{ marginBottom: '.4rem' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button type="button" className="linkbtn" onClick={handleClose} disabled={closeDisabled} aria-label="Close" style={{ textDecoration: 'none', fontSize: '1.1rem', minWidth: 36, minHeight: 36, borderRadius: '50%', background: '#f1f5f9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Brand({ to = '/', admin = false, onLight = false }) {
  const img = <img src={onLight ? '/rigr-logo-navy.svg' : '/rigr-logo-white.svg'} alt="RIGR" width="97" height="37" />;
  return (
    <span className="brand">
      {to ? <Link to={to} aria-label="RIGR Home">{img}</Link> : img}
      {admin && <small>Admin</small>}
    </span>
  );
}

export function BackBtn({ to, label, onClick, disabled }) {
  useLang();
  const content = (
    <>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      <span>{t(label || 'Back')}</span>
    </>
  );
  return to != null
    ? <Link to={to} className="back-btn">{content}</Link>
    : <button type="button" className="back-btn" onClick={onClick} disabled={disabled}>{content}</button>;
}

export function LangSwitch() {
  useLang();
  return (
    <button className="linkbtn" onClick={() => setLang(getLang() === 'en' ? 'hi' : 'en')} aria-label={t('Language')}>{getLang() === 'en' ? 'हिन्दी' : 'English'}</button>
  );
}

export function PolicyFooter() {
  useLang();
  return (
    <div className="community-security-notice" role="note">
      <span className="community-security-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 20 6v5c0 5-3.3 8.5-8 10-4.7-1.5-8-5-8-10V6l8-3Z" /><path d="M12 8v4M12 15h.01" /></svg></span>
      <span>For Your Own Security Do Not Share Your Phone Number, Rates, Location</span>
    </div>
  );
}

const Icon = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const equipmentIcon = <span className="equipment-nav-icon" aria-hidden="true" />;
const communityIcon = <span className="community-nav-icon" aria-hidden="true" />;

function CrownIcon() {
  return (
    <svg className="crown-shine" viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="gemFacet" x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#ea580c" />
        </linearGradient>
      </defs>
      <polygon
        points="6.5,4.5 17.5,4.5 21.5,9.5 12,20.5 2.5,9.5"
        fill="url(#gemFacet)"
        stroke="#92400e"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M2.5 9.5h19M8.5 4.5L7 9.5l5 11 5-11-1.5-5" stroke="#fef9c3" strokeWidth="1.1" strokeLinejoin="round" opacity="0.85" />
    </svg>
  );
}

export function TabBar({ unread = 0, profileUnread = 0, isAdmin = false, isSuperAdmin = false }) {
  useLang();
  const loc = useLocation();
  const tabs = isAdmin
    ? [
        ['/app/equipment', 'Approved', null, equipmentIcon],
        ['/app/community', 'Community', null, communityIcon],
        ['/admin', 'Admin', 'M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z M9 12l2 2 4-4'],
        ...(isSuperAdmin ? [['/admin?tab=users', 'Staff', null, <span className="staff-nav-icon" aria-hidden="true" />]] : []),
        ['/app/me', 'Me', 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
      ]
    : [
        ['/app/equipment', 'Equipment', null, equipmentIcon],
        ['/app/community', 'Community', null, communityIcon],
        ['/app/orders', 'Orders', 'M6 3h9l3 3v15H6zM9 11h6M9 15h6'],
        ['/app/parking', 'Benefits', null, <CrownIcon />],
        ['/app/me', 'Me', 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0-0-8 4 4 0 0 0 0 8z'],
      ];
  const activeIdx = tabs.findIndex(([to]) => (to.includes('?') ? `${loc.pathname}${loc.search}` === to : loc.pathname.startsWith(to) && !loc.search.includes('tab=users')));
  return (
    <nav className="tabbar" aria-label="Main" data-admin={isAdmin ? '1' : undefined} style={{ '--tab-idx': Math.max(0, activeIdx), '--tab-count': tabs.length }}>
      {activeIdx >= 0 && <span className="tabbar-slider" aria-hidden="true" />}
      {tabs.map(([to, label, d, customIcon], i) => (
        <NavLink key={to} to={to} className={() => (i === activeIdx ? 'active' : '')}>
          {customIcon || <Icon d={d} />}<span>{t(label)}</span>
          {label === 'Community' && unread > 0 && <span className="dot" aria-label={`${unread} new`}>{unread > 9 ? '9+' : unread}</span>}
          {label === 'Me' && profileUnread > 0 && <span className="dot" aria-label={`${profileUnread} new`}>{profileUnread > 9 ? '9+' : profileUnread}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

// Remind users until the browser reports installation or they confirm it.
export function InstallBanner({ withBar = true }) {
  useLang();
  const [show, setShow] = useState(false);
  const [, force] = useState(0);
  useEffect(() => {
    if (isInstalled()) return undefined;
    let alive = true;
    let timer;
    const check = async () => {
      if (await alreadyInstalledOnAndroid()) { markAlreadyAdded(); return; }
      if (!alive || isInstalled()) return;
      let dismissedAt = 0;
      try { dismissedAt = Number(localStorage.getItem('rigr_install_dismissed_at') || 0); } catch { /* optional storage */ }
      const waitMs = Math.max(0, dismissedAt + 10 * 60 * 1000 - Date.now());
      if (waitMs > 0) {
        timer = setTimeout(() => { if (alive && !isInstalled()) setShow(true); }, waitMs);
        return;
      }
      if (alive) setShow(true);
    };
    check();
    const off = onInstallChange(() => {
      if (isInstalled()) { clearTimeout(timer); setShow(false); }
      force((x) => x + 1);
    });
    return () => { alive = false; clearTimeout(timer); off(); };
  }, []);
  if (!show || isInstalled()) return null;
  const native = canPromptNatively();
  return (
    <div className={`banner ${withBar ? '' : 'nobar'}`} role="dialog" aria-label={t('Add to home screen')}>
      <strong>{t('Add to home screen')}</strong>
      {isInAppBrowser() ? (
        <p className="small">Open this page in Chrome or Safari to add RIGR to your home screen.</p>
      ) : isIos() ? (
        <p className="small">Tap Share, then “Add to Home Screen”.</p>
      ) : native ? (
        <p className="small">Open RIGR in one tap, like an app, from your home screen.</p>
      ) : (
        <p className="small">Open the browser menu, then tap “Install App”.</p>
      )}
      <div className="row wrap-r">
        <button className="btn" onClick={() => { localStorage.setItem('rigr_install_dismissed_at', String(Date.now())); setShow(false); }}>{t('Not now')}</button>
        {native && !isIos() && <button className="btn primary" onClick={async () => { const ok = await installNow(); if (ok) setShow(false); }}>{t('Add')}</button>}
        {!native && <button className="btn primary" onClick={markAlreadyAdded}>Already added</button>}
      </div>
    </div>
  );
}

export function DemoFlag() {
  return null;
}

export const Spinner = () => <div className="skel" aria-busy="true" aria-label="Loading" />;
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const fmtMoney = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '');
export function Chip({ kind = '', children }) { return <span className={`chip ${kind}`}>{children}</span>; }
export function statusKind(s) { return ['live', 'approved', 'paid', 'completed', 'provided', 'closed', 'visited'].includes(s) ? 'ok' : ['rejected', 'declined', 'suspended', 'cancelled', 'blocked'].includes(s) ? 'bad' : ['draft', 'paused'].includes(s) ? '' : 'warn'; }

export function useConfirm() {
  const [req, setReq] = useState(null);
  const confirm = (title, message = 'Are you sure you want to continue?', okText = 'Confirm') =>
    new Promise((resolve) => setReq({ title, message, okText, resolve }));
  const close = (val) => {
    req?.resolve(val);
    setReq(null);
  };
  const confirmEl = req ? (
    <Sheet title={req.title} onClose={() => close(false)}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{req.message}</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '.6rem' }}>
          <button type="button" className="btn" style={{ whiteSpace: 'nowrap' }} onClick={() => close(false)}>Cancel</button>
          <button type="button" className="btn primary" style={{ whiteSpace: 'nowrap', fontSize: '.86rem' }} onClick={() => close(true)}>{req.okText}</button>
        </div>
      </div>
    </Sheet>
  ) : null;
  return [confirm, confirmEl];
}
