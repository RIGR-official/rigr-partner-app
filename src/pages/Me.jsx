import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { enablePush } from '../lib/push.js';
import { getLang, setLang, t, useLang } from '../lib/i18n.js';
import { Chip, fmtDate, useConfirm, useToast } from '../components/ui.jsx';

export default function Me() {
  useLang();
  const { profile, alias } = useAuth();
  const nav = useNavigate();
  const { rows: notes, reload } = useRows('notifications', { eq: { user_id: profile.id }, order: ['created_at', false], limit: 20 });
  const [, setToast, toastEl] = useToast();
  const [pushBusy, setPushBusy] = useState(false);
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
      <h1>{t('Me')}</h1>
      <div className="card"><p className="small muted">Your community name</p><strong>{alias || 'Not chosen yet'}</strong><p className="small muted" style={{ marginTop: 6 }}>{profile.business_name} is known only to RIGR.</p></div>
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
