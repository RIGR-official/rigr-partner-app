import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { enablePush, hasPhonePush } from '../lib/push.js';
import { getLang, setLang, t, useLang } from '../lib/i18n.js';
import { Chip, fmtDate, Spinner, useConfirm, useToast } from '../components/ui.jsx';

export default function Me() {
  useLang();
  const { profile, alias, refresh } = useAuth();
  const nav = useNavigate();
  const { rows: notes, reload } = useRows('notifications', { eq: { user_id: profile.id }, order: ['created_at', false], limit: 20 });
  const displayName = profile.business_name || alias || 'RIGR Member';
  const handle = alias ? `@${alias}` : 'Username unavailable';
  const initials = displayName.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const [, setToast, toastEl] = useToast();
  const [pushBusy, setPushBusy] = useState(false);
  const [pushEnabledFor, setPushEnabledFor] = useState(null);
  useEffect(() => {
    let active = true;
    hasPhonePush(profile.id).then((enabled) => {
      if (active && enabled) setPushEnabledFor(profile.id);
    }).catch(() => {});
    return () => { active = false; };
  }, [profile.id]);
  const markAll = async () => { await db.from('notifications').update({ read: true, read_at: new Date().toISOString() }, { eq: { user_id: profile.id, read: false } }); reload(); };
  const doPush = async () => {
    setPushBusy(true);
    try {
      const result = await enablePush(profile.id);
      if (result.ok) {
        setPushEnabledFor(profile.id);
        setToast('Phone notifications are on.');
      } else {
        const messages = {
          unsupported: 'On iPhone, open RIGR from its Home Screen icon to turn on notifications.',
          denied: 'Allow RIGR notifications in your device settings, then try again.',
          unconfigured: 'Phone notifications are not configured for this deployment.',
          default: 'Allow notifications when prompted, then try again.',
        };
        setToast(messages[result.reason] || 'Could not turn on notifications.');
      }
    } catch {
      setToast('Could not register this device for notifications. Try again.');
    } finally {
      setPushBusy(false);
    }
  };
  const digest = async (e) => { await db.from('profiles').update({ digest_opt_in: e.target.checked }, { eq: { id: profile.id } }); };
  const [confirm, confirmEl] = useConfirm();
  const out = async () => {
    const ok = await confirm('Log out?', 'Are you sure you want to log out of RIGR?', 'Log out');
    if (!ok) return;
    await db.auth.signOut();
    nav('/', { replace: true });
  };
  return (
    <div className="me-page stack" style={{ gap: '.85rem', paddingBottom: '5.5rem' }}>
      {confirmEl}
      {toastEl}
      <div className="me-heading">
        <Link to="/app/equipment" className="back-btn profile-back-btn" aria-label="Back"><span>Back</span></Link>
        <div>
          <h1>{t('Profile')}</h1>
        </div>
        <Chip kind="ok">● Active</Chip>
      </div>

      <section className="me-section me-account">
        <span className="me-label">Account UID</span>
        <div className="me-account-row">
          <span className="me-avatar">{initials || 'R'}</span>
          <div className="me-account-name"><strong>{displayName}</strong><span>{handle}</span></div>
        </div>
      </section>
      {!alias && <UsernamePicker profile={profile} refresh={refresh} setToast={setToast} />}

      <section className="me-section me-language">
        <span className="me-label">App Language</span>
        <div className="me-language-row"><span className="me-language-icon" aria-hidden="true">अ</span><div><strong>Translate Application</strong><small>Switch the entire app between English and Hindi</small></div></div>
        <div className="me-language-toggle">
          <button className={getLang() === 'en' ? 'active' : ''} onClick={() => setLang('en')}>English</button>
          <button className={getLang() === 'hi' ? 'active' : ''} onClick={() => setLang('hi')}>हिन्दी</button>
        </div>
      </section>

      <section className="me-section me-notifications">
        <div className="me-section-head">
          <span className="me-label">Notifications <b className="me-count">{(notes || []).filter((n) => !n.read).length}</b></span>
          {(notes || []).some((n) => !n.read) && (
            <button type="button" className="me-mark" onClick={markAll}>
              Mark all read
            </button>
          )}
        </div>
        {!notes ? null : (() => {
          const visibleNotes = notes.filter((n) => !(n.read && n.read_at && Date.now() - new Date(n.read_at).getTime() > 24 * 3600 * 1000));
          return visibleNotes.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nothing yet.</p> : (
            <div className="me-note-list">
              {visibleNotes.map((n) => (
                <Link
                  key={n.id}
                  to={n.ref_id && (n.kind === 'reply' || n.kind === 'mention') ? `/app/community/t/${n.ref_id}` : '/app/equipment'}
                  onClick={() => { if (!n.read) db.from('notifications').update({ read: true, read_at: new Date().toISOString() }, { eq: { id: n.id } }).catch(() => {}); }}
                  className={`me-note ${n.read ? 'is-read' : ''}`}
                >
                  <span className="me-note-dot">●</span>
                  <span className="me-note-body"><strong>{n.text}</strong><small>{n.kind || 'RIGR update'}</small></span>
                  <span className="me-note-time">{fmtDate(n.created_at)}</span>
                </Link>
              ))}
            </div>
          );
        })()}
        {pushEnabledFor === profile.id
          ? <p className="small muted" role="status">Phone notifications are on for this device.</p>
          : <button className="me-push" onClick={doPush} disabled={pushBusy}>{pushBusy ? 'Turning on notifications…' : 'Turn On Phone Notifications'}</button>}
      </section>

      <button className="me-logout" onClick={out}>
        <svg className="me-logout-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 8l4 4-4 4M8 12h10" /></svg>
        {t('Log out')}
      </button>
      <p className="me-signed-in">Signed In As {handle}</p>
    </div>
  );
}

function UsernamePicker({ profile, refresh, setToast }) {
  const [offers, setOffers] = useState(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    db.rpc('offer_aliases')
      .then((rows) => {
        if (!active) return;
        const names = (rows || []).slice(0, 5);
        setOffers(names);
        setSelected(names[0]?.id || '');
      })
      .catch((e) => { if (active) setErr(e.message || 'Could not load usernames.'); });
    return () => { active = false; };
  }, []);

  const choose = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setErr('');
    try {
      await db.rpc('choose_alias', { pick: selected });
      await refresh();
      setToast(t('Username selected.'));
    } catch (e) {
      setErr(e.message || 'Could not save your username.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack">
      <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{t('Choose a username')}</h2>
      <p className="small muted" style={{ margin: 0 }}>{t('Select one of these available names. It cannot be changed later.')}</p>
      {offers === null ? <Spinner /> : offers.length === 0 ? (
        <p className="small muted" role="status">{t('No usernames are available right now. Please try again later.')}</p>
      ) : (
        <div className="alias-list" role="radiogroup" aria-label={t('Available usernames')}>
          {offers.map((name) => (
            <button
              key={name.id}
              type="button"
              role="radio"
              aria-checked={selected === name.id}
              className={`alias-opt ${selected === name.id ? 'sel' : ''}`}
              disabled={busy}
              onClick={() => setSelected(name.id)}
            >
              @{name.alias}
            </button>
          ))}
        </div>
      )}
      {err && <div className="field-error" role="alert">{err}</div>}
      <button type="button" className="btn primary block" disabled={busy || !selected} onClick={choose}>
        {busy ? '...' : t('Confirm name')}
      </button>
    </section>
  );
}
