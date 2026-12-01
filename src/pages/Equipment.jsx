import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '../lib/db.js';
import { EQUIPMENT_TYPES, CITIES } from '../lib/config.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { compressImage } from '../lib/img.js';
import { t, useLang } from '../lib/i18n.js';
import { BackBtn, Chip, Sheet, Spinner, fmtMoney, statusKind, useConfirm, useToast } from '../components/ui.jsx';

const STATUS_LABEL = { draft: 'Draft', pending: 'In review', live: 'Live', paused: 'Paused', rejected: 'Needs changes' };

function useUrl(bucket, path) {
  const [u, setU] = useState('');
  useEffect(() => { let on = true; if (path) db.url(bucket, path).then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [bucket, path]);
  return u;
}
function Thumb({ path, alt = '' }) { const u = useUrl('machine-photos', path); return u ? <img src={u} alt={alt} loading="lazy" /> : <div className="ph-img" />; }

export function readiness(m, photos, proofs) {
  const kinds = new Set(proofs.map((p) => p.kind));
  const proofOk = kinds.has('rc') || (kinds.has('insurance') && kinds.has('invoice'));
  return {
    photos: photos.length >= 3, rate: Number(m.monthly_rate) > 0, proof: proofOk,
    ready: photos.length >= 3 && Number(m.monthly_rate) > 0 && proofOk,
  };
}

// ------------------------------------------------------------------ list
export default function EquipmentList() {
  useLang();
  const { profile } = useAuth();
  const { rows: machines } = useRows('equipment', { eq: { owner_id: profile.id }, order: ['created_at', false] });
  const { rows: photos } = useRows('equipment_photos');
  const { rows: tech } = useRows('technician_requests', { eq: { owner_id: profile.id } });
  const { rows: ops } = useRows('operator_requests', { eq: { owner_id: profile.id } });
  const [, setToast, toastEl] = useToast();
  const [confirm, confirmEl] = useConfirm();
  const [sheet, setSheet] = useState(null); // {kind:'tech'|'op', machine}

  const [opt, setOpt] = useState({});
  const toggle = async (m) => {
    const next = !(opt[m.id] ?? m.available);
    const ok = await confirm(
      next ? 'Mark machine as Available?' : 'Mark machine as Not available?',
      next ? `${m.make_model} will be shown as available for hire.` : `${m.make_model} will be hidden from new hire enquiries.`,
      next ? 'Mark Available' : 'Mark Not Available',
    );
    if (!ok) return;
    setOpt((o) => ({ ...o, [m.id]: next })); // instant on screen, saved in the background
    try { await db.from('equipment').update({ available: next }, { eq: { id: m.id } }); } catch { setToast('Could not save. Please try again.'); }
    setOpt((o) => { const c = { ...o }; delete c[m.id]; return c; });
  };
  if (!machines) return <div className="stack"><Spinner /><Spinner /></div>;

  const open = (list, id) => list?.find((r) => r.equipment_id === id && ['requested', 'assigned', 'visited', 'matching'].includes(r.status));
  return (
    <div className="stack">
      {toastEl}
      {confirmEl}
      <div className="row between wrap-r">
        <h1 style={{ margin: 0 }}>{t('Equipment')}</h1>
        <Link className="btn primary small" to="/app/equipment/new">+ {t('Add machine')}</Link>
      </div>
      {machines.length === 0 && (
        <div className="card center stack"><p><strong>No machines yet.</strong></p><p className="muted small">Add a machine. Needs 3 photos, a monthly rate and proof of ownership.</p><Link className="btn primary" to="/app/equipment/new">{t('Add machine')}</Link></div>
      )}
      {machines.map((m) => {
        const ph = (photos || []).filter((p) => p.equipment_id === m.id);
        const live = m.status === 'live';
        const techOpen = open(tech, m.id); const opOpen = open(ops, m.id);
        return (
          <article key={m.id} className="eq-card stack">
            <Link to={`/app/equipment/${m.id}`} className="row" style={{ color: 'inherit', textDecoration: 'none', alignItems: 'flex-start', gap: '.85rem' }}>
              <div className="eq-thumb">{ph[0] ? <Thumb path={ph[0].path} alt={m.make_model} /> : <div className="ph-img" />}</div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row between wrap-r" style={{ gap: '.35rem' }}>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--navy)' }}>{m.make_model}</strong>
                  {m.monthly_rate ? <span className="eq-rate">{fmtMoney(m.monthly_rate)}/mo</span> : <span className="small muted">No rate yet</span>}
                </div>
                <div className="small muted" style={{ marginTop: '.15rem' }}>{m.type}{m.year ? ` · ${m.year}` : ''}{m.city ? ` · ${m.city}` : ''}</div>
                <div className="row wrap-r" style={{ marginTop: '.4rem', gap: '.35rem' }}>
                  <Chip kind={statusKind(m.status)}>{STATUS_LABEL[m.status]}</Chip>
                  {m.added_by_admin && <Chip kind="orange">Added by RIGR</Chip>}
                </div>
              </div>
            </Link>
            <div className="eq-bar">
              <label className="row" style={{ marginBottom: 0 }}>
                <span className="switch"><input type="checkbox" role="switch" checked={opt[m.id] ?? m.available} onChange={() => toggle(m)} aria-label={`${m.make_model} available`} /><i /></span>
                <span className="small" style={{ fontWeight: 700, color: 'var(--navy)' }}>{t('Available')}</span>
              </label>
              <Link to={`/app/equipment/${m.id}`} className="small" style={{ fontWeight: 700, textDecoration: 'none', color: 'var(--muted)' }}>Edit →</Link>
            </div>
            {m.status === 'rejected' && <div className="small field-error">{m.reject_reason}</div>}
            <div className="eq-actions">
              <button className="btn small" disabled={!live || !!techOpen} onClick={() => setSheet({ kind: 'tech', machine: m })}>{techOpen ? 'Technician requested' : t('Request technician')}</button>
              <button className="btn small" disabled={!live || !!opOpen} onClick={() => setSheet({ kind: 'op', machine: m })}>{opOpen ? 'Operator requested' : t('Request operator')}</button>
            </div>
            {!live && <p className="small muted" style={{ margin: 0 }}>These buttons work once the machine is live.</p>}
            {(tech || []).filter((r) => r.equipment_id === m.id && r.status !== 'closed').slice(0, 1).map((r) => <RequestLine key={r.id} label="Technician" r={r} />)}
            {(ops || []).filter((r) => r.equipment_id === m.id && r.status === 'provided').slice(0, 1).map((r) => (<div key={r.id} className="row"><span className="tick" aria-hidden="true">✔</span><Chip kind="ok">Operator provided</Chip></div>))}
            {(ops || []).filter((r) => r.equipment_id === m.id && ['requested', 'matching'].includes(r.status)).slice(0, 1).map((r) => <RequestLine key={r.id} label="Operator" r={r} />)}
          </article>
        );
      })}
      {sheet?.kind === 'tech' && <TechSheet machine={sheet.machine} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'op' && <OpSheet machine={sheet.machine} onClose={() => setSheet(null)} />}
    </div>
  );
}

const TECH_LABEL = { requested: 'Requested. RIGR will acknowledge within 2 business hours.', assigned: 'Technician assigned', visited: 'Visited', closed: 'Closed', declined: 'Declined' };
const OP_LABEL = { requested: 'Requested', matching: 'Being matched', provided: 'Operator provided', closed: 'Closed', declined: 'Declined' };
function RequestLine({ label, r }) {
  const text = label === 'Technician' ? TECH_LABEL[r.status] : OP_LABEL[r.status];
  return <p className="small"><strong>{label}:</strong> {text}{r.technician_name ? ` (${r.technician_name})` : ''}</p>;
}

// ------------------------------------------------------------------ technician request
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];
function TechSheet({ machine, onClose }) {
  const { profile } = useAuth();
  const [f, setF] = useState({ problem_type: PROBLEMS[0], details: '', urgency: 'planned', preferred_time: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      await db.from('technician_requests').insert({ owner_id: profile.id, equipment_id: machine.id, city: machine.city, ...f });
      setDone(true);
    } catch (x) { setErr(/open|policy|row-level/i.test(x.message) ? 'There is already an open request for this machine.' : x.message); }
    setBusy(false);
  };
  return (
    <Sheet title="Request a technician" onClose={onClose}>
      {done ? (
        <div className="stack"><div className="alert-ok">Request sent. RIGR replies within 2 business hours.</div><button className="btn primary block" onClick={onClose}>Done</button></div>
      ) : (
        <form onSubmit={send} className="stack">
          <p className="small muted">{machine.make_model}. Visit and labour are free. Parts are not covered unless RIGR agrees otherwise.</p>
          <div><label htmlFor="tp">What is the problem?</label><select id="tp" value={f.problem_type} onChange={set('problem_type')}>{PROBLEMS.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div><label htmlFor="td">Details (optional)</label><textarea id="td" rows={3} maxLength={500} value={f.details} onChange={set('details')} /></div>
          <div><label htmlFor="tu">How urgent?</label><select id="tu" value={f.urgency} onChange={set('urgency')}><option value="breakdown">Machine is down</option><option value="soon">Within a few days</option><option value="planned">Planned service</option></select></div>
          <div><label htmlFor="tt">Preferred time (optional)</label><input id="tt" type="text" maxLength={80} value={f.preferred_time} onChange={set('preferred_time')} placeholder="e.g. Tomorrow morning" /></div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Send request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ operator request
function OpSheet({ machine, onClose }) {
  const { profile } = useAuth();
  const [f, setF] = useState({ skill: machine.type, shift: 'Day', start_date: '', duration: 'Long term', language: 'Hindi', notes: '', show_success: false });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await db.from('operator_requests').insert({ owner_id: profile.id, equipment_id: machine.id, city: machine.city, ...f, start_date: f.start_date || null }); setDone(true); }
    catch (x) { setErr(/open|policy|row-level/i.test(x.message) ? 'There is already an open request for this machine.' : x.message); }
    setBusy(false);
  };
  return (
    <Sheet title="Request an operator" onClose={onClose}>
      {done ? (
        <div className="stack"><div className="alert-ok">Request sent. RIGR will find an operator.</div><button className="btn primary block" onClick={onClose}>Done</button></div>
      ) : (
        <form onSubmit={send} className="stack">
          <p className="small muted">{machine.make_model}. RIGR connects you with an operator at no fee. You pay the operator's monthly salary directly.</p>
          <div><label htmlFor="os">Machine skill needed</label><input id="os" value={f.skill} onChange={set('skill')} maxLength={80} /></div>
          <div className="grid2">
            <div><label htmlFor="osh">Shift</label><select id="osh" value={f.shift} onChange={set('shift')}><option>Day</option><option>Night</option><option>Both</option></select></div>
            <div><label htmlFor="osd">Start date</label><input id="osd" type="date" value={f.start_date} onChange={set('start_date')} /></div>
          </div>
          <div className="grid2">
            <div><label htmlFor="odu">Duration</label><select id="odu" value={f.duration} onChange={set('duration')}><option>Long term</option><option>1 to 3 months</option><option>Less than 1 month</option></select></div>
            <div><label htmlFor="ol">Language</label><select id="ol" value={f.language} onChange={set('language')}><option>Hindi</option><option>English</option><option>Punjabi</option><option>Other</option></select></div>
          </div>
          <div><label htmlFor="on">Notes (optional)</label><textarea id="on" rows={2} maxLength={300} value={f.notes} onChange={set('notes')} /></div>
          <label className="row" style={{ fontWeight: 400, alignItems: 'flex-start' }}><input type="checkbox" checked={f.show_success} onChange={set('show_success')} style={{ marginTop: 6 }} /><span>If RIGR provides an operator, share it in the General room as a success story. No name, no salary.</span></label>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Send request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ add / edit
export function EquipmentForm() {
  useLang();
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const nav = useNavigate();
  const { profile } = useAuth();
  const [m, setM] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [proofs, setProofs] = useState([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [confirm, confirmEl] = useConfirm();
  const blank = { type: EQUIPMENT_TYPES[0], make_model: '', capacity: '', capacity_unit: 't', year: '', city: 'Delhi', monthly_rate: '', reg_number: '', serial_number: '', insurance_expiry: '', fitness_expiry: '' };

  const reload = async () => {
    if (isNew) { setM(blank); return; }
    const [row] = await db.from('equipment').select({ eq: { id } });
    if (!row) { nav('/app/equipment', { replace: true }); return; }
    setM(row);
    setPhotos(await db.from('equipment_photos').select({ eq: { equipment_id: id } }));
    setProofs(await db.from('equipment_proofs').select({ eq: { equipment_id: id } }));
  };
  useEffect(() => { reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return <Spinner />;

  const set = (k) => (e) => setM({ ...m, [k]: e.target.value });
  const clean = () => ({
    type: m.type, make_model: m.make_model.trim(), capacity: m.capacity === '' ? null : Number(m.capacity), capacity_unit: m.capacity_unit,
    year: m.year === '' ? null : Number(m.year), city: m.city, monthly_rate: m.monthly_rate === '' ? null : Number(m.monthly_rate),
    reg_number: m.reg_number || null, serial_number: m.serial_number || null, insurance_expiry: m.insurance_expiry || null, fitness_expiry: m.fitness_expiry || null,
  });
  const valid = () => {
    if (!m.make_model.trim()) return 'Enter the make and model.';
    if (m.year !== '' && (Number(m.year) < 1980 || Number(m.year) > new Date().getFullYear() + 1)) return 'Enter a valid year.';
    if (m.monthly_rate !== '' && !(Number(m.monthly_rate) > 0)) return 'Enter the monthly rate as a number.';
    return '';
  };
  const save = async (e, skipConfirm = false) => {
    e?.preventDefault(); const v = valid(); if (v) { setErr(v); return null; }
    if (!skipConfirm) {
      const ok = await confirm(
        isNew ? 'Save new machine?' : 'Save machine details?',
        isNew ? `Add ${m.make_model.trim()} to your fleet?` : `Update details for ${m.make_model.trim()}?`,
        isNew ? 'Save machine' : 'Save changes',
      );
      if (!ok) return null;
    }
    setBusy('save'); setErr(''); setMsg('');
    try {
      let row;
      if (isNew) { [row] = await db.from('equipment').insert({ owner_id: profile.id, status: 'draft', available: true, ...clean() }); nav(`/app/equipment/${row.id}`, { replace: true }); }
      else { [row] = await db.from('equipment').update(clean(), { eq: { id } }); setM(row || m); setMsg(m.status === 'live' ? 'Saved. RIGR will check the changes before it shows as live again.' : 'Saved.'); await reload(); }
      setBusy(''); return row;
    } catch (x) { setErr(x.message); setBusy(''); return null; }
  };

  const addPhotos = async (files) => {
    const list = [...files]; if (!list.length) return;
    if (photos.length + list.length > 8) { setErr('You can add up to 8 photos.'); return; }
    setBusy('photo'); setErr('');
    try {
      for (const f of list) {
        const blob = await compressImage(f, 1600, 0.8);
        const path = await db.upload('machine-photos', `${profile.id}/${id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`, blob);
        const [row] = await db.from('equipment_photos').insert({ equipment_id: id, path });
        const chk = await db.callFn('photo-check', { photoId: row.id }).catch(() => ({}));
        if (chk.rejected) setErr('One photo was removed. Upload a normal machine photo.');
      }
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const removePhoto = async (p) => { await db.from('equipment_photos').delete({ eq: { id: p.id } }); reload(); };
  const addProof = async (kind, file) => {
    if (!file) return; setBusy(kind); setErr('');
    try {
      const blob = file.type === 'application/pdf' ? file : await compressImage(file, 2000, 0.85);
      const path = await db.upload('machine-photos', `${profile.id}/${id}/proof-${kind}-${Date.now()}`, blob);
      await db.from('equipment_proofs').delete({ eq: { equipment_id: id, kind } });
      await db.from('equipment_proofs').insert({ equipment_id: id, kind, path });
      await reload();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  const submit = async () => {
    const ok = await confirm('Send machine for review?', `Publish ${m.make_model.trim()} to RIGR for approval?`, 'Send for review');
    if (!ok) return;
    const row = await save(null, true); if (isNew || !row) return;
    setBusy('submit');
    try { await db.from('equipment').update({ status: 'pending' }, { eq: { id } }); setMsg('Sent to RIGR for review.'); await reload(); }
    catch (x) { setErr(x.message); }
    setBusy('');
  };

  const removeMachine = async () => {
    if (isNew) return;
    const ok = await confirm(
      'Delete this machine?',
      `Remove ${m.make_model.trim() || 'this machine'} from your listings? This cannot be undone.`,
      'Delete machinery',
    );
    if (!ok) return;
    setBusy('delete'); setErr('');
    try {
      await db.from('equipment').delete({ eq: { id } });
      nav('/app/equipment', { replace: true });
    } catch (x) {
      setErr(x.message);
      setBusy('');
    }
  };

  const r = isNew ? { photos: false, rate: false, proof: false, ready: false } : readiness(m, photos, proofs);
  const has = (k) => proofs.some((p) => p.kind === k);
  const canSubmit = !isNew && r.ready && ['draft', 'rejected', 'paused'].includes(m.status);

  return (
    <div className="stack">
      {confirmEl}
      <div className="row" style={{ gap: '.6rem' }}><BackBtn to="/app/equipment" /><h1 style={{ margin: 0 }}>{isNew ? t('Add machine') : m.make_model || 'Machine'}</h1></div>
      {!isNew && <div className="row wrap-r"><Chip kind={statusKind(m.status)}>{STATUS_LABEL[m.status]}</Chip>{m.added_by_admin && <Chip kind="orange">Added by RIGR</Chip>}</div>}
      {m.status === 'rejected' && <div className="alert-error">{m.reject_reason}</div>}
      <form id="eq-form" onSubmit={save} className="stack" noValidate>
        <div><label htmlFor="ty">Machine type</label><select id="ty" value={m.type} onChange={set('type')}>{EQUIPMENT_TYPES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div><label htmlFor="mm">Make and model</label><input id="mm" value={m.make_model} onChange={set('make_model')} placeholder="e.g. JCB 3DX" maxLength={80} /></div>
        <div className="grid2">
          <div><label htmlFor="cap">Capacity</label><div className="row"><input id="cap" type="number" inputMode="decimal" value={m.capacity ?? ''} onChange={set('capacity')} /><select aria-label="Unit" value={m.capacity_unit || 't'} onChange={set('capacity_unit')} style={{ width: 'auto' }}><option>t</option><option>m</option><option>kW</option><option>kVA</option><option>cu.m</option></select></div></div>
          <div><label htmlFor="yr">Year</label><input id="yr" type="number" inputMode="numeric" value={m.year ?? ''} onChange={set('year')} /></div>
        </div>
        <div><label htmlFor="ci">City where it is</label><select id="ci" value={m.city || ''} onChange={set('city')}>{CITIES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div>
          <label htmlFor="rt">Monthly rate (₹)</label>
          <input id="rt" type="number" inputMode="numeric" value={m.monthly_rate ?? ''} onChange={set('monthly_rate')} />
          <p className="hint">Monthly rate. Diesel, driver stay and transport are excluded.</p>
        </div>
        <details className="card"><summary><strong>Private details</strong> <span className="small muted">(only RIGR sees these)</span></summary>
          <div className="stack" style={{ marginTop: '.6rem' }}>
            <div><label htmlFor="rg">Registration number</label><input id="rg" value={m.reg_number || ''} onChange={set('reg_number')} /></div>
            <div><label htmlFor="sn">Serial number</label><input id="sn" value={m.serial_number || ''} onChange={set('serial_number')} /></div>
            <div className="grid2"><div><label htmlFor="ie">Insurance expiry</label><input id="ie" type="date" value={m.insurance_expiry || ''} onChange={set('insurance_expiry')} /></div><div><label htmlFor="fe">Fitness expiry</label><input id="fe" type="date" value={m.fitness_expiry || ''} onChange={set('fitness_expiry')} /></div></div>
          </div>
        </details>
        {err && <div className="field-error" role="alert">{err}</div>}
        {msg && <div className="alert-ok" role="status">{msg}</div>}
      </form>

      {!isNew && (
        <>
          <section className="card stack">
            <h2>Photos <span className="small muted">({photos.length}/8, at least 3)</span></h2>
            <div className="photo-grid">
              {photos.map((p) => (<div key={p.id} className="photo"><Thumb path={p.path} alt="Machine" /><button type="button" className="x" aria-label="Remove photo" onClick={() => removePhoto(p)}>✕</button>{p.flagged && <span className="chip warn">Under review</span>}</div>))}
              {photos.length < 8 && (<label className="photo add">{busy === 'photo' ? '...' : '+ Add'}<input className="sr" type="file" accept="image/*" multiple onChange={(e) => addPhotos(e.target.files)} /></label>)}
            </div>
            <p className="hint">Clear photos of the whole machine. No phone numbers.</p>
          </section>

          <section className="card stack">
            <h2>Proof of ownership</h2>
            <p className="small muted">RC, or insurance plus purchase invoice.</p>
            {[['rc', 'Registration certificate (RC)'], ['insurance', 'Insurance copy (business name)'], ['invoice', 'Purchase invoice']].map(([k, label]) => (
              <div key={k} className="row between">
                <div><strong className="small">{label}</strong><div>{has(k) ? <Chip kind="ok">Uploaded</Chip> : <Chip>Not added</Chip>}</div></div>
                <label className="btn small" style={{ marginBottom: 0 }}>{busy === k ? '...' : has(k) ? 'Replace' : 'Upload'}<input className="sr" type="file" accept="image/*,application/pdf" onChange={(e) => addProof(k, e.target.files[0])} /></label>
              </div>
            ))}
          </section>

          <section className="card stack">
            <h2>Go live checklist</h2>
            <ul className="checklist">
              <li className={r.photos ? 'done' : ''}>{r.photos ? '✔' : '○'} At least 3 photos</li>
              <li className={r.rate ? 'done' : ''}>{r.rate ? '✔' : '○'} Monthly rate</li>
              <li className={r.proof ? 'done' : ''}>{r.proof ? '✔' : '○'} Proof of ownership</li>
            </ul>
            {m.status === 'pending' && <div className="alert-ok">RIGR is checking this machine. You will be told when it is live.</div>}
            {m.status === 'live' && <div className="alert-ok">Live. Changes need a quick RIGR check.</div>}
            {canSubmit && <button className="btn primary block" disabled={!!busy} onClick={submit}>Send for review</button>}
            {!r.ready && m.status !== 'live' && <p className="small muted">Finish the checklist to send this machine for review.</p>}
          </section>
        </>
      )}
      <button type="submit" form="eq-form" className="btn primary block" disabled={!!busy}>
        {busy === 'save' ? '...' : isNew ? 'Save and add photos' : t('Save')}
      </button>
      {!isNew && (
        <button type="button" className="btn danger block" disabled={!!busy} onClick={removeMachine}>
          {busy === 'delete' ? '...' : 'Delete machinery'}
        </button>
      )}
    </div>
  );
}
