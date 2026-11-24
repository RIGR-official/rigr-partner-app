import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { compressImage } from '../lib/img.js';
import { validPan, validGstin } from '../lib/validate.js';
import { t, useLang } from '../lib/i18n.js';
import { LangSwitch, Spinner } from '../components/ui.jsx';

const DOCS = [
  ['pan', 'PAN card copy'], ['gst', 'GST registration certificate'], ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business address proof'],
];

export default function Register() {
  useLang();
  const { session, profile, loading, refresh } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(null);
  if (loading) return <div className="wrap"><Spinner /></div>;
  if (!session || !profile) return <Navigate to="/login?join=1" replace />;
  if (profile.status === 'approved') return <Navigate to="/app/equipment" replace />;
  if (profile.status === 'pending' || profile.status === 'suspended') return <Navigate to="/app/status" replace />;
  return <Wizard profile={profile} step={step} setStep={setStep} refresh={refresh} nav={nav} />;
}

function Wizard({ profile, step, setStep, refresh, nav }) {
  const { rows: docs, reload } = useRows('kyc_documents', { eq: { owner_id: profile.id } });
  const detailsDone = !!(profile.business_name && profile.pan && profile.gstin);
  const docsDone = !!docs && DOCS.every(([k]) => docs.some((d) => d.kind === k));
  const current = step ?? (!detailsDone ? 1 : !docsDone ? 2 : !profile.alias_id ? 3 : 4);
  const go = (n) => setStep(n);
  return (
    <div>
      <header className="topbar"><Link to="/" className="brand">RIG<b>R</b></Link><LangSwitch /></header>
      <main className="wrap nobar stack">
        <div className="steps" aria-label={`Step ${current} of 4`}>{[1, 2, 3, 4].map((n) => <i key={n} className={n <= current ? 'on' : ''} />)}</div>
        {profile.status === 'rejected' && <div className="alert-error" role="alert"><strong>Please fix and send again.</strong> {profile.reject_reason}</div>}
        {current === 1 && <Details profile={profile} refresh={refresh} next={() => go(2)} />}
        {current === 2 && <Documents profile={profile} docs={docs} reload={reload} back={() => go(1)} next={() => go(3)} />}
        {current === 3 && <Alias profile={profile} refresh={refresh} back={() => go(2)} next={() => go(4)} />}
        {current === 4 && <Review profile={profile} refresh={refresh} back={() => go(3)} done={() => nav('/app/status')} />}
      </main>
    </div>
  );
}

function Details({ profile, refresh, next }) {
  const [f, setF] = useState({ business_name: profile.business_name || '', pan: profile.pan || '', gstin: profile.gstin || '', email: profile.email || '', digest: profile.digest_opt_in !== false, consent: false });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const pan = f.pan.trim().toUpperCase(); const gstin = f.gstin.trim().toUpperCase();
    const er = {};
    if (!f.business_name.trim()) er.business_name = 'Enter your business name.';
    if (!validPan(pan)) er.pan = 'PAN should look like ABCPE1234F.';
    const g = validGstin(gstin, pan); if (g) er.gstin = g;
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) er.email = 'This email does not look right.';
    if (!f.consent && !profile.business_name) er.consent = 'Please tick to agree.';
    setErr(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    await db.from('profiles').update({ business_name: f.business_name.trim(), pan, gstin, email: f.email.trim() || null, digest_opt_in: f.digest }, { eq: { id: profile.id } });
    await refresh(); setBusy(false); next();
  };
  return (
    <form onSubmit={submit} className="stack" noValidate>
      <h1>Your business</h1>
      <div><label htmlFor="bn">{t('Business name')}</label><input id="bn" type="text" value={f.business_name} onChange={set('business_name')} />{err.business_name && <p className="field-error">{err.business_name}</p>}<p className="hint">Only RIGR sees this. Other owners see your community name.</p></div>
      <div><label htmlFor="pan">PAN</label><input id="pan" type="text" autoCapitalize="characters" maxLength={10} value={f.pan} onChange={set('pan')} />{err.pan && <p className="field-error">{err.pan}</p>}</div>
      <div><label htmlFor="gst">GSTIN</label><input id="gst" type="text" autoCapitalize="characters" maxLength={15} value={f.gstin} onChange={set('gstin')} />{err.gstin && <p className="field-error">{err.gstin}</p>}</div>
      <div><label htmlFor="em">{t('Email (optional)')}</label><input id="em" type="email" value={f.email} onChange={set('email')} />{err.email && <p className="field-error">{err.email}</p>}</div>
      <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" checked={f.digest} onChange={set('digest')} /> Send me the weekly WhatsApp digest</label>
      {!profile.business_name && (<label className="row" style={{ fontWeight: 400, alignItems: 'flex-start' }}><input type="checkbox" checked={f.consent} onChange={set('consent')} style={{ marginTop: 6 }} /> <span>I agree to the <Link to="/privacy" target="_blank">Privacy policy</Link> and <Link to="/terms" target="_blank">Usage terms</Link>, and to RIGR keeping my PAN, GST and documents to verify my business.</span></label>)}
      {err.consent && <p className="field-error">{err.consent}</p>}
      <button className="btn primary block" disabled={busy}>{t('Continue')}</button>
    </form>
  );
}

