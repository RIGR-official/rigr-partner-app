import { useState } from 'react';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { Chip, Sheet, Spinner, fmtDate, statusKind } from '../components/ui.jsx';

const LABEL = { requested: 'Requested', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };

export default function Parking() {
  useLang();
  const { profile } = useAuth();
  const { rows: locs } = useRows('parking_locations', { eq: { active: true } });
  const { rows: reqs } = useRows('parking_requests', { eq: { owner_id: profile.id }, order: ['created_at', false], limit: 20 });
  const { rows: machines } = useRows('equipment', { eq: { owner_id: profile.id } });
  const [sheet, setSheet] = useState(null);
  const loc = (id) => locs?.find((l) => l.id === id);
  const mach = (id) => machines?.find((m) => m.id === id)?.make_model;
  const cancel = async (r) => { await db.from('parking_requests').update({ status: 'cancelled' }, { eq: { id: r.id } }); };
  return (
    <div className="stack">
      <h1>{t('Parking')}</h1>
      <p className="small muted">Free parking for your machines at RIGR-managed yards. Each request is approved by RIGR.</p>
      {!locs ? <Spinner /> : locs.length === 0 ? <div className="card center"><p>No yards are open for requests right now.</p></div> : locs.map((l) => (
        <article key={l.id} className="card stack">
          <strong>{l.name}</strong>
          <div className="small muted">{l.address}</div>
          <div className="small">Up to {l.max_days} days per request</div>
          <div className="row"><button className="btn primary" onClick={() => setSheet(l)}>Request parking</button>{l.map_url && <a className="btn" href={l.map_url} target="_blank" rel="noopener noreferrer">Map</a>}</div>
        </article>
      ))}
      <h2>Your requests</h2>
      {!reqs ? <Spinner /> : reqs.length === 0 ? <p className="muted small">No requests yet.</p> : reqs.map((r) => (
        <div key={r.id} className="card stack">
          <div className="row between"><strong>{loc(r.location_id)?.name || 'Yard'}</strong><Chip kind={statusKind(r.status)}>{LABEL[r.status]}</Chip></div>
          <div className="small muted">{fmtDate(r.from_date)} to {fmtDate(r.to_date)}{mach(r.equipment_id) ? ` · ${mach(r.equipment_id)}` : ''}</div>
          {r.admin_note && <p className="small">RIGR: {r.admin_note}</p>}
          {r.status === 'requested' && <button className="btn small" onClick={() => cancel(r)}>{t('Cancel')}</button>}
        </div>
      ))}
      {sheet && <ParkSheet loc={sheet} machines={machines || []} profileId={profile.id} onClose={() => setSheet(null)} />}
    </div>
  );
}

function ParkSheet({ loc, machines, profileId, onClose }) {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ equipment_id: machines[0]?.id || '', from_date: today, to_date: today });
  const [err, setErr] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault(); setErr('');
    const days = (new Date(f.to_date) - new Date(f.from_date)) / 86400000 + 1;
    if (!(days >= 1)) { setErr('The end date must be after the start date.'); return; }
    if (days > loc.max_days) { setErr(`This yard allows up to ${loc.max_days} days per request.`); return; }
    setBusy(true);
    try { await db.from('parking_requests').insert({ owner_id: profileId, location_id: loc.id, equipment_id: f.equipment_id || null, from_date: f.from_date, to_date: f.to_date }); setDone(true); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <Sheet title={`Parking: ${loc.name}`} onClose={onClose}>
      {done ? <div className="stack"><div className="alert-ok">Request sent. RIGR will confirm shortly.</div><button className="btn primary block" onClick={onClose}>Done</button></div> : (
        <form onSubmit={send} className="stack">
          <div><label htmlFor="pm">Machine</label><select id="pm" value={f.equipment_id} onChange={set('equipment_id')}>{machines.map((m) => <option key={m.id} value={m.id}>{m.make_model}</option>)}{machines.length === 0 && <option value="">No machines added</option>}</select></div>
          <div className="grid2"><div><label htmlFor="pf">From</label><input id="pf" type="date" min={today} value={f.from_date} onChange={set('from_date')} /></div><div><label htmlFor="pt">To</label><input id="pt" type="date" min={f.from_date} value={f.to_date} onChange={set('to_date')} /></div></div>
          <p className="small muted">Parking is at the owner's own risk as set out in the <a href="/terms" target="_blank">Usage terms</a>.</p>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Send request</button>
        </form>
      )}
    </Sheet>
  );
}
