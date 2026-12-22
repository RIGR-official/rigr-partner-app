import { useEffect, useRef, useState } from 'react';
import { CircleUserRound, ClipboardList, Globe2, MessagesSquare, ShieldCheck, TicketCheck, Users, X } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { t, useLang, setLang, getLang } from '../lib/i18n.js';
import { DEMO } from '../lib/config.js';
import { isInstalled, canPromptNatively, dismissInstallOffer, installNow, onInstallChange, markAlreadyAdded, alreadyInstalledOnAndroid } from '../lib/install.js';

export function Toast({ msg, onDone }) {
  useEffect(() => { if (!msg) return undefined; const id = setTimeout(onDone, 3000); return () => clearTimeout(id); }, [msg, onDone]);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
export function useToast() {
  const [msg, setMsg] = useState('');
  return [msg, setMsg, <Toast key="t" msg={msg} onDone={() => setMsg('')} />];
}

export function Sheet({ title, onClose, closeDisabled = false, className = '', children }) {
  const ref = useRef(null);
  const [closing, setClosing] = useState(false);
  const handleClose = () => {
    if (closing || closeDisabled) return;
    setClosing(true);
    setTimeout(() => onClose(), 210);
  };
  useEffect(() => {
    const trigger = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  const onKeyDown = (event) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      handleClose();
    }
    if (event.key !== 'Tab') return;
    const items = [...ref.current.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
      .filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
    const first = items[0];
    const last = items.at(-1);
    if (!first || (event.shiftKey
      ? document.activeElement === first || document.activeElement === ref.current
      : document.activeElement === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };
  return (
    <div className={`sheet-back ${closing ? 'closing' : ''}`} onClick={handleClose}>
      <div className={`sheet ${className} ${closing ? 'closing' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="row between" style={{ marginBottom: '.4rem' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button type="button" className="linkbtn" onClick={handleClose} disabled={closeDisabled} aria-label="Close" style={{ textDecoration: 'none', fontSize: '1.1rem', minWidth: 36, minHeight: 36, borderRadius: '50%', background: '#f1f5f9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={18} /></button>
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

export function LangSwitch({ disabled = false, onChange = setLang }) {
  useLang();
  return (
    <button type="button" className="linkbtn language-toggle" data-no-translate disabled={disabled} onClick={() => onChange(getLang() === 'en' ? 'hi' : 'en')} aria-label={t('Language')}><Globe2 size={17} aria-hidden="true" />{getLang() === 'en' ? <span lang="hi">हिन्दी</span> : <span lang="en">English</span>}</button>
  );
}

export function PolicyFooter() {
  useLang();
  return (
    <div className="community-security-notice" role="note">
      <span className="community-security-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 20 6v5c0 5-3.3 8.5-8 10-4.7-1.5-8-5-8-10V6l8-3Z" /><path d="M12 8v4M12 15h.01" /></svg></span>
      <span>Keep your phone number, rates and location private.</span>
    </div>
  );
}

export function MachineIcon({ size = 24, strokeWidth = 1.8 }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="22" width="19" height="5" rx="2.5" />
      <path d="M3 19v-6h6V8h6l2 6v5H3Zm6-6v2h8M6 19v3m9-3v3" />
      <path d="m16 11 6-7 2 1 4 13m-10-4 5-6 3 11" />
      <path d="m28 17 2 5-3 4h-5l3-3v-4zM6 24.5h.1m5.4 0h.1m5.4 0h.1" />
    </svg>
  );
}

export function TabBar({ unread = 0, profileUnread = 0, isAdmin = false, isSuperAdmin = false }) {
  useLang();
  const loc = useLocation();
  const tabs = [
    ['/app/equipment', isAdmin ? 'Approved' : 'Equipment', MachineIcon],
    ['/app/community', 'Community', MessagesSquare, unread],
    ...(isAdmin
      ? [['/admin', 'Admin', ShieldCheck]]
      : [['/app/orders', 'Orders', ClipboardList], ['/app/parking', 'Benefits', TicketCheck]]),
    ...(isAdmin && isSuperAdmin ? [['/admin?tab=users', 'Staff', Users]] : []),
    ['/app/me', 'Me', CircleUserRound, profileUnread],
  ];
  const staff = loc.pathname === '/admin' && new URLSearchParams(loc.search).get('tab') === 'users';
  return (
    <nav className="tabbar" aria-label="Main" style={{ '--tab-count': tabs.length }}>
      {tabs.map(([to, label, Icon, count]) => {
        const active = staff ? to === '/admin?tab=users' : loc.pathname.startsWith(to);
        return (
          <Link key={to} to={to} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
            <Icon aria-hidden="true" /><span>{t(label)}</span>
            {count > 0 && <span className="dot" aria-label={count + ' new'}>{count > 9 ? '9+' : count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

// Only offer installation when the browser has provided its native prompt.
export function InstallBanner({ withBar = true }) {
  useLang();
  const [show, setShow] = useState(false);
  const [, force] = useState(0);
  useEffect(() => {
    if (isInstalled()) return undefined;
    let alive = true;
    const check = async () => {
      if (await alreadyInstalledOnAndroid()) { markAlreadyAdded(); return; }
      if (alive) setShow(true);
    };
    check();
    const off = onInstallChange(() => {
      force((x) => x + 1);
    });
    return () => { alive = false; off(); };
  }, []);
  if (!show || !canPromptNatively()) return null;
  return (
    <div className={`banner ${withBar ? '' : 'nobar'}`} role="dialog" aria-label={t('Add to home screen')}>
      <strong>{t('Add to home screen')}</strong>
      <p className="small">Open RIGR in one tap from your home screen.</p>
      <div className="row wrap-r">
        <button className="btn" onClick={dismissInstallOffer}>{t('Not now')}</button>
        <button className="btn primary" onClick={installNow}>{t('Add')}</button>
      </div>
    </div>
  );
}

export function DemoFlag() {
  return null;
}

export const Spinner = () => <div className="skel" aria-busy="true" aria-label="Loading" />;
const requestTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

export function RequestTimestamp({ value, label = 'Submitted' }) {
  const date = value && new Date(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  return <div className="small muted">{label} <time dateTime={value}>{requestTime.format(date)} IST</time></div>;
}

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const fmtMoney = (n) => (n || n === 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '');
export function Chip({ kind = '', children }) { return <span className={`chip ${kind}`}>{children}</span>; }
export function statusKind(s) { return ['live', 'approved', 'paid', 'completed', 'provided', 'closed', 'visited'].includes(s) ? 'ok' : ['rejected', 'declined', 'suspended', 'cancelled', 'blocked'].includes(s) ? 'bad' : ['draft'].includes(s) ? '' : 'warn'; }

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
          <button type="button" className="btn primary" style={{ fontSize: '.86rem' }} onClick={() => close(true)}>{req.okText}</button>
        </div>
      </div>
    </Sheet>
  ) : null;
  return [confirm, confirmEl];
}
