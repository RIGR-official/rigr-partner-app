import { useState } from 'react';
import { db } from '../lib/db.js';
import { useAuth, useRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { Chip, Sheet, Spinner, fmtDate, statusKind } from '../components/ui.jsx';

const PARK_LABEL = { requested: 'Requested', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
const OP_LABEL = { requested: 'Requested', matching: 'Being matched', provided: 'Operator provided', closed: 'Closed', declined: 'Declined' };
const TECH_LABEL = { requested: 'Requested (Acknowledged in 2 hrs)', assigned: 'Technician assigned', visited: 'Visited', closed: 'Closed', declined: 'Declined' };
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];

export default function Parking() {
  useLang();
  const { profile } = useAuth();
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'parking' | 'operator' | 'expert'
  const [sheet, setSheet] = useState(null); // { type: 'parking'|'operator'|'expert', data: any }

  // Rows for all 3 benefits
  const { rows: locs } = useRows('parking_locations', { eq: { active: true } });
  const { rows: parkReqs } = useRows('parking_requests', { eq: { owner_id: profile?.id }, order: ['created_at', false], limit: 20 });
  const { rows: opReqs } = useRows('operator_requests', { eq: { owner_id: profile?.id }, order: ['created_at', false], limit: 20 });
  const { rows: techReqs } = useRows('technician_requests', { eq: { owner_id: profile?.id }, order: ['created_at', false], limit: 20 });
  const { rows: machines } = useRows('equipment', { eq: { owner_id: profile?.id } });

  const loc = (id) => locs?.find((l) => l.id === id);
  const mach = (id) => machines?.find((m) => m.id === id)?.make_model;

  const cancelParking = async (r) => {
    await db.from('parking_requests').update({ status: 'cancelled' }, { eq: { id: r.id } });
  };
  const cancelOp = async (r) => {
    await db.from('operator_requests').update({ status: 'closed' }, { eq: { id: r.id } });
  };
  const cancelTech = async (r) => {
    await db.from('technician_requests').update({ status: 'closed' }, { eq: { id: r.id } });
  };

  const activeCount = (list, statuses) => (list || []).filter((x) => statuses.includes(x.status)).length;

  return (
    <div className="mp-page stack">
      {/* VIP Membership Hero */}
      <section className="mp-hero">
        <div className="mp-hero-top">
          <div>
            <div className="mp-brand-row">
              <span className="mp-gem" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                  <polygon points="6.5,4.5 17.5,4.5 21.5,9.5 12,20.5 2.5,9.5" fill="url(#mpGem)" stroke="#fef08a" strokeWidth="1.2" strokeLinejoin="round" />
                  <defs>
                    <linearGradient id="mpGem" x1="3" y1="4" x2="21" y2="20" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#fef08a" />
                      <stop offset="55%" stopColor="#f59e0b" />
                      <stop offset="100%" stopColor="#ea580c" />
                    </linearGradient>
                  </defs>
                </svg>
              </span>
              <h1>{t('Membership benefit')}</h1>
            </div>
            <p className="mp-sub">Exclusive privileges included with your RIGR Owner account.</p>
          </div>
          <span className="mp-member-badge">Active Member</span>
        </div>

        {/* Live Privilege Summary */}
        <div className="mp-kpi-row">
          <button type="button" className="mp-kpi" onClick={() => setActiveTab('parking')}>
            <span className="mp-kpi-val">{locs ? locs.length : '—'}</span>
            <span className="mp-kpi-label">Open Yards</span>
          </button>
          <button type="button" className="mp-kpi" onClick={() => setActiveTab('operator')}>
            <span className="mp-kpi-val">{activeCount(opReqs, ['requested', 'matching', 'provided'])}</span>
            <span className="mp-kpi-label">Operator Req.</span>
          </button>
          <button type="button" className="mp-kpi" onClick={() => setActiveTab('expert')}>
            <span className="mp-kpi-val">{activeCount(techReqs, ['requested', 'assigned'])}</span>
            <span className="mp-kpi-label">Service Req.</span>
          </button>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="mp-tabs" role="tablist" aria-label="Benefit categories">
          {[
            ['all', 'All Benefits'],
            ['parking', 'Book Free Parking'],
            ['operator', 'Request Operator'],
            ['expert', 'Expert Service'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={`mp-tab ${activeTab === key ? 'active' : ''}`}
              onClick={() => setActiveTab(key)}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </section>

      {/* ---------------- SECTION: BOOK FREE PARKING ---------------- */}
      {(activeTab === 'all' || activeTab === 'parking') && (
        <section className="mp-section" aria-labelledby="sec-parking">
          <div className="mp-sec-head">
            <div className="mp-sec-info">
              <div className="mp-sec-icon parking" aria-hidden="true">P</div>
              <div className="grow">
                <h2 id="sec-parking">{t('Book free parking')}</h2>
                <p className="small muted" style={{ margin: 0 }}>
                  Free parking at secure RIGR yards for verified equipment. RIGR approves each request.
                </p>
              </div>
            </div>
          </div>

          <div className="mp-yard-grid">
            {!locs ? (
              <Spinner />
            ) : locs.length === 0 ? (
              <div className="mp-empty">No yards are open right now.</div>
            ) : (
              locs.map((l) => (
                <div key={l.id} className="mp-yard-card">
                  <div className="mp-yard-meta">
                    <span className="mp-pill-tag">Up to {l.max_days} days</span>
                    <span className="mp-pill-tag ok">{l.slots || 10} bays available</span>
                  </div>
                  <h3>{l.name}</h3>
                  <p className="small muted" style={{ margin: 0 }}>{l.address}</p>
                  <div className="mp-yard-actions">
                    <button type="button" className="btn small primary grow" onClick={() => setSheet({ type: 'parking', data: l })}>
                      {t('Book free parking')}
                    </button>
                    {l.map_url && <a className="btn small" href={l.map_url} target="_blank" rel="noopener noreferrer">Map</a>}
                  </div>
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
                    <Chip kind={statusKind(r.status)}>{PARK_LABEL[r.status] || r.status}</Chip>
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
                    <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} onClick={() => cancelParking(r)}>
                      {t('Cancel')}
                    </button>
                  )}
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
            <div className="mp-sec-info">
              <div className="mp-sec-icon operator" aria-hidden="true">OP</div>
              <div className="grow">
                <h2 id="sec-operator">{t('Request operator')}</h2>
                <p className="small muted" style={{ margin: 0 }}>
                  RIGR matches you with vetted equipment operators. Zero placement fee — pay operator salary directly.
                </p>
              </div>
            </div>
            <button type="button" className="btn small primary mp-sec-btn" onClick={() => setSheet({ type: 'operator', data: machines?.[0] || null })}>
              + {t('Request operator')}
            </button>
          </div>

          {(opReqs || []).length > 0 && (
            <div className="mp-req-list">
              <h3 className="mp-req-heading">Your Operator Requests</h3>
              {opReqs.map((r) => (
                <div key={r.id} className="mp-req-card">
                  <div className="row between wrap-r">
                    <strong>{r.skill || mach(r.equipment_id) || 'Operator Request'}</strong>
                    <Chip kind={statusKind(r.status)}>{OP_LABEL[r.status] || r.status}</Chip>
                  </div>
                  <div className="small muted">
                    Shift: <strong>{r.shift || 'Day'}</strong> · Duration: <strong>{r.duration || 'Long term'}</strong>
                    {r.language ? ` · Language: ${r.language}` : ''}
                    {r.start_date ? ` · Starts: ${fmtDate(r.start_date)}` : ''}
                  </div>
                  {r.notes && <p className="small muted" style={{ margin: 0 }}>Note: {r.notes}</p>}
                  {['requested', 'matching'].includes(r.status) && (
                    <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} onClick={() => cancelOp(r)}>
                      {t('Cancel')}
                    </button>
                  )}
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
            <div className="mp-sec-info">
              <div className="mp-sec-icon expert" aria-hidden="true">★</div>
              <div className="grow">
                <h2 id="sec-expert">{t('Expert service')}</h2>
                <p className="small muted" style={{ margin: 0 }}>
                  Complimentary technician visit and labour by certified RIGR technicians for breakdown support and servicing.
                </p>
              </div>
            </div>
            <button type="button" className="btn small primary mp-sec-btn" onClick={() => setSheet({ type: 'expert', data: machines?.[0] || null })}>
              + {t('Expert service')}
            </button>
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
                    <Chip kind={statusKind(r.status)}>{TECH_LABEL[r.status] || r.status}</Chip>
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
                    <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} onClick={() => cancelTech(r)}>
                      {t('Cancel')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sheets / Modals */}
      {sheet?.type === 'parking' && (
        <ParkSheet loc={sheet.data} machines={machines || []} profileId={profile?.id} onClose={() => setSheet(null)} />
      )}
      {sheet?.type === 'operator' && (
        <BenefitOpSheet initialMachine={sheet.data} machines={machines || []} profileId={profile?.id} onClose={() => setSheet(null)} />
      )}
      {sheet?.type === 'expert' && (
        <BenefitTechSheet initialMachine={sheet.data} machines={machines || []} profileId={profile?.id} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 1. Parking Sheet
function ParkSheet({ loc, machines, profileId, onClose }) {
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ equipment_id: machines[0]?.id || '', from_date: today, to_date: today, nearby_location: '', state: '', pincode: '' });
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const send = async (e) => {
    e.preventDefault(); setErr('');
    const days = (new Date(f.to_date) - new Date(f.from_date)) / 86400000 + 1;
    if (!(days >= 1)) { setErr('The end date must be after the start date.'); return; }
    if (days > loc.max_days) { setErr(`This yard allows up to ${loc.max_days} days per request.`); return; }
    if (f.pincode && !/^\d{6}$/.test(f.pincode.trim())) { setErr('Enter a valid 6-digit pincode.'); return; }
    setBusy(true);
    try {
      await db.from('parking_requests').insert({
        owner_id: profileId,
        location_id: loc.id,
        equipment_id: f.equipment_id || null,
        from_date: f.from_date,
        to_date: f.to_date,
        nearby_location: f.nearby_location.trim() || null,
        state: f.state.trim() || null,
        pincode: f.pincode.trim() || null,
      });
      setDone(true);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <Sheet title={`Book Parking: ${loc.name}`} onClose={onClose}>
      {done ? (
        <div className="stack">
          <div className="alert-ok">Free parking request sent! RIGR team will confirm your bay allocation.</div>
          <button type="button" className="btn primary block" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={send} className="stack">
          <div>
            <label htmlFor="pm">Equipment</label>
            <select id="pm" value={f.equipment_id} onChange={set('equipment_id')}>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.make_model} ({m.type})</option>)}
              <option value="">Other / Walk-in equipment</option>
            </select>
          </div>
          <div className="grid2">
            <div><label htmlFor="pf">From Date</label><input id="pf" type="date" min={today} value={f.from_date} onChange={set('from_date')} /></div>
            <div><label htmlFor="pt">To Date</label><input id="pt" type="date" min={f.from_date} value={f.to_date} onChange={set('to_date')} /></div>
          </div>
          <div>
            <label htmlFor="pnl">Nearby Location</label>
            <input id="pnl" type="text" maxLength={100} value={f.nearby_location} onChange={set('nearby_location')} placeholder="e.g. Near IFFCO Chowk, Sector 18" />
          </div>
          <div className="grid2">
            <div><label htmlFor="pst">State</label><input id="pst" type="text" maxLength={60} value={f.state} onChange={set('state')} placeholder="e.g. Haryana" /></div>
            <div><label htmlFor="ppc">Pincode</label><input id="ppc" type="text" inputMode="numeric" maxLength={6} value={f.pincode} onChange={set('pincode')} placeholder="e.g. 122015" /></div>
          </div>
          <p className="small muted">Complimentary parking for RIGR Members. Max {loc.max_days} days per request. Free entry and 24x7 security.</p>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Confirm Free Parking Request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ 2. Operator Sheet
function BenefitOpSheet({ initialMachine, machines, profileId, onClose }) {
  const [f, setF] = useState({
    equipment_id: initialMachine?.id || machines[0]?.id || '',
    skill: initialMachine?.type || 'Excavator',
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

  const onSelectMachine = (e) => {
    const id = e.target.value;
    const m = machines.find((x) => x.id === id);
    setF({ ...f, equipment_id: id, skill: m ? m.type : f.skill });
  };

  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const selectedM = machines.find((x) => x.id === f.equipment_id);
      await db.from('operator_requests').insert({
        owner_id: profileId,
        equipment_id: f.equipment_id || null,
        city: selectedM?.city || 'Delhi NCR',
        skill: f.skill,
        shift: f.shift,
        start_date: f.start_date || null,
        duration: f.duration,
        language: f.language,
        notes: f.notes,
        show_success: false,
      });
      setDone(true);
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
          <p className="small muted">
            Zero placement fee for RIGR Members. You interview and pay the operator's monthly wage directly.
          </p>
          {machines.length > 0 && (
            <div>
              <label htmlFor="op-mach">Select Equipment</label>
              <select id="op-mach" value={f.equipment_id} onChange={onSelectMachine}>
                {machines.map((m) => <option key={m.id} value={m.id}>{m.make_model} ({m.type})</option>)}
                <option value="">Other / Not listed</option>
              </select>
            </div>
          )}
          <div>
            <label htmlFor="op-sk">Machine Skill Required</label>
            <input id="op-sk" value={f.skill} onChange={set('skill')} placeholder="e.g. Excavator, JCB 3DX, Crane" maxLength={80} required />
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="op-sh">Shift</label>
              <select id="op-sh" value={f.shift} onChange={set('shift')}>
                <option>Day</option><option>Night</option><option>Both</option>
              </select>
            </div>
            <div>
              <label htmlFor="op-sd">Start Date</label>
              <input id="op-sd" type="date" value={f.start_date} onChange={set('start_date')} />
            </div>
          </div>
          <div className="grid2">
            <div>
              <label htmlFor="op-du">Duration</label>
              <select id="op-du" value={f.duration} onChange={set('duration')}>
                <option>Long term</option><option>1 to 3 months</option><option>Less than 1 month</option>
              </select>
            </div>
            <div>
              <label htmlFor="op-lg">Preferred Language</label>
              <select id="op-lg" value={f.language} onChange={set('language')}>
                <option>Hindi</option><option>English</option><option>Punjabi</option><option>Other</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="op-nt">Specific Requirements / Location Notes</label>
            <textarea id="op-nt" rows={2} maxLength={300} value={f.notes} onChange={set('notes')} placeholder="e.g. Work site in Gurugram Sector 65, accommodation provided" />
          </div>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy}>Submit Operator Request</button>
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
    preferred_time: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const selectedM = machines.find((x) => x.id === f.equipment_id);
      await db.from('technician_requests').insert({
        owner_id: profileId,
        equipment_id: f.equipment_id || null,
        city: selectedM?.city || 'Delhi NCR',
        problem_type: f.problem_type,
        urgency: f.urgency,
        details: f.details,
        preferred_time: f.preferred_time,
      });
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
          <p className="small muted">
            Member Benefit: Free technician visit & diagnosis labour. Replacement parts quoted at transparent member rates.
          </p>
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
              <option value="breakdown">🚨 Machine Down / Breakdown (Urgent)</option>
              <option value="soon">⚠️ Within a few days</option>
              <option value="planned">📅 Planned service / inspection</option>
            </select>
          </div>
          <div>
            <label htmlFor="ts-time">Preferred Time / Contact</label>
            <input id="ts-time" type="text" maxLength={80} value={f.preferred_time} onChange={set('preferred_time')} placeholder="e.g. Tomorrow morning 10 AM, Site supervisor: 9811XXXXXX" />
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
