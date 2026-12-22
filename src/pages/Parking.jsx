import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, HardHat, MapPin, SquareParking, Wrench } from 'lucide-react';
import { db } from '../lib/db.js';
import { sendRequestReceipt } from '../lib/requestNotifications.js';
import { useNotificationHighlight } from '../lib/useNotificationHighlight.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { Chip, RequestTimestamp, Sheet, Spinner, fmtDate, statusKind, useConfirm, useToast } from '../components/ui.jsx';

const PARK_LABEL = { requested: 'Requested', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
const OP_LABEL = { requested: 'Requested', matching: 'Being matched', provided: 'Operator provided', closed: 'Closed', declined: 'Declined' };
const TECH_LABEL = { requested: 'Requested (Acknowledged in 2 hrs)', assigned: 'Technician assigned', visited: 'Visited', closed: 'Closed', declined: 'Declined' };
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];
function RequestGroup({ entries, title, kind, labels, cancelStates, cancelRequest, cancelling, highlightedRequest, children }) {
  if (!entries?.length) return null;
  return (
    <section className="benefit-section" aria-labelledby={kind + '-history-heading'}>
      <h2 id={kind + '-history-heading'}>{title}</h2>
      {entries.map((r) => (
        <article key={r.id} data-notification-ref={r.id} className={`benefit-request ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
          <Chip kind={['assigned', 'visited'].includes(r.status) ? 'ok' : statusKind(r.status)}>{labels[r.status] || r.status}</Chip>
          {children(r)}
          <div className="row between wrap-r">
            <RequestTimestamp value={r.created_at} />
            {cancelStates.includes(r.status) && (
              <button type="button" className="btn small danger" disabled={!!cancelling} onClick={() => cancelRequest(r)}>
                {cancelling === r.id ? 'Cancelling…' : t('Cancel')}
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}

export default function Parking() {
  useLang();
  const { profile } = useAuth();
  const [confirm, confirmEl] = useConfirm();
  const nav = useNavigate();
  const [sheet, setSheet] = useState(null); // { type: 'parking'|'operator'|'expert', data: any }
  const highlightedRequest = useNotificationHighlight();

  // Rows for all 3 benefits
  const { rows: locs } = useRows('parking_locations', { eq: { active: true } });
  const { rows: parkReqs, reload: reloadParking } = useRows('parking_requests', { eq: { owner_id: profile?.id }, order: ['created_at', false], limit: 20 });
  const { rows: opReqs, reload: reloadOperators } = useRows('operator_requests', { eq: { owner_id: profile?.id }, order: ['created_at', false], limit: 20 });
  const { rows: techReqs, reload: reloadTechnicians } = useRows('technician_requests', { eq: { owner_id: profile?.id }, order: ['created_at', false], limit: 20 });
  const { rows: machines } = useRows('equipment', { eq: { owner_id: profile?.id } });

  const loc = (id) => locs?.find((l) => l.id === id);
  const mach = (id) => machines?.find((m) => m.id === id)?.make_model;

  const [cancelling, setCancelling] = useState(null);
  const [, setToast, toast] = useToast();
  const cancelRequest = async (r, kind, reload) => {
    if (cancelling || !(await confirm('Cancel this request?', mach(r.equipment_id) || fmtDate(r.created_at), 'Cancel request'))) return;
    setCancelling(r.id);
    try {
      const cancelled = await db.rpc('cancel_benefit_request', { request_kind: kind, request_id: r.id });
      if (cancelled) sendRequestReceipt(kind, 'cancelled', r.id);
      await reload();
      setToast(cancelled ? 'Request cancelled.' : 'This request can no longer be cancelled.');
    } catch (error) {
      setToast(error.code === 'PGRST202'
        ? 'Cancellation needs the Benefits database update. Please contact RIGR.'
        : error.code === 'PT401' ? 'Your session expired. Please sign in again.'
          : 'Could not cancel the request. Please try again.');
    } finally {
      setCancelling(null);
    }
  };

  const requestControls = { cancelling, highlightedRequest };
  return (
    <div className="owner-page owner-benefits stack">
      {toast}
      {confirmEl}
      <div className="owner-heading">
        <h1>{t('Membership Benefits')}</h1>
      </div>
      <div className="benefit-actions">
        <button type="button" onClick={() => setSheet({ type: 'parking', data: null })}>
          <SquareParking aria-hidden /><span>{t('Book Free Parking')}</span><ChevronRight aria-hidden />
        </button>
        <button type="button" onClick={() => setSheet({ type: 'operator' })}>
          <HardHat aria-hidden /><span>{t('Request Operator')}</span><ChevronRight aria-hidden />
        </button>
        <button type="button" onClick={() => setSheet({ type: 'expert', data: machines?.[0] || null })}>
          <Wrench aria-hidden /><span>{t('Expert Service')}</span><ChevronRight aria-hidden />
        </button>
      </div>
      <section className="benefit-section" aria-labelledby="parking-locations">
        <h2 id="parking-locations">Parking locations</h2>
        {!locs ? <Spinner /> : !locs.length ? <p className="small muted">No yards are open for requests right now.</p> : locs.map((l) => (
          <article className="benefit-yard" key={l.id}>
            <MapPin size={20} aria-hidden />
            <div>
              <strong>{l.name}</strong>
              {l.address && <p>{l.address}</p>}
              <small>Up to {l.max_days} days · {l.slots} parking slot{l.slots === 1 ? '' : 's'}</small>
            </div>
            <button type="button" className="btn small" onClick={() => setSheet({ type: 'parking', data: l })}>{t('Book')}</button>
          </article>
        ))}
      </section>

      <RequestGroup {...requestControls} kind="parking" entries={parkReqs} title={t('Parking Requests')} labels={PARK_LABEL}
        cancelStates={['requested']} cancelRequest={(r) => cancelRequest(r, 'parking', reloadParking)}>
        {(r) => <>
          <strong>{loc(r.location_id)?.name || [r.state, r.pincode].filter(Boolean).join(' · ') || t('Yard')}</strong>
          <p>{fmtDate(r.from_date)} – {fmtDate(r.to_date)}{mach(r.equipment_id) ? ` · ${mach(r.equipment_id)}` : ''}</p>
        </>}
      </RequestGroup>
      <RequestGroup {...requestControls} kind="operator" entries={opReqs} title={t('Operator Requests')} labels={OP_LABEL}
        cancelStates={['requested', 'matching']} cancelRequest={(r) => cancelRequest(r, 'operator', reloadOperators)}>
        {(r) => <>
          <strong>{mach(r.equipment_id) || r.skill || t('Operator')}</strong>
          <p>{r.shift || 'Day'} · {r.duration || 'Long term'} · {r.operator_count ?? 1} × {r.skill || t('Operator')} ({r.language || 'Hindi'}){r.start_date ? ` · Starts ${fmtDate(r.start_date)}` : ''}</p>
        </>}
      </RequestGroup>
      <RequestGroup {...requestControls} kind="technician" entries={techReqs} title={t('Technician Requests')} labels={TECH_LABEL}
        cancelStates={['requested']} cancelRequest={(r) => cancelRequest(r, 'technician', reloadTechnicians)}>
        {(r) => <>
          <strong>{r.problem_type || 'General Service'}{mach(r.equipment_id) ? ` · ${mach(r.equipment_id)}` : ''}</strong>
          <p>Urgency: {r.urgency || 'Planned'}{r.preferred_time ? ` · Preferred: ${r.preferred_time}` : ''}</p>
        </>}
      </RequestGroup>

      {/* Sheets / Modals */}
      {sheet?.type === 'parking' && (
        <ParkSheet
          loc={sheet.data}
          locations={locs || []}
          machines={machines || []}
          profileId={profile?.id}
          onClose={() => setSheet(null)}
          onAddMachine={() => { setSheet(null); nav('/app/equipment/new'); }}
        />
      )}
      {sheet?.type === 'operator' && (
        <BenefitOpSheet machines={machines?.filter((machine) => machine.status === 'live') || []}
          profileId={profile?.id} onSaved={reloadOperators} onClose={() => setSheet(null)} />
      )}
      {sheet?.type === 'expert' && (
        <BenefitTechSheet initialMachine={sheet.data} machines={machines || []} profileId={profile?.id} profileStatus={profile?.status} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 1. Parking Sheet
function ParkSheet({ loc, locations, machines, profileId, onClose, onAddMachine }) {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ equipment_id: machines[0]?.id || '', location_id: loc?.id || '', from_date: today, to_date: today, state: '', pincode: '' });
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const useCityDetails = f.location_id === '';
  const selectedLoc = locations.find((x) => x.id === f.location_id);
  const selectEquipment = (e) => {
    if (e.target.value === '__add_equipment__') {
      onAddMachine();
      return;
    }
    set('equipment_id')(e);
  };

  const send = async (e) => {
    e.preventDefault(); setErr('');
    const days = (new Date(f.to_date) - new Date(f.from_date)) / 86400000 + 1;
    if (!(days >= 1)) { setErr('The end date must be after the start date.'); return; }
    if (!useCityDetails && !selectedLoc) { setErr('That yard is no longer listed. Choose another location.'); return; }
    if (selectedLoc && days > selectedLoc.max_days) { setErr(`This yard allows up to ${selectedLoc.max_days} days per request.`); return; }
    if (useCityDetails && !f.state.trim()) { setErr('Enter your state.'); return; }
    if (useCityDetails && !/^\d{6}$/.test(f.pincode.trim())) { setErr('Enter a valid 6-digit pincode.'); return; }
    setBusy(true);
    try {
      const [request] = await db.from('parking_requests').insert({
        owner_id: profileId,
        location_id: selectedLoc?.id || null,
        equipment_id: f.equipment_id || null,
        from_date: f.from_date,
        to_date: f.to_date,
        state: useCityDetails ? f.state.trim() || null : null,
        pincode: useCityDetails ? f.pincode.trim() || null : null,
      });
      if (!request?.id) throw new Error('Could not save the parking request.');
      sendRequestReceipt('parking', 'received', request.id);
      setDone(true);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <Sheet title={`Book Parking${selectedLoc?.name ? `: ${selectedLoc.name}` : ''}`} onClose={onClose}>
      {done ? (
        <div className="stack">
          <div className="alert-ok">Free parking request sent! RIGR team will confirm your bay allocation.</div>
          <button type="button" className="btn primary block" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={send} className="stack">
          <div>
            <label htmlFor="plocation">RIGR Listed Location <span className="small muted">(Optional)</span></label>
            <select id="plocation" value={f.location_id} onChange={set('location_id')}>
              <option value="">Use My City Details</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.address}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="pm">Equipment</label>
            <select id="pm" value={f.equipment_id} onChange={selectEquipment}>
              {!machines.length && <option value="" disabled>Select a machine</option>}
              {machines.map((m) => <option key={m.id} value={m.id}>{m.make_model} ({m.type})</option>)}
              <option value="__add_equipment__">+ {t('Add machine')}</option>
            </select>
          </div>
          <div className="grid2">
            <div><label htmlFor="pf">From Date</label><input id="pf" type="date" min={today} value={f.from_date} onChange={set('from_date')} /></div>
            <div><label htmlFor="pt">To Date</label><input id="pt" type="date" min={f.from_date} value={f.to_date} onChange={set('to_date')} /></div>
          </div>
          <div className={`grid2 parking-city-fields${useCityDetails ? '' : ' is-locked'}`}>
            <div><label htmlFor="pst">State{useCityDetails ? ' *' : ''}</label><input id="pst" type="text" maxLength={60} required={useCityDetails} disabled={!useCityDetails} value={useCityDetails ? f.state : ''} onChange={set('state')} placeholder="e.g. Haryana" /></div>
            <div><label htmlFor="ppc">Pincode{useCityDetails ? ' *' : ''}</label><input id="ppc" type="text" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required={useCityDetails} disabled={!useCityDetails} value={useCityDetails ? f.pincode : ''} onChange={set('pincode')} placeholder="e.g. 122015" /></div>
          </div>
          <p className="small muted">Complimentary Parking for RIGR Members.</p>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Confirm Free Parking Request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ 2. Operator Sheet
function BenefitOpSheet({ machines, profileId, onSaved, onClose }) {
  const [f, setF] = useState({
    equipment_id: '',
    operator_count: '1',
    shift: 'Day',
    start_date: '',
    duration: 'Long term',
    language: 'Hindi',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const send = async (e) => {
    e.preventDefault();
    const selectedM = machines.find((x) => x.id === f.equipment_id);
    if (!selectedM) { setErr('Select a live machine.'); return; }
    setBusy(true); setErr('');
    try {
      const [request] = await db.from('operator_requests').insert({
        owner_id: profileId,
        equipment_id: selectedM.id,
        operator_count: Number(f.operator_count),
        city: selectedM.city || 'Delhi NCR',
        skill: selectedM.type,
        shift: f.shift,
        start_date: f.start_date || null,
        duration: f.duration,
        language: f.language,
        notes: f.notes,
        show_success: false,
      });
      if (!request?.id) throw new Error('Could not save the operator request.');
      sendRequestReceipt('operator', 'received', request.id);
      setDone(true);
      onSaved();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <Sheet title="Request an Operator" onClose={onClose}>
      {done ? (
        <div className="stack">
          <div className="alert-ok">Request received! RIGR will find matching verified operators and connect you directly.</div>
          <button type="button" className="btn primary block" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={send} className="stack">
          <div><label htmlFor="op-machine">Machine</label>
            <select id="op-machine" required value={f.equipment_id} onChange={set('equipment_id')}>
              <option value="">{machines.length ? 'Choose your machine' : 'No live machines available'}</option>
              {machines.map((machine) => <option key={machine.id} value={machine.id}>{machine.make_model}</option>)}
            </select>
          </div>
          <div><label htmlFor="op-count">Operator count</label>
            <select id="op-count" value={f.operator_count} onChange={set('operator_count')}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="op-sd">Start Date</label>
              <input id="op-sd" type="date" value={f.start_date} onChange={set('start_date')} />
            </div>
            <div>
              <label htmlFor="op-du">Duration</label>
              <select id="op-du" value={f.duration} onChange={set('duration')}>
                <option>Long term</option><option>1 to 3 months</option><option>Less than 1 month</option>
              </select>
            </div>
          </div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy || !f.equipment_id}>Submit Operator Request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ 3. Expert Service Sheet
function BenefitTechSheet({ initialMachine, machines, profileId, profileStatus, onClose }) {
  const [f, setF] = useState({
    equipment_id: initialMachine?.id || machines[0]?.id || '',
    problem_type: PROBLEMS[0],
    urgency: 'breakdown',
    details: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    if (profileStatus !== 'approved') {
      setErr('Your account must be approved before requesting an expert technician.');
      setBusy(false); return;
    }
    try {
      const selectedM = machines.find((x) => x.id === f.equipment_id);
      if (f.equipment_id && selectedM?.status !== 'live') {
        setErr('This machine is not live yet, so an expert request cannot be submitted.');
        setBusy(false); return;
      }
      const [request] = await db.from('technician_requests').insert({
        owner_id: profileId,
        equipment_id: f.equipment_id || null,
        city: selectedM?.city || 'Delhi NCR',
        problem_type: f.problem_type,
        urgency: f.urgency,
        details: f.details,
      });
      if (!request?.id) throw new Error('Could not save the technician request.');
      sendRequestReceipt('technician', 'received', request.id);
      setDone(true);
    } catch (x) {
      const message = String(x?.message || 'Could not save the technician request.');
      setErr(/open request|duplicate key|already exists/i.test(message)
        ? 'There is already an open request for this machine.'
        : /row-level security|policy/i.test(message)
          ? 'This request is not available yet. Your account must be approved and the machine must be live.'
          : message);
    }
    setBusy(false);
  };

  return (
    <Sheet title="Request Expert Service" onClose={onClose}>
      {done ? (
        <div className="stack">
          <div className="alert-ok">Expert service request logged! A certified RIGR technician will respond within 2 business hours.</div>
          <button type="button" className="btn primary block" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={send} className="stack">
          {machines.length > 0 && (
            <div>
              <label htmlFor="ts-mach">Equipment</label>
              <select id="ts-mach" value={f.equipment_id} onChange={set('equipment_id')}>
                {machines.map((m) => <option key={m.id} value={m.id}>{m.make_model} ({m.type})</option>)}
                <option value="">Other Machine</option>
              </select>
            </div>
          )}
          <div>
            <label htmlFor="ts-prob">Problem Area</label>
            <select id="ts-prob" value={f.problem_type} onChange={set('problem_type')}>
              {PROBLEMS.map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ts-urg">Urgency</label>
            <select id="ts-urg" value={f.urgency} onChange={set('urgency')}>
              <option value="breakdown">Machine Down / Breakdown (Urgent)</option>
              <option value="soon">Within a few days</option>
              <option value="planned">Planned service / inspection</option>
            </select>
          </div>
          <div>
            <label htmlFor="ts-det">Problem Details</label>
            <textarea id="ts-det" rows={3} maxLength={500} value={f.details} onChange={set('details')} placeholder="Describe the symptom (e.g. hydraulic boom drops slowly, engine overheating, oil leak)" />
          </div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Request RIGR Expert Technician</button>
        </form>
      )}
    </Sheet>
  );
}
