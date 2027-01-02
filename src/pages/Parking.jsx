import TechnicianRequestDetail from '../components/technician/TechnicianRequestDetail.jsx';
import { TECHNICIAN_LABELS } from '../../shared/technicianTracking.js';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/db.js';
import { sendRequestReceipt } from '../lib/requestNotifications.js';
import { useNotificationHighlight } from '../lib/useNotificationHighlight.js';
import { useAuth, useRows, usePagedRows } from '../lib/auth.jsx';
import { t, useLang } from '../lib/i18n.js';
import { BackBtn, Chip, RequestTimestamp, Sheet, Spinner, fmtDate, statusKind, useToast } from '../components/ui.jsx';
import EquipmentFilter from '../components/EquipmentFilter.jsx';
import FeatureIcon from '../components/FeatureIcon.jsx';
import ParkingDates from '../components/ParkingDates.jsx';
import { localDateValue } from '../../shared/insuranceExpiry.js';

const PARK_LABEL = { requested: 'Requested', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
const OP_LABEL = { requested: 'Requested', matching: 'Being matched', provided: 'Operator provided', cancelled: 'Cancelled', closed: 'Closed', declined: 'Declined' };
const TECH_LABEL = { requested: 'Requested (Acknowledged in 2 hrs)', assigned: 'Technician assigned', cancelled: 'Cancelled', visited: 'Visited', closed: 'Closed', declined: 'Declined' };
const PROBLEMS = ['Engine', 'Hydraulics', 'Electrical', 'Undercarriage / tyres', 'Boom / arm / attachment', 'Routine service', 'Other'];
const ADD_MACHINE_OPTION = '__add_equipment__';
function StatusCorner({ status, label }) {
  const tone = ['approved', 'provided', 'assigned'].includes(status) ? 'success'
    : ['closed', 'visited'].includes(status) ? 'complete'
      : ['declined', 'rejected', 'cancelled'].includes(status) ? 'declined'
        : ['requested', 'matching'].includes(status) ? 'waiting' : 'neutral';
  return <span className={`mp-status-corner request-status-${tone}`}>{label}</span>;
}

function RequestHistoryPager({ history }) {
  return <>
    {history.error && <div className="field-error" role="alert">Could not load requests. <button type="button" className="btn small" disabled={history.loading} onClick={history.reload}>Retry</button></div>}
    {history.hasMore && !history.error && <button type="button" className="btn block" disabled={history.loading} onClick={history.loadMore}>{history.loading ? 'Loading…' : 'Load more'}</button>}
  </>;
}

function RequestEquipment({ machine }) {
  return <div className="request-equipment"><span>Equipment</span><strong>{machine?.make_model || 'Equipment not available'}</strong>{machine?.reg_number && <span className="request-registration" data-no-translate>{machine.reg_number}</span>}</div>;
}

function ParkingMapLink({ location }) {
  const href = location?.map_url?.trim();
  if (!href || !/^https?:\/\//i.test(href)) return null;
  return <a className="parking-map-link" href={href} target="_blank" rel="noopener noreferrer">{t('Open in Maps')} <BenefitIcon type="arrow" /></a>;
}

function BenefitIcon({ type }) {
  const paths = {
    parking: <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M9 17V7h4a3 3 0 0 1 0 6H9" /></>,
    history: <><circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[type]}</svg>;
}

export default function Parking({ requestsOnly = false }) {
  useLang();
  const { profile } = useAuth();
  const location = useLocation();
  const nav = useNavigate();
  const [sheet, setSheet] = useState(null); // { type: 'parking'|'operator'|'expert', data: any }
  const highlightedRequest = useNotificationHighlight(requestsOnly ? undefined : null);
  const params = new URLSearchParams(location.search);
  const linkedId = params.get('notification_ref') || params.get('technician_id');
  const linkedType = params.has('technician_id') ? 'technician' : /^request_(parking|operator|technician)_/.exec(params.get('notification_kind') || '')?.[1];
  const [openedRequest, setOpenedRequest] = useState(() => ({ id: linkedId, type: linkedType }));
  useEffect(() => { if (linkedId) setOpenedRequest({ id: linkedId, type: linkedType }); }, [linkedId, linkedType]);
  const { id: targetId, type: requestType } = openedRequest;
  useEffect(() => {
    if (!requestsOnly && linkedId) nav('/app/parking/requests' + location.search + location.hash, { replace: true });
  }, [requestsOnly, linkedId, nav, location.search, location.hash]);

  // Rows for all 3 benefits
  const { rows: locs } = useRows('parking_locations', requestsOnly ? {} : { eq: { active: true } });
  const parkingHistory = usePagedRows('parking_requests', { columns: '*, equipment:equipment_id(id,make_model,reg_number), parking_location:location_id(name,map_url)', eq: { owner_id: profile?.id }, order: ['created_at', false] }, 25, [profile?.id], requestsOnly && !!profile?.id, 'owner_id');
  const { reload: reloadParking } = parkingHistory;
  const operatorHistory = usePagedRows('operator_requests', { columns: '*, equipment:equipment_id(id,make_model,reg_number)', eq: { owner_id: profile?.id }, order: ['created_at', false] }, 25, [profile?.id], requestsOnly && !!profile?.id, 'owner_id');
  const { reload: reloadOperators } = operatorHistory;
  const technicianHistory = usePagedRows('technician_requests', { columns: '*, equipment:equipment_id(id,make_model,reg_number)', eq: { owner_id: profile?.id }, order: ['created_at', false] }, 25, [profile?.id], requestsOnly && !!profile?.id, 'owner_id');
  const { reload: reloadTechnicians } = technicianHistory;
  const targetTable = requestType ? requestType + '_requests' : 'parking_requests';
  const { rows: targetRows, error: targetError, reload: reloadTarget } = useRows(targetTable, { eq: { id: targetId, owner_id: profile?.id } }, [], Boolean(requestsOnly && profile?.id && targetId && requestType));
  const target = targetRows?.find(request => request.id === targetId && request.owner_id === profile?.id);
  const withTarget = (history, type) => target && requestType === type && !history?.some(request => request.id === target.id) ? [target, ...(history || [])] : history;
  const parkReqs = withTarget(parkingHistory.rows, 'parking');
  const opReqs = withTarget(operatorHistory.rows, 'operator');
  const techReqs = withTarget(technicianHistory.rows, 'technician');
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
      await Promise.all([reload(), r.id === targetId && requestType ? reloadTarget() : undefined]);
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




  if (requestsOnly && targetId && requestType === 'technician') {
    const selected = techReqs?.find(request => request.id === targetId);
    const close = () => { setOpenedRequest({ id: null, type: null }); nav('/app/parking/requests', { replace: true }); };
    return <div className="mp-page mp-reference-page stack">{toast}{selected ? <TechnicianRequestDetail key={selected.id} request={selected} actor={profile} machine={selected.equipment || machines?.find(machine => machine.id === selected.equipment_id)} onClose={close} onUpdated={() => { void reloadTechnicians(); void reloadTarget(); }} /> : <><button className="btn small" onClick={close}>{t('Your requests')}</button>{targetRows === null && !targetError ? <Spinner /> : <p role="alert">{t(targetError ? 'Could not load this request.' : 'Request unavailable.')}{targetError && <button type="button" className="btn small" onClick={reloadTarget}>{t('Retry')}</button>}</p>}</>}</div>;
  }
  return (
    <div className="mp-page mp-reference-page stack">
      {toast}
      {!requestsOnly && <>
      <section className="mp-reference-intro">
        <h1>{t('Membership Benefits')}</h1>
        <p>Exclusive Benefits for RIGR Partners</p>
      </section>
      <div className="benefit-actions">
        {[
          ['parking', 'Book Free Parking', 'Find a place for your machine'],
          ['operator', 'Request Operator', 'Request an operator for your machine'],
          ['expert', 'Expert Service', 'Get help with a machine problem'],
        ].map(([type, title, description]) => <button key={type} type="button" className="benefit-action" onClick={() => setSheet({ type, data: type === 'expert' ? machines?.[0] || null : null })}>
          <FeatureIcon name={type === 'expert' ? 'service' : type} /><span className="benefit-action-copy"><strong>{title}</strong><span>{description}</span></span><span className="benefit-arrow"><BenefitIcon type="arrow" /></span>
        </button>)}
      </div>
      <section className="mp-reference-section" aria-labelledby="active-benefits-heading">
        <h2 id="active-benefits-heading">Available parking</h2>
        <div className="mp-reference-cards">
          {!locs && <Spinner />}
          {locs?.length === 0 && <p className="mp-reference-empty">No parking locations available right now.</p>}
          {(locs || []).map(l => <article className="mp-reference-card mp-reference-parking" key={l.id}>
            <div><strong>{l.name}</strong><p>{l.address || 'RIGR listed location'}</p><p>Up to {l.max_days} days · {l.slots} parking slots</p><ParkingMapLink location={l} /></div>
            <button type="button" className="mp-reference-orange-btn" onClick={() => setSheet({ type: 'parking', data: l })}>Book <BenefitIcon type="arrow" /></button>
          </article>)}
        </div>
      </section>
      <Link className="benefit-history-link" to="/app/parking/requests"><BenefitIcon type="history" /><strong>Your requests</strong><BenefitIcon type="arrow" /></Link>
      </>}
      {requestsOnly && <>
      <div className="benefit-requests-heading"><BackBtn to="/app/parking" /><h1>Your requests</h1></div>
      {((!parkReqs && !parkingHistory.error) || (!opReqs && !operatorHistory.error) || (!techReqs && !technicianHistory.error)) && <Spinner />}
      {parkReqs && opReqs && techReqs && !parkReqs.length && !opReqs.length && !techReqs.length && <p className="card">No requests yet.</p>}
      {((parkReqs || []).length > 0 || parkingHistory.error) && (
        <section className="mp-reference-history" aria-labelledby="parking-history-heading">
          <h2 id="parking-history-heading">Parking</h2>
          {(parkReqs || []).map((r) => {
            const yard = r.parking_location || loc(r.location_id);
            return <div key={r.id} data-notification-ref={r.id} className={`mp-req-card ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
              <div className="benefit-request-head"><RequestEquipment machine={r.equipment || machines?.find(machine => machine.id === r.equipment_id)} /><StatusCorner status={r.status} label={PARK_LABEL[r.status] || r.status} /></div>
              <div className="request-location"><BenefitIcon type="parking" /><div>
                <div>{yard?.name || [r.city, r.state, r.pincode].filter(Boolean).join(' · ') || 'Parking location unavailable'}</div>
                <ParkingMapLink location={yard} />
              </div></div>
              <div className="request-dates"><BenefitIcon type="history" /><span>{fmtDate(r.from_date)} to {fmtDate(r.to_date)}</span></div>
              {r.status === 'declined' && <div className="parking-decline-note">
                <strong>{t('Reason for decline')}</strong>
                {r.admin_note?.trim()
                  ? <p data-no-translate>{r.admin_note.trim()}</p>
                  : <p>{t('No reason was provided.')}</p>}
              </div>}
              {r.status === 'requested' && <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'parking', reloadParking)}>{cancelling === r.id ? 'Cancelling…' : t('Cancel')}</button>}
              <RequestTimestamp value={r.created_at} />
            </div>;
          })}
          <RequestHistoryPager history={parkingHistory} />
        </section>
      )}
      {((opReqs || []).length > 0 || operatorHistory.error) && (
        <section className="mp-reference-history" aria-labelledby="operator-history-heading">
          <h2 id="operator-history-heading">Operators</h2>
          {(opReqs || []).map((r) => (
            <div key={r.id} data-notification-ref={r.id} className={`mp-req-card ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
              <div className="benefit-request-head"><RequestEquipment machine={r.equipment || machines?.find(machine => machine.id === r.equipment_id)} /><StatusCorner status={r.status} label={OP_LABEL[r.status] || r.status} /></div>
              {r.skill && <div className="small muted">{r.skill}</div>}
              <div className="small muted">{r.shift || 'Day'} · {r.duration || 'Long term'} · Operators: {r.operator_count ?? 1}{r.start_date ? ` · Starts ${fmtDate(r.start_date)}` : ''}</div>
              {['requested', 'matching'].includes(r.status) && <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'operator', reloadOperators)}>{cancelling === r.id ? 'Cancelling…' : t('Cancel')}</button>}
              <RequestTimestamp value={r.created_at} />
            </div>
          ))}
          <RequestHistoryPager history={operatorHistory} />
        </section>
      )}
      {((techReqs || []).length > 0 || technicianHistory.error) && (
        <section className="mp-reference-history" aria-labelledby="expert-history-heading">
          <h2 id="expert-history-heading">Expert service</h2>
          {(techReqs || []).map((r) => (
            <div key={r.id} data-notification-ref={r.id} className={`mp-req-card ${highlightedRequest === r.id ? 'notification-highlight' : ''}`}>
              <div className="benefit-request-head"><RequestEquipment machine={r.equipment || machines?.find(machine => machine.id === r.equipment_id)} /><span className={'tech-stage is-'+r.status}>{t(TECHNICIAN_LABELS[r.status] || r.status)}</span></div>
              <div className="request-problem">{r.problem_type || 'General Service'}</div>
              <button type="button" className="btn primary small" onClick={() => nav('/app/parking/requests?technician_id=' + encodeURIComponent(r.id))}>{t('Track request')}</button>
              <div className="small muted">Urgency: {r.urgency || 'Planned'}{r.preferred_time ? ` · Preferred: ${r.preferred_time}` : ''}</div>
              {['requested','assigned','scheduled'].includes(r.status) && <button type="button" className="btn small danger" style={{ alignSelf: 'flex-start' }} disabled={!!cancelling} onClick={() => cancelRequest(r, 'technician', reloadTechnicians)}>{cancelling === r.id ? 'Cancelling…' : t('Cancel')}</button>}
              <RequestTimestamp value={r.created_at} />
            </div>
          ))}
          <RequestHistoryPager history={technicianHistory} />
        </section>
      )}

      </>}
      {/* Sheets / Modals */}
      {sheet?.type === 'parking' && (
        <ParkSheet
          loc={sheet.data}
          locations={locs}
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
        <BenefitTechSheet initialMachine={sheet.data} machines={machines || []} profileId={profile?.id} profileStatus={profile?.status}
          onClose={() => setSheet(null)} onAddMachine={() => { setSheet(null); nav('/app/equipment/new'); }} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 1. Parking Sheet
function ParkSheet({ loc, locations, machines, profileId, onClose, onAddMachine }) {
  const today = localDateValue();
  const [f, setF] = useState({ equipment_id: machines[0]?.id || '', location_id: loc?.id || '', from_date: today, to_date: today });
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const locationsById = new Map((locations || []).map(location => [location.id, location]));
  const selectedLoc = locationsById.get(f.location_id);
  const locationLabel = id => {
    const location = locationsById.get(id);
    return [location.name, location.address].filter(Boolean).join(' · ');
  };
  const selectEquipment = (e) => {
    if (e.target.value === ADD_MACHINE_OPTION) {
      onAddMachine();
      return;
    }
    set('equipment_id')(e);
  };

  const send = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    if (!selectedLoc) { setErr(t('Select a listed parking location.')); return; }
    if (f.from_date < today) { setErr(t('Select today or a future date.')); return; }
    const days = (new Date(f.to_date) - new Date(f.from_date)) / 86400000 + 1;
    if (!(days >= 1)) { setErr('The end date must be after the start date.'); return; }
    if (days > selectedLoc.max_days) { setErr(`This yard allows up to ${selectedLoc.max_days} days per request.`); return; }
    setBusy(true);
    try {
      const [request] = await db.from('parking_requests').insert({
        owner_id: profileId,
        location_id: selectedLoc.id,
        equipment_id: f.equipment_id || null,
        from_date: f.from_date,
        to_date: f.to_date,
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
          <ParkingMapLink location={selectedLoc} />
          <button type="button" className="btn primary block" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={send} className="stack">
          <EquipmentFilter id="plocation" label="Parking location" title="Select location" searchLabel="Search locations"
            emptyLabel="No matching locations." options={[...locationsById.keys()]} value={selectedLoc?.id || ''}
            getOptionLabel={locationLabel} disabled={busy || !locationsById.size} onChange={locationId => {
              setF(current => ({ ...current, location_id: locationId }));
              setErr('');
            }}>
            <ParkingMapLink location={selectedLoc} />
          </EquipmentFilter>
          {locations?.length === 0 && <p className="hint">{t('No parking locations available right now.')}</p>}
          <div>
            <label htmlFor="pm">Equipment</label>
            <select id="pm" value={f.equipment_id} onChange={selectEquipment}>
              {!machines.length && <option value="" disabled>Select a machine</option>}
              {machines.map((m) => <option key={m.id} value={m.id}>{m.make_model} ({m.type})</option>)}
              <option value={ADD_MACHINE_OPTION}>+ {t('Add machine')}</option>
            </select>
          </div>
          <ParkingDates today={today} from={f.from_date} to={f.to_date} maxDays={selectedLoc?.max_days} disabled={busy}
            onChange={(fromDate, toDate) => {
              setF(current => ({ ...current, from_date: fromDate, to_date: toDate }));
              setErr('');
            }} />
          <p className="small muted">Complimentary Parking for RIGR Members.</p>
          <p className="small muted">{t('A slot is reserved only after RIGR approves your request.')}</p>
          {err && <div className="field-error" role="alert">{err}</div>}
          <button className="btn primary block" disabled={busy || !selectedLoc}>Confirm Free Parking Request</button>
        </form>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------------ 2. Operator Sheet
function BenefitOpSheet({ machines, profileId, onSaved, onClose }) {
  const [f, setF] = useState({
    equipment_id: '',
    shift: 'Day',
    start_date: '',
    duration: '1 to 3 months',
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
        operator_count: 1,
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
          <div className="grid2">
            <div>
              <label htmlFor="op-sd">Start Date</label>
              <input id="op-sd" type="date" value={f.start_date} onChange={set('start_date')} />
            </div>
            <div>
              <label htmlFor="op-du">Duration</label>
              <select id="op-du" value={f.duration} onChange={set('duration')}>
                <option value="1 to 3 months">{t('1 to 3 months')}</option>
                <option value="More than 3 months">{t('More than 3 months')}</option>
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
function BenefitTechSheet({ initialMachine, machines, profileId, profileStatus, onClose, onAddMachine }) {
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
  const machinesById = new Map(machines.map(machine => [machine.id, machine]));
  const selectedMachine = machinesById.get(f.equipment_id);
  const machineLabel = id => {
    const machine = machinesById.get(id);
    return machine.type ? `${machine.make_model} (${machine.type})` : machine.make_model;
  };

  const send = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    if (profileStatus !== 'approved') {
      setErr('Your account must be approved before requesting an expert technician.');
      setBusy(false); return;
    }
    try {
      if (!selectedMachine || selectedMachine.status !== 'live') {
        setErr('This machine is not live yet, so an expert request cannot be submitted.');
        setBusy(false); return;
      }
      const [request] = await db.from('technician_requests').insert({
        owner_id: profileId,
        equipment_id: selectedMachine.id,
        city: selectedMachine.city || 'Delhi NCR',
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
          <EquipmentFilter id="ts-mach" label="Equipment" title="Select machine" searchLabel="Search machines"
            emptyLabel="No matching machines." options={[...machinesById.keys()]} value={selectedMachine?.id || ''}
            getOptionLabel={machineLabel} disabled={busy} action={{ label: `+ ${t('Add machine')}`, onClick: onAddMachine }}
            onChange={equipmentId => {
              setF(current => ({ ...current, equipment_id: equipmentId }));
              setErr('');
            }} />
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
          <button className="btn primary block" disabled={busy || !selectedMachine}>Request RIGR Expert Technician</button>
        </form>
      )}
    </Sheet>
  );
}
