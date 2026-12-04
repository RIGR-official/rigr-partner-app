import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { enablePush } from '../lib/push.js';
import { getLang, setLang, t, useLang } from '../lib/i18n.js';
import { BackBtn, Chip, fmtDate, useConfirm, useToast } from '../components/ui.jsx';

export default function Me() {
  useLang();
  const { profile, alias, refresh } = useAuth();
  const nav = useNavigate();
  const { rows: notes, reload } = useRows('notifications', { eq: { user_id: profile.id }, order: ['created_at', false], limit: 20 });
  const [, setToast, toastEl] = useToast();
  const [pushBusy, setPushBusy] = useState(false);
  const [pickingName, setPickingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [chosenAlias, setChosenAlias] = useState('');

  const activeAlias = alias || chosenAlias;

  useEffect(() => {
    if (!pickingName || activeAlias || suggestions.length > 0) return;
    db.rpc('offer_aliases')
      .then((rows) => setSuggestions((rows || []).slice(0, 5)))
      .catch((e) => setToast(e.message || 'Could not load names.'));
  }, [pickingName, activeAlias, suggestions.length, setToast]);

  const selectName = async (pick) => {
    if (activeAlias || savingName) return;
    const name = typeof pick === 'string' ? pick : pick.alias;
    setSavingName(true);
    try {
      await db.rpc('choose_alias', { pick: pick.id || name });
      setChosenAlias(name);
      setPickingName(false);
      await refresh();
      setToast(`Community name @${name} locked in.`);
    } catch (e) {
      setToast(e.message || 'Could not save community name.');
    } finally {
      setSavingName(false);
    }
  };
  const markAll = async () => { await db.from('notifications').update({ read: true, read_at: new Date().toISOString() }, { eq: { user_id: profile.id, read: false } }); reload(); };
  const doPush = async () => { setPushBusy(true); const r = await enablePush(profile.id).catch(() => ({ ok: false, reason: 'error' }));
    setToast(r.ok ? 'Phone notifications are on.' : r.reason === 'unsupported' ? 'This browser cannot show notifications. On iPhone, add RIGR to your Home Screen first.' : r.reason === 'denied' ? 'Notifications are blocked in your browser settings.' : 'Could not turn on notifications.'); setPushBusy(false); };
  const digest = async (e) => { await db.from('profiles').update({ digest_opt_in: e.target.checked }, { eq: { id: profile.id } }); };
  const [confirm, confirmEl] = useConfirm();
  const out = async () => {
    const ok = await confirm('Log out?', 'Are you sure you want to log out of RIGR?', 'Log out');
    if (!ok) return;
    await db.auth.signOut();
    nav('/', { replace: true });
  };
  return (
    <div className="stack" style={{ gap: '.85rem', paddingBottom: '5.5rem' }}>
      {confirmEl}
      {toastEl}
      <div className="row" style={{ gap: '.6rem', alignItems: 'center' }}>
        <BackBtn to="/app/equipment" label="Back" />
        <h1 style={{ margin: 0 }}>{t('Profile')}</h1>
      </div>

      <div
        className="card stack"
        style={{
          gap: '.75rem',
          padding: '1rem',
          background: '#fff7ed',
          color: '#000',
          border: '1px solid #fed7aa',
        }}
      >
        <div className="row" style={{ gap: '.8rem', alignItems: 'center' }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: '999px',
              background: '#fff7ed',
              border: '1px solid #fed7aa',
              color: '#ea580c',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '1.05rem',
              flexShrink: 0,
            }}
          >
            {(activeAlias || profile.business_name || 'R').slice(0, 2).toUpperCase()}
          </div>
          <div className="grow" style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#000' }}>{activeAlias ? `@${activeAlias}` : 'Not chosen yet'}</h2>
            <p className="small" style={{ margin: 0, color: '#000' }}>{profile.business_name}</p>
          </div>
        </div>

        {!activeAlias && (
          <div
            style={{
              padding: '.75rem',
              borderRadius: 12,
              background: '#fff7ed',
              border: '1px solid #fed7aa',
              cursor: 'pointer',
            }}
            onClick={() => { if (!pickingName) setPickingName(true); }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (!pickingName && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setPickingName(true); } }}
          >
            <div className="row between" style={{ alignItems: 'center' }}>
              <span className="small muted">Community name</span>
              <span className="small" style={{ color: 'var(--orange)', fontWeight: 700 }}>Tap to choose</span>
            </div>
            <strong style={{ display: 'block', marginTop: 2, fontSize: '1rem', color: 'var(--navy)' }}>
              Not chosen yet
            </strong>
            {pickingName && (
              <div className="stack" style={{ gap: '.5rem', marginTop: '.55rem' }} onClick={(e) => e.stopPropagation()}>
                <p className="small muted" style={{ margin: 0 }}>Pick one auto-generated name (locked once selected):</p>
                <div className="row wrap-r" style={{ gap: '.4rem' }}>
                  {suggestions.map((item) => {
                    const label = typeof item === 'string' ? item : item.alias;
                    return (
                      <button key={item.id || label} type="button" className="btn small" disabled={savingName} onClick={() => selectName(item)}>
                        @{label}
                      </button>
                    );
                  })}
                </div>
                <div className="row" style={{ gap: '.65rem' }}>
                  <button type="button" className="linkbtn small" disabled={savingName} onClick={() => setPickingName(false)}>Cancel</button>
                </div>
              </div>
            )}
            <p className="small muted" style={{ margin: 0, marginTop: 4 }}>
              Your business name is known only to RIGR.
            </p>
          </div>
        )}
      </div>

      <section
        className="card stack"
        style={{
          gap: '.6rem',
          background: '#eff6ff',
          color: '#000',
          border: '1px solid #bfdbfe',
        }}
      >
        <div className="row between" style={{ alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#000' }}>🔔 Notifications</h2>
          {(notes || []).some((n) => !n.read) && (
            <button type="button" onClick={markAll} style={{ padding: '.3rem .75rem', borderRadius: 999, border: '1px solid #cbd5e1', background: '#fff', fontSize: '.78rem', fontWeight: 700, color: '#0f172a', cursor: 'pointer' }}>
              Mark all read
            </button>
          )}
        </div>
        {!notes ? null : (() => {
          const visibleNotes = notes.filter((n) => !(n.read && n.read_at && Date.now() - new Date(n.read_at).getTime() > 24 * 3600 * 1000));
          return visibleNotes.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nothing yet.</p> : (
            <div className="stack" style={{ gap: '.45rem' }}>
              {visibleNotes.map((n) => (
                <Link
                  key={n.id}
                  to={n.ref_id && (n.kind === 'reply' || n.kind === 'mention') ? `/app/community/t/${n.ref_id}` : '/app/equipment'}
                  onClick={() => { if (!n.read) db.from('notifications').update({ read: true, read_at: new Date().toISOString() }, { eq: { id: n.id } }).catch(() => {}); }}
                  className="row between"
                  style={{
                    color: 'inherit',
                    textDecoration: 'none',
                    padding: '.45rem .55rem',
                    borderRadius: 10,
                    background: n.read ? 'transparent' : '#fff7ed',
                  }}
                >
                  <span className={n.read ? 'muted small' : 'small'} style={{ fontWeight: n.read ? 400 : 600 }}>
                    {!n.read && <span style={{ color: '#f97316', marginRight: 6 }}>●</span>}
                    {n.text}
                  </span>
                  <span className="small muted" style={{ flexShrink: 0, marginLeft: 8 }}>{fmtDate(n.created_at)}</span>
                </Link>
              ))}
            </div>
          );
        })()}
        {!(typeof Notification !== 'undefined' && Notification.permission === 'granted') && (
          <button className="btn" onClick={doPush} disabled={pushBusy}>Turn on phone notifications</button>
        )}
      </section>

      <section
        className="card stack"
        style={{
          gap: '.65rem',
          background: '#ecfdf5',
          color: '#000',
          border: '1px solid #a7f3d0',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#000' }}>⚙️ Settings</h2>
        <div className="row between" style={{ alignItems: 'center' }}>
          <span>Language</span>
          <div className="row" style={{ gap: '.35rem' }}>
            <button className={`btn small ${getLang() === 'en' ? 'primary' : ''}`} onClick={() => setLang('en')}>English</button>
            <button className={`btn small ${getLang() === 'hi' ? 'primary' : ''}`} onClick={() => setLang('hi')}>हिन्दी</button>
          </div>
        </div>
        <label className="row" style={{ fontWeight: 400, gap: '.5rem', cursor: 'pointer' }}>
          <input type="checkbox" defaultChecked={profile.digest_opt_in} onChange={digest} /> Weekly WhatsApp Update
        </label>
      </section>

      <button className="btn block" onClick={out}>{t('Log out')}</button>
    </div>
  );
}
