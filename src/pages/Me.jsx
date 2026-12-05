import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { enablePush } from '../lib/push.js';
import { getLang, setLang, t, useLang } from '../lib/i18n.js';
import { Chip, fmtDate, Spinner, useConfirm, useToast } from '../components/ui.jsx';

export default function Me() {
  useLang();
  const { profile, alias, refresh } = useAuth();
  const nav = useNavigate();
  const { rows: notes, reload } = useRows('notifications', { eq: { user_id: profile.id }, order: ['created_at', false], limit: 20 });
  const [, setToast, toastEl] = useToast();
  const [pushBusy, setPushBusy] = useState(false);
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
        <Link to="/app/equipment" className="back-btn profile-back-btn" aria-label="Back"><span>Back</span></Link>
        <h1 style={{ margin: 0, fontSize: '1.35rem' }}>{t('Profile')}</h1>
      </div>

      <div
        className="card stack"
        style={{
          gap: '.25rem',
          padding: '.85rem 1rem',
          background: '#fff7ed',
          color: '#000',
          border: '1px solid #fed7aa',
        }}
      >
        <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#000' }}>{alias ? `@${alias}` : 'Username unavailable'}</h2>
      </div>
      {!alias && <UsernamePicker profile={profile} refresh={refresh} setToast={setToast} />}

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
          <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#000' }}>Notifications</h2>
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
        <h2 style={{ margin: 0, fontSize: '1.05rem', color: '#000' }}>Settings</h2>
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

function UsernamePicker({ profile, refresh, setToast }) {
  const [offers, setOffers] = useState(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const left = Math.max(0, 2 - (profile.alias_refreshes || 0));

  useEffect(() => {
    let active = true;
    db.rpc('offer_aliases')
      .then((rows) => {
        if (!active) return;
        const names = rows || [];
        setOffers(names);
        setSelected(names[0]?.id || '');
      })
      .catch((e) => { if (active) setErr(e.message || 'Could not load usernames.'); });
    return () => { active = false; };
  }, []);

  const showMore = async () => {
    setBusy(true);
    setErr('');
    try {
      const names = (await db.rpc('more_aliases')) || [];
      setOffers(names);
      setSelected((current) => names.some((name) => name.id === current) ? current : names[0]?.id || '');
      await refresh();
    } catch (e) {
      setErr(e.message || 'Could not load more usernames.');
    } finally {
      setBusy(false);
    }
  };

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
      {left > 0 && (
        <button type="button" className="btn block" disabled={busy || offers === null} onClick={showMore}>
          {busy ? '...' : `${t('Show more names')} (${left} refreshes left)`}
        </button>
      )}
      {left === 0 && <p className="small muted" style={{ margin: 0 }}>{t('No more username refreshes are available.')}</p>}
      <button type="button" className="btn primary block" disabled={busy || !selected} onClick={choose}>
        {busy ? '...' : t('Confirm name')}
      </button>
    </section>
  );
}
