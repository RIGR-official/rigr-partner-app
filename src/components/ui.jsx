import { useEffect, useRef, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { t, useLang, setLang, getLang } from '../lib/i18n.js';
import { DEMO } from '../lib/config.js';
import { countOpen, shouldShowBanner, canPromptNatively, installNow, isIos, isInAppBrowser, onInstallChange, markAlreadyAdded, alreadyInstalledOnAndroid } from '../lib/install.js';

export function Toast({ msg, onDone }) {
  useEffect(() => { if (!msg) return undefined; const id = setTimeout(onDone, 3200); return () => clearTimeout(id); }, [msg, onDone]);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
export function useToast() {
  const [msg, setMsg] = useState('');
  return [msg, setMsg, <Toast key="t" msg={msg} onDone={() => setMsg('')} />];
}

export function Sheet({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><h2>{title}</h2><button className="linkbtn" onClick={onClose} aria-label="Close">✕</button></div>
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

export function LangSwitch() {
  useLang();
  return (
    <button className="linkbtn" onClick={() => setLang(getLang() === 'en' ? 'hi' : 'en')} aria-label={t('Language')}>{getLang() === 'en' ? 'हिन्दी' : 'English'}</button>
  );
}

export function PolicyFooter() {
  useLang();
  return (
    <div className="footer">
      <p>Avoid Sharing Links, Phone Numbers, Rates for Your Own Security. Misuse or Abuse May Lead to a Block.</p>
      <Link to="/privacy">{t('Privacy policy')}</Link> · <Link to="/terms">{t('Usage terms')}</Link>
    </div>
  );
}

const Icon = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

function CrownIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true" style={{ filter: 'drop-shadow(0 1px 2px rgba(217, 119, 6, 0.35))' }}>
      <defs>
        <linearGradient id="goldCrown" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="45%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <path
        d="M3 18h18v-2H3v2zm1-4 1-8 4.5 3.5L12 4l2.5 5.5L19 6l1 8H4z"
        fill="url(#goldCrown)"
        stroke="#b45309"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="4" r="1.3" fill="#fef08a" stroke="#b45309" strokeWidth="0.8" />
      <circle cx="5" cy="6" r="1.1" fill="#fef08a" stroke="#b45309" strokeWidth="0.8" />
      <circle cx="19" cy="6" r="1.1" fill="#fef08a" stroke="#b45309" strokeWidth="0.8" />
    </svg>
  );
}

export function TabBar({ unread = 0 }) {
  useLang();
  const tabs = [
    ['/app/equipment', 'Equipment', 'M3 17h18M5 17V9l5-3 5 3v8M15 11h4l2 3v3'],
    ['/app/community', 'Community', 'M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z'],
    ['/app/orders', 'Orders', 'M6 3h9l3 3v15H6zM9 11h6M9 15h6'],
    ['/app/parking', 'Membership benefit', null, <CrownIcon />],
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {tabs.map(([to, label, d, customIcon]) => (
        <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
          {customIcon || <Icon d={d} />}{t(label)}
          {label === 'Community' && unread > 0 && <span className="dot" aria-label={`${unread} new`}>{unread > 9 ? '9+' : unread}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

// Appears on every third open, only when the app is not installed.
export function InstallBanner({ withBar = true }) {
  useLang();
  const [show, setShow] = useState(false);
  const [, force] = useState(0);
  useEffect(() => {
    const n = countOpen();
    let alive = true;
    (async () => {
      if (!shouldShowBanner(n)) return;
      if (await alreadyInstalledOnAndroid()) return;
      if (alive) setShow(true);
    })();
    return onInstallChange(() => force((x) => x + 1));
  }, []);
  if (!show) return null;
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
        {native && !isIos() && <button className="btn primary" onClick={async () => { const ok = await installNow(); if (ok) setShow(false); }}>{t('Add')}</button>}
        {isIos() && <button className="btn" onClick={() => { markAlreadyAdded(); setShow(false); }}>{t('Already added')}</button>}
        <button className="btn" onClick={() => setShow(false)}>{t('Not now')}</button>
      </div>
    </div>
  );
}

export function DemoFlag() {
  return DEMO ? <div className="demo-flag">DEMO MODE: data stays in this browser only. OTP code is 123456.</div> : null;
}

export const Spinner = () => <div className="skel" aria-busy="true" aria-label="Loading" />;
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const fmtMoney = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '');
export function Chip({ kind = '', children }) { return <span className={`chip ${kind}`}>{children}</span>; }
export function statusKind(s) { return ['live', 'approved', 'paid', 'completed', 'provided', 'closed', 'visited'].includes(s) ? 'ok' : ['rejected', 'declined', 'suspended', 'cancelled', 'blocked'].includes(s) ? 'bad' : ['draft', 'paused'].includes(s) ? '' : 'warn'; }
