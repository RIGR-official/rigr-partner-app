import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { sendRequestReceipt } from '../lib/requestNotifications.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { Chip, RequestTimestamp, Sheet, Spinner, fmtDate, statusKind, useToast } from '../components/ui.jsx';

const PARK_LABEL = { requested: 'Requested', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
const OP_LABEL = { requested: 'Requested', matching: 'Being matched', provided: 'Operator provided', closed: 'Closed', declined: 'Declined' };
const TECH_LABEL = { requested: 'Requested (Acknowledged in 2 hrs)', assigned: 'Technician assigned', visited: 'Visited', closed: 'Closed', declined: 'Declined' };
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];
function StatusCorner({ status, label }) {
  const positive = ['approved', 'closed', 'provided', 'visited', 'assigned'].includes(status);
  return <span className={`mp-status-corner ${positive ? 'positive' : ''}`}>{label}</span>;
}

export default function Parking() {
  useLang();
  const { profile } = useAuth();
  const location = useLocation();
  const nav = useNavigate();
  const [sheet, setSheet] = useState(null); // { type: 'parking'|'operator'|'expert', data: any }
  const [highlightedRequest, setHighlightedRequest] = useState(null);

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
    if (cancelling) return;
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

  const activeOperatorRequests = (opReqs || []).filter((r) => ['matching', 'provided', 'assigned'].includes(r.status));
  const activeTechnicianRequests = (techReqs || []).filter((r) => ['assigned', 'visited'].includes(r.status));
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const notificationId = params.get('notification');
    if (!notificationId) return undefined;
    setHighlightedRequest(params.get('notification_ref') || 'section');
    const timer = window.setTimeout(() => {
      setHighlightedRequest(null);
      nav(location.pathname, { replace: true });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [location.search, location.pathname, nav]);

  return (
    <div className="mp-page mp-reference-page stack">
      {toast}
      <section className="mp-reference-intro">
        <h1>{t('Membership Benefits')}</h1>
        <p>Exclusive Benefits for RIGR Partners</p>
      </section>

      <section className="mp-reference-section" aria-labelledby="active-benefits-heading">
        <h2 id="active-benefits-heading">ACTIVE &amp; AVAILABLE</h2>
        <div className="mp-reference-cards">
          {activeOperatorRequests.map((r) => (
            <article className="mp-reference-card" key={`operator-${r.id}`}>
              <div className="mp-reference-card-title">
                <strong>{r.skill || mach(r.equipment_id) || 'Operator Request'}</strong>
                <span className="mp-reference-status">{OP_LABEL[r.status] || r.status}</span>
              </div>
              <p>Shift · {r.shift || 'Day'} · {mach(r.equipment_id) || 'Machine'} · {r.operator_count ?? 1} Operator{(r.operator_count ?? 1) === 1 ? '' : 's'} ({r.language || 'Hindi'}) · Starts {r.start_date ? fmtDate(r.start_date) : 'Soon'}</p>
              <small>Submitted {fmtDate(r.created_at)}</small>
            </article>
          ))}
          {(locs || []).map((l) => (
            <article className="mp-reference-card mp-reference-parking" key={`location-${l.id}`}>
              <div>
                <strong>{l.name}</strong>
                <p>{l.address || 'RIGR listed location'} · Up to {l.max_days} days · {l.slots} parking slot{l.slots === 1 ? '' : 's'}</p>
              </div>
              <button type="button" className="mp-reference-orange-btn" onClick={() => setSheet({ type: 'parking', data: l })}>Book</button>
            </article>
          ))}
          {activeOperatorRequests.length === 0 && (locs || []).length === 0 && !opReqs && <Spinner />}
          {activeOperatorRequests.length === 0 && (locs || []).length === 0 && opReqs && <p className="mp-reference-empty">No active benefits right now.</p>}
        </div>
      </section>

      <section className="mp-reference-section mp-reference-request-section" aria-labelledby="request-benefit-heading">
        <h2 id="request-benefit-heading">REQUEST A BENEFIT</h2>
        <div className="mp-reference-request-list">
          <button type="button" className="mp-reference-request" onClick={() => setSheet({ type: 'parking', data: null })}><span>Book Free Parking</span><b>+ Request</b></button>
          <button type="button" className="mp-reference-request" onClick={() => setSheet({ type: 'operator' })}><span>Request Operator</span><b>+ Request</b></button>
          <button type="button" className="mp-reference-request" onClick={() => setSheet({ type: 'expert', data: machines?.[0] || null })}><span>Expert Service</span><b>+ Request</b></button>
        </div>
      </section>

      {(parkReqs || []).length > 0 && (
        <section className="mp-reference-history" aria-labelledby="parking-history-heading">
          <h2 id="parking-history-heading">Your Parking Requests</h2>
          {parkReqs.map((r) => <div key={r.id} className={`mp-req-card ${highlightedRequest === r.id || highlightedRequest === 'section' ? 'notification-highlight' : ''}`}><strong>{loc(r.location_id)?.name || 'Yard'}</strong><div className="small muted">{fmtDate(r.from_date)} to {fmtDate(r.to_date)}{mach(r.equipment_id) ? ` · ${mach(r.equipment_id)}` : ''}</div>{r.status === 'requested' && <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'parking', reloadParking)}>{cancelling === r.id ? 'Cancelling…' : t('Cancel')}</button>}<RequestTimestamp value={r.created_at} /><StatusCorner status={r.status} label={PARK_LABEL[r.status] || r.status} /></div>)}
        </section>
      )}
      {(opReqs || []).some((r) => !activeOperatorRequests.includes(r)) && (
        <section className="mp-reference-history" aria-labelledby="operator-history-heading">
          <h2 id="operator-history-heading">Your Operator Requests</h2>
          {opReqs.filter((r) => !activeOperatorRequests.includes(r)).map((r) => (
            <div key={r.id} className={`mp-req-card ${highlightedRequest === r.id || highlightedRequest === 'section' ? 'notification-highlight' : ''}`}>
              <strong>{r.skill || mach(r.equipment_id) || 'Operator Request'}</strong>
              <div className="small muted">{r.shift || 'Day'} · {r.duration || 'Long term'} · Operators: {r.operator_count ?? 1}{r.start_date ? ` · Starts ${fmtDate(r.start_date)}` : ''}</div>
              {['requested', 'matching'].includes(r.status) && <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'operator', reloadOperators)}>{cancelling === r.id ? 'Cancelling…' : t('Cancel')}</button>}
              <RequestTimestamp value={r.created_at} /><StatusCorner status={r.status} label={OP_LABEL[r.status] || r.status} />
            </div>
          ))}
        </section>
      )}
      {(techReqs || []).length > 0 && (
        <section className="mp-reference-history" aria-labelledby="expert-history-heading">
          <h2 id="expert-history-heading">Your Expert Service Requests</h2>
          {techReqs.map((r) => (
            <div key={r.id} className={`mp-req-card ${highlightedRequest === r.id || highlightedRequest === 'section' ? 'notification-highlight' : ''}`}>
              <strong>{r.problem_type || 'General Service'}{mach(r.equipment_id) ? ` · ${mach(r.equipment_id)}` : ''}</strong>
              <div className="small muted">Urgency: {r.urgency || 'Planned'}{r.preferred_time ? ` · Preferred: ${r.preferred_time}` : ''}</div>
              {r.status === 'requested' && <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'technician', reloadTechnicians)}>{cancelling === r.id ? 'Cancelling…' : t('Cancel')}</button>}
              <RequestTimestamp value={r.created_at} /><StatusCorner status={r.status} label={TECH_LABEL[r.status] || r.status} />
            </div>
          ))}
        </section>
      )}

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
