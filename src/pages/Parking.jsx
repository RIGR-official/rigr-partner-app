import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  const nav = useNavigate();
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'parking' | 'operator' | 'expert'
  const [sheet, setSheet] = useState(null); // { type: 'parking'|'operator'|'expert', data: any }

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

  const activeCount = (list, statuses) => (list || []).filter((x) => statuses.includes(x.status)).length;

  return (
    <div className="mp-page stack">
      {toast}
      {/* VIP Membership Hero */}
      <section className="mp-hero">
        <div className="mp-hero-top">
          <div>
            <div className="mp-brand-row">
              <span className="mp-gem" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                  <defs>
                    <linearGradient id="mpGem" x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#fef08a" />
                      <stop offset="50%" stopColor="#f59e0b" />
                      <stop offset="100%" stopColor="#ea580c" />
                    </linearGradient>
                  </defs>
                  <polygon points="6.5,4.5 17.5,4.5 21.5,9.5 12,20.5 2.5,9.5" fill="url(#mpGem)" stroke="#92400e" strokeWidth="1.4" strokeLinejoin="round" />
                  <path d="M2.5 9.5h19M8.5 4.5L7 9.5l5 11 5-11-1.5-5" stroke="#fef9c3" strokeWidth="1.1" strokeLinejoin="round" opacity="0.85" />
                </svg>
              </span>
              <h1>{t('Membership Benefits')}</h1>
            </div>
            <p className="mp-sub">Exclusive Benefits for RIGR Partners</p>
          </div>
        </div>
      </section>

      {/* ---------------- SECTION: BOOK FREE PARKING ---------------- */}
      {(activeTab === 'all' || activeTab === 'parking') && (
        <section className="mp-section" aria-labelledby="sec-parking">
          <div className="mp-sec-head">
            <div className="mp-action-card">
              <span className="mp-action-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="19" width="32" height="19" rx="4" /><path d="m13 19 3-8h16l3 8M15 29h.01M33 29h.01" /><path d="M6 38h36" /></svg></span>
              <span className="mp-action-copy"><h2 id="sec-parking">Book Free Parking</h2><p>Choose a listed location or request parking in your city</p></span><span className="mp-action-divider" aria-hidden="true" />
              <button type="button" className="btn small primary mp-action-btn" onClick={() => setSheet({ type: 'parking', data: null })}>+ Request</button>
            </div>
          </div>

          <div className="mp-yard-grid">
            {!locs ? (
              <Spinner />
            ) : locs.length === 0 ? (
              <div className="mp-empty">No yards are open right now.</div>
            ) : (
              locs.map((l) => (
                <div key={l.id} className="mp-yard-card mp-yard-info">
                  <div className="mp-yard-meta">
                    <span className="mp-pill-tag">Up to {l.max_days} days</span>
                    <span className="mp-pill-tag ok">{l.slots} {l.slots === 1 ? 'parking slot' : 'parking slots'}</span>
                  </div>
                  <h3>{l.name}</h3>
                  <p className="small muted" style={{ margin: 0 }}>{l.address}</p>
                  <div className="mp-yard-actions">{l.map_url && <a className="btn small" href={l.map_url} target="_blank" rel="noopener noreferrer">Map</a>}</div>
                </div>
              ))
            )}
          </div>

          {(parkReqs || []).length > 0 && (
            <div className="mp-req-list">
              <h3 className="mp-req-heading">Your Parking Requests</h3>
              {parkReqs.map((r) => (
                <div key={r.id} className="mp-req-card">
                  <div className="row between wrap-r">
                    <strong>{loc(r.location_id)?.name || 'Yard'}</strong>
                  </div>
                  <div className="small muted">
                    {fmtDate(r.from_date)} to {fmtDate(r.to_date)}
                    {mach(r.equipment_id) ? ` · ${mach(r.equipment_id)}` : ''}
                  </div>
                  {(r.nearby_location || r.state || r.pincode) && (
                    <div className="small muted">
                      {[r.nearby_location, r.state, r.pincode].filter(Boolean).join(', ')}
                    </div>
                  )}
                  {r.admin_note && <p className="mp-note">RIGR: {r.admin_note}</p>}
                  {r.status === 'requested' && (
                    <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'parking', reloadParking)}>
                      {cancelling === r.id ? 'Cancelling…' : t('Cancel')}
                    </button>
                  )}
                  <RequestTimestamp value={r.created_at} />
                  <StatusCorner status={r.status} label={PARK_LABEL[r.status] || r.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ---------------- SECTION: REQUEST OPERATOR ---------------- */}
      {(activeTab === 'all' || activeTab === 'operator') && (
        <section className="mp-section" aria-labelledby="sec-operator">
          <div className="mp-sec-head">
            <div className="mp-action-card">
              <span className="mp-action-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 27v-5a13 13 0 0 1 26 0v5" /><path d="M11 27H8v7h7v-7M37 27h3v7h-7v-7" /><path d="M15 35c2 4 6 6 11 6h4" /><path d="M30 41h3" /></svg></span>
              <span className="mp-action-copy"><h2 id="sec-operator">{t('Request operator')}</h2><p>Let RIGR Help You.</p></span><span className="mp-action-divider" aria-hidden="true" />
              <button type="button" className="btn small primary mp-action-btn" onClick={() => setSheet({ type: 'operator' })}>+ {t('Request operator')}</button>
            </div>
          </div>

          {(opReqs || []).length > 0 && (
            <div className="mp-req-list">
              <h3 className="mp-req-heading">Your Operator Requests</h3>
              {opReqs.map((r) => (
                <div key={r.id} className="mp-req-card">
                  <div className="row between wrap-r">
                    <strong>{r.skill || mach(r.equipment_id) || 'Operator Request'}</strong>
                  </div>
                  <div className="small muted">
                    Shift: <strong>{r.shift || 'Day'}</strong> · Duration: <strong>{r.duration || 'Long term'}</strong>
                    {mach(r.equipment_id) ? ` · Machine: ${mach(r.equipment_id)}` : ''}
                    {` · Operators: ${r.operator_count ?? 1}`}
                    {r.language ? ` · Language: ${r.language}` : ''}
                    {r.start_date ? ` · Starts: ${fmtDate(r.start_date)}` : ''}
                  </div>
                  {r.notes && <p className="small muted" style={{ margin: 0 }}>Note: {r.notes}</p>}
                  {['requested', 'matching'].includes(r.status) && (
                    <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'operator', reloadOperators)}>
                      {cancelling === r.id ? 'Cancelling…' : t('Cancel')}
                    </button>
                  )}
                  <RequestTimestamp value={r.created_at} />
                  <StatusCorner status={r.status} label={OP_LABEL[r.status] || r.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ---------------- SECTION: EXPERT SERVICE ---------------- */}
      {(activeTab === 'all' || activeTab === 'expert') && (
        <section className="mp-section" aria-labelledby="sec-expert">
          <div className="mp-sec-head">
            <div className="mp-action-card">
              <span className="mp-action-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 12a9 9 0 0 1 16 6l-6 6-6-6a9 9 0 0 1-4-6Z" /><path d="m21 21-7 7 6 6 7-7M27 27l7-7 6 6-7 7M31 31l6 6" /></svg></span>
              <span className="mp-action-copy"><h2 id="sec-expert">{t('Expert service')}</h2><p>RIGR Technicians / Complimentary Service</p></span><span className="mp-action-divider" aria-hidden="true" />
              <button type="button" className="btn small primary mp-action-btn" onClick={() => setSheet({ type: 'expert', data: machines?.[0] || null })}>+ {t('Expert service')}</button>
            </div>
          </div>

          {(techReqs || []).length > 0 && (
            <div className="mp-req-list">
              <h3 className="mp-req-heading">Your Expert Service Requests</h3>
              {techReqs.map((r) => (
                <div key={r.id} className="mp-req-card">
                  <div className="row between wrap-r">
                    <div>
                      <strong>{r.problem_type || 'General Service'}</strong>
                      {mach(r.equipment_id) && <span className="small muted"> ({mach(r.equipment_id)})</span>}
                    </div>
                  </div>
                  <div className="small muted">
                    Urgency: <span style={{ fontWeight: 700, color: r.urgency === 'breakdown' ? '#dc2626' : '#0369a1' }}>{r.urgency || 'Planned'}</span>
                    {r.preferred_time ? ` · Preferred: ${r.preferred_time}` : ''}
                  </div>
                  {r.technician_name && (
                    <div className="mp-tech-assigned">
                      Assigned Technician: <strong>{r.technician_name}</strong>
                    </div>
                  )}
                  {r.details && <p className="small muted" style={{ margin: 0 }}>Details: {r.details}</p>}
                  {r.status === 'requested' && (
                    <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'technician', reloadTechnicians)}>
                      {cancelling === r.id ? 'Cancelling…' : t('Cancel')}
                    </button>
                  )}
                  <RequestTimestamp value={r.created_at} />
                  <StatusCorner status={r.status} label={TECH_LABEL[r.status] || r.status} />
                </div>
              ))}
            </div>
          )}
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
        <BenefitTechSheet initialMachine={sheet.data} machines={machines || []} profileId={profile?.id} onClose={() => setSheet(null)} />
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
function BenefitTechSheet({ initialMachine, machines, profileId, onClose }) {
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
    try {
      const selectedM = machines.find((x) => x.id === f.equipment_id);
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
    } catch (x) { setErr(x.message); }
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
