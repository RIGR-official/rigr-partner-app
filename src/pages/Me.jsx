import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { enablePush } from '../lib/push.js';
import { getLang, setLang, t, useLang } from '../lib/i18n.js';
import { Chip, fmtDate, useConfirm, useToast } from '../components/ui.jsx';

const CHARACTER_NAMES = [
  'Naruto', 'Goku', 'Luffy', 'Pikachu', 'Vegeta', 'Sasuke', 'Tanjiro', 'Gojo',
  'Zoro', 'Itachi', 'Doraemon', 'Shinchan', 'Nobita', 'ChhotaBheem', 'Motu',
  'Patlu', 'Tom', 'Jerry', 'Scooby', 'Popeye', 'Ben10', 'Dexter', 'JohnnyBravo',
  'SpongeBob', 'Patrick', 'BugsBunny', 'Daffy', 'Simba', 'Mickey', 'Donald',
  'Stitch', 'Minion', 'Batman', 'SpiderMan', 'IronMan', 'Thor', 'Hulk', 'Flash',
];

function generateUnusedNames(takenSet, count = 6) {
  const out = [];
  const seen = new Set(takenSet);
  const shuffled = [...CHARACTER_NAMES].sort(() => Math.random() - 0.5);
  for (const base of shuffled) {
    if (out.length >= count) break;
    if (!seen.has(base.toLowerCase())) {
      seen.add(base.toLowerCase());
      out.push(base);
    }
  }
  let tries = 0;
  while (out.length < count && tries < 200) {
    tries += 1;
    const base = CHARACTER_NAMES[Math.floor(Math.random() * CHARACTER_NAMES.length)];
    const num = Math.floor(10 + Math.random() * 89);
    const candidate = `${base}_${num}`;
    if (!seen.has(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
      out.push(candidate);
    }
  }
  return out;
}

export default function Me() {
  useLang();
  const { profile, alias } = useAuth();
  const nav = useNavigate();
  const { rows: notes, reload } = useRows('notifications', { eq: { user_id: profile.id }, order: ['created_at', false], limit: 20 });
  const { rows: authors, reload: reloadAuthors } = useRows('authors');
  const [, setToast, toastEl] = useToast();
  const [pushBusy, setPushBusy] = useState(false);
  const [pickingName, setPickingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [seed, setSeed] = useState(0);
  const [chosenAlias, setChosenAlias] = useState('');

  const activeAlias = alias || chosenAlias;
  const takenSet = useMemo(
    () => new Set((authors || []).map((a) => String(a?.alias || '').toLowerCase()).filter(Boolean)),
    [authors],
  );
  const suggestions = useMemo(
    () => (pickingName && !activeAlias ? generateUnusedNames(takenSet, 6) : []),
    [pickingName, activeAlias, takenSet, seed],
  );

  const selectName = async (name) => {
    if (activeAlias || savingName) return;
    if (takenSet.has(name.toLowerCase())) {
      setToast('That name was just taken. Please pick another.');
      setSeed((s) => s + 1);
      return;
    }
    setSavingName(true);
    try {
      const existing = (authors || []).find((a) => a.id === profile.id);
      if (existing) {
        await db.from('authors').update({ alias: name }, { eq: { id: profile.id } });
      } else {
        await db.from('authors').insert({ id: profile.id, alias: name, is_expert: false });
      }
      setChosenAlias(name);
      setPickingName(false);
      await reloadAuthors();
      setToast(`Community name @${name} locked in.`);
    } catch (e) {
      setToast(e.message || 'Could not save community name.');
    } finally {
      setSavingName(false);
    }
  };
  const markAll = async () => { await db.from('notifications').update({ read: true }, { eq: { user_id: profile.id, read: false } }); reload(); };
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
    <div className="stack">
      {confirmEl}
      {toastEl}
      <h1>{t('Profile')}</h1>
      <div
        className="card stack"
        style={{ gap: '.4rem', cursor: !activeAlias ? 'pointer' : 'default' }}
        onClick={() => { if (!activeAlias && !pickingName) setPickingName(true); }}
        role={!activeAlias ? 'button' : undefined}
        tabIndex={!activeAlias ? 0 : undefined}
        onKeyDown={(e) => { if (!activeAlias && !pickingName && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setPickingName(true); } }}
      >
        <div className="row between" style={{ alignItems: 'center' }}>
          <p className="small muted" style={{ margin: 0 }}>Your community name</p>
          {activeAlias ? <Chip kind="ok">Locked</Chip> : <span className="small" style={{ color: 'var(--orange)', fontWeight: 700 }}>Tap to choose</span>}
        </div>
        <strong>{activeAlias ? `@${activeAlias}` : 'Not chosen yet'}</strong>
        {pickingName && !activeAlias && (
          <div className="stack" style={{ gap: '.5rem', marginTop: '.35rem' }} onClick={(e) => e.stopPropagation()}>
            <p className="small muted" style={{ margin: 0 }}>Pick one auto-generated name (locked once selected):</p>
            <div className="row wrap-r" style={{ gap: '.4rem' }}>
              {suggestions.map((name) => (
                <button key={name} type="button" className="btn small" disabled={savingName} onClick={() => selectName(name)}>
                  @{name}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: '.5rem' }}>
              <button type="button" className="linkbtn small" disabled={savingName} onClick={() => setSeed((s) => s + 1)}>New suggestions</button>
              <button type="button" className="linkbtn small" disabled={savingName} onClick={() => setPickingName(false)}>Cancel</button>
            </div>
          </div>
        )}
        <p className="small muted" style={{ margin: 0, marginTop: 2 }}>
          {activeAlias ? 'Your community name is locked and cannot be changed.' : `${profile.business_name} is known only to RIGR.`}
        </p>
      </div>
      <section className="card stack">
        <div className="row between"><h2>Notifications</h2>{(notes || []).some((n) => !n.read) && <button className="linkbtn" onClick={markAll}>Mark all read</button>}</div>
        {!notes ? null : notes.length === 0 ? <p className="small muted">Nothing yet.</p> : notes.map((n) => (
          <Link key={n.id} to={n.ref_id && n.kind === 'reply' ? `/app/community/t/${n.ref_id}` : '/app/equipment'} className="row between" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span className={n.read ? 'muted' : ''}>{!n.read && '● '}{n.text}</span><span className="small muted">{fmtDate(n.created_at)}</span>
          </Link>
        ))}
        <button className="btn" onClick={doPush} disabled={pushBusy}>Turn on phone notifications</button>
        <p className="hint">On iPhone, add RIGR to your Home Screen first.</p>
      </section>
      <section className="card stack">
        <h2>Settings</h2>
        <div className="row between"><span>Language</span><div className="row"><button className={`btn small ${getLang() === 'en' ? 'primary' : ''}`} onClick={() => setLang('en')}>English</button><button className={`btn small ${getLang() === 'hi' ? 'primary' : ''}`} onClick={() => setLang('hi')}>हिन्दी</button></div></div>
        <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" defaultChecked={profile.digest_opt_in} onChange={digest} /> Weekly WhatsApp Update</label>
      </section>
      <button className="btn block" onClick={out}>{t('Log out')}</button>
    </div>
  );
}