function Documents({ profile, docs, reload, back, next }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const upload = async (kind, file) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { setErr('That file is too large. Please use a photo or PDF under 12 MB.'); return; }
    setBusy(kind); setErr('');
    try {
      const blob = file.type === 'application/pdf' ? file : await compressImage(file, 2000, 0.85);
      if (blob.size > 5 * 1024 * 1024) throw new Error('File is over 5 MB after shrinking. Please upload a clearer, smaller photo or PDF.');
      const path = await db.upload('owner-docs', `${profile.id}/${kind}-${Date.now()}`, blob);
      await db.from('kyc_documents').insert({ owner_id: profile.id, kind, path });
      reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const have = (k) => docs?.some((d) => d.kind === k);
  const all = DOCS.every(([k]) => have(k));
  return (
    <div className="stack">
      <h1>Documents</h1>
      <p className="muted">Take a clear photo or choose a PDF. Only RIGR staff can open these.</p>
      {DOCS.map(([k, label]) => (
        <div key={k} className="card row between">
          <div><strong>{label}</strong><div className="small">{have(k) ? <span className="chip ok">Uploaded</span> : <span className="chip warn">Needed</span>}</div></div>
          <label className="btn small" style={{ marginBottom: 0 }}>{busy === k ? '...' : have(k) ? 'Replace' : 'Upload'}<input className="sr" type="file" accept="image/*,application/pdf" capture={undefined} onChange={(e) => upload(k, e.target.files[0])} /></label>
        </div>
      ))}
      {err && <div className="field-error" role="alert">{err}</div>}
      <div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" disabled={!all} onClick={next}>{t('Continue')}</button></div>
    </div>
  );
}

function Alias({ profile, refresh, back, next }) {
  const [offers, setOffers] = useState(null);
  const [fresh, setFresh] = useState(0);
  const [sel, setSel] = useState(profile.alias_id || null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const left = 2 - (profile.alias_refreshes || 0);
  useEffect(() => { db.rpc('offer_aliases').then(setOffers).catch((e) => setErr(e.message)); }, []);
  const more = async () => {
    setBusy(true);
    try { const r = await db.rpc('more_aliases'); setFresh(r.length - offers.length); setOffers(r); await refresh(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const choose = async () => {
    setBusy(true); setErr('');
    try { await db.rpc('choose_alias', { pick: sel }); await refresh(); next(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  if (profile.alias_id) return (<div className="stack"><h1>Your community name</h1><div className="alert-ok">You are already set up with a community name.</div><div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" onClick={next}>{t('Continue')}</button></div></div>);
  return (
    <div className="stack">
      <h1>Pick your community name</h1>
      <p className="muted">This is the only name other owners will see. It is locked once you confirm. Names are held for you for 24 hours.</p>
      {offers && offers.length === 0 && <div className="alert-warn" role="alert"><strong>We are adding more community names.</strong> Your details are saved. Please come back in a little while; RIGR has been alerted.</div>}
      {!offers ? <Spinner /> : (
        <div className="alias-list" role="radiogroup" aria-label="Community names">
          {offers.map((o, i) => (
            <button key={o.id} type="button" role="radio" aria-checked={sel === o.id} className={`alias-opt ${sel === o.id ? 'sel' : ''} ${i < fresh ? 'new' : ''}`} onClick={() => setSel(o.id)}>
              <span aria-hidden="true">{sel === o.id ? '◉' : '○'}</span>{o.alias}
            </button>
          ))}
        </div>
      )}
      {err && <div className="field-error" role="alert">{err}</div>}
      <button className="btn block" disabled={busy || left <= 0 || !offers} onClick={more}>{left > 0 ? `Show 3 more (${left} left)` : 'No more refreshes. Pick any of your 9 names.'}</button>
      <div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" disabled={!sel || busy} onClick={choose}>Confirm name</button></div>
    </div>
  );
}

function Review({ profile, refresh, back, done }) {
  const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); await db.from('profiles').update({ status: 'pending' }, { eq: { id: profile.id } }); await refresh(); done(); };
  return (
    <div className="stack">
      <h1>Ready to send</h1>
      <div className="card"><p><strong>{profile.business_name}</strong></p><p className="small muted">PAN {profile.pan} · GSTIN {profile.gstin}</p></div>
      <p>RIGR checks your documents against these numbers. You will get a message when the review is done.</p>
      <div className="row"><button className="btn" onClick={back}>{t('Back')}</button><button className="btn primary grow" disabled={busy} onClick={submit}>{t('Submit')}</button></div>
    </div>
  );
}
