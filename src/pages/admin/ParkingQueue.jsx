import AdminQueueTools, { useAdminQueueTools } from '../../components/admin/AdminQueueTools.jsx';
import { useAdminQueueRows } from '../../lib/useAdminQueueRows.js';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Chip, RequestTimestamp, Sheet, Spinner, fmtDate, useToast } from '../../components/ui.jsx';
import { db } from '../../lib/db.js';
import { t, useLang } from '../../lib/i18n.js';

export default function ParkingQueue({
  me, highlightedRequest, onReviewed, useOwners, who, audit, notify,
  ParkingLocationForm, ParkingLocationList, RequestMachinePhotos,
}) {
  useLang();
  const pending = useAdminQueueRows('parking_requests', { eq: { status: 'requested' }, order: ['created_at', false] });
  const assigned = useAdminQueueRows('parking_requests', { eq: { status: 'approved' }, order: ['created_at', false] });
  const declined = useAdminQueueRows('parking_requests', { eq: { status: 'declined' }, order: ['created_at', false] });
  const locations = useAdminQueueRows('parking_locations');
  const { rows: machines } = useAdminQueueRows('equipment', {columns:'id,make_model,type'});
  const owners = useOwners();
  const [searchParams] = useSearchParams();
  const parkingNotification = searchParams.get('notification_ref');
  const [view, setView] = useState('pending');
  const allParking = [...(pending.rows||[]),...(assigned.rows||[]),...(declined.rows||[])];
  const tools = useAdminQueueTools({rows:allParking,fields:[{key:'city',label:'City',allLabel:'All cities',missingLabel:'City not provided'},{key:'yard',label:'Parking location',allLabel:'All parking locations',missingLabel:'Parking location not provided'}],getValue:(request,key)=>{const yard=locations.rows?.find(item=>item.id===request.location_id);return key==='city'?(yard?.city||request.city):key==='yard'?yard?.name:request[key];},getSearch:request=>{const yard=locations.rows?.find(item=>item.id===request.location_id);return [who(owners,request.owner_id),owners.get(request.owner_id)?.mobile,owners.get(request.owner_id)?.contact_mobile,machines?.find(item=>item.id===request.equipment_id)?.make_model,request.city,request.state,request.pincode,yard?.name,yard?.address,yard?.city,request.admin_note,request.id];}});
  const [notes, setNotes] = useState({});
  const [assignedYards, setAssignedYards] = useState({});
  const [decisionError, setDecisionError] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [showAddLocation, setShowAddLocation] = useState(false);
  const [, setToast, toast] = useToast();
  const decisionInProgress = useRef(false);

  const queues = { pending, assigned, declined };
  const targetView = Object.keys(queues).find(key => queues[key].rows?.some(request => request.id === parkingNotification));
  useEffect(() => { if (targetView) { setView(targetView); tools.reset(); } }, [parkingNotification, targetView]);

  const decide = async (request, status) => {
    if (decisionInProgress.current) return;
    decisionInProgress.current = true;
    setBusyId(request.id);
    setDecisionError(null);
    try {
      const approved = status === 'approved';
      const [saved] = await db.from('parking_requests').update({
        status,
        admin_note: notes[request.id] || null,
        ...(approved && !request.location_id ? { location_id: assignedYards[request.id] || null } : {}),
        ...(approved ? { assigned_at: new Date().toISOString() } : {}),
      }, { eq: { id: request.id, status: 'requested' } });
      if (!saved) throw new Error(t('This parking request is no longer pending. Refresh the queue.'));
      pending.reconcile(saved); (approved ? assigned : declined).reconcile(saved);

      await audit(me, 'parking_' + status, request.id);
      notify(request.owner_id, approved ? 'Your parking request is approved.' : 'Your parking request was declined.', 'request_parking_' + status, request.id);
      setToast(t(approved ? 'Parking request approved.' : 'Parking request declined.'));
      void Promise.all([pending.reload(), approved ? assigned.reload() : declined.reload()]);
      onReviewed?.();
    } catch (error) {
      setDecisionError({ id: request.id, message: t(error.message || 'Could not update the parking request.') });
    } finally {
      decisionInProgress.current = false;
      setBusyId('');
    }
  };

  const showingPending = view === 'pending';
  const queue = queues[view];
  const visibleRequests = tools.apply(queue.rows || []);
  const statusLabels = { pending: 'Pending', assigned: 'Assigned', declined: 'Declined' };
  const emptyMessages = { pending: 'No pending parking requests.', assigned: 'No assigned parking yet.', declined: 'No declined parking requests.' };
  return (
    <div className="admin-service-queue stack">
      {toast}
      <div className="row between wrap-r">
        <h1>{t('Parking requests')}</h1>
        <button type="button" className="btn primary small" onClick={() => setShowAddLocation(true)}>
          + {t('Add parking location')}
        </button>
      </div>
      <div className="admin-service-filters" role="group" aria-label={t('Parking request status')}>
        {Object.entries(statusLabels).map(([key, label]) => <button key={key} type="button" className="btn small"
          aria-pressed={view === key} onClick={() => setView(key)}>{t(label)}<span data-no-translate>{queues[key].error ? '—' : queues[key].rows?.length ?? '…'}</span></button>)}
      </div>

      <AdminQueueTools tools={tools} searchLabel="Search parking requests" shown={visibleRequests.length} total={queue.rows?.length||0} loading={!queue.rows&&!queue.error} unavailable={!!queue.error} />
      {showAddLocation && <Sheet title={t('Add free parking location')} onClose={() => setShowAddLocation(false)}>
        <ParkingLocationForm onSaved={() => {
          setShowAddLocation(false);
          locations.reload();
          setToast(t('Parking location added to the Free Parking list.'));
        }} />
      </Sheet>}

      {queue.error && <div className="field-error" role="alert">
        {t('Could not load parking requests.')}
        {' '}<button type="button" className="btn small" onClick={queue.reload}>{t('Retry')}</button>
      </div>}
      {!queue.rows && !queue.error && <Spinner />}
      {queue.rows && visibleRequests.length === 0 && !queue.error && <p className="card muted center">
        {t(tools.activeCount ? 'No requests match these filters.' : emptyMessages[view])}
      </p>}
      {visibleRequests.map(request => {
        const highlighted = highlightedRequest === request.id;
        const machine = machines?.find(item => item.id === request.equipment_id);
        const yard = locations.rows?.find(item => item.id === request.location_id);
        const heading = yard?.name || t(request.location_id ? 'Listed yard' : 'City parking request');
        const busy = busyId === request.id;
        const error = decisionError?.id === request.id ? decisionError.message : '';
        const noteId = 'parking-note-' + request.id;
        return (
          <article key={request.id} data-notification-ref={request.id}
            className={'admin-service-card' + (highlighted ? ' notification-highlight' : '')} aria-busy={busy}>
            <header className="admin-service-heading">
              <div>
                {highlighted && <span className="notification-highlight-label">{t('New parking request')}</span>}
                <h3><span data-no-translate={yard ? true : undefined}>{heading}</span></h3>
                <RequestTimestamp value={request.created_at} />
              </div>
              <Chip kind={showingPending ? 'warn' : view === 'assigned' ? 'ok' : 'bad'}>{t(statusLabels[view])}</Chip>
            </header>
            <div className="admin-service-body">
              <dl className="admin-service-fields">
                <div><dt>{t('Parking period')}</dt><dd>{fmtDate(request.from_date)} – {fmtDate(request.to_date)}</dd></div>
                <div><dt>{t('Machine')}</dt><dd data-no-translate={machine ? true : undefined}>{machine?.make_model || t('Not provided')}</dd></div>
                <div><dt>{t('Owner')}</dt><dd data-no-translate>{who(owners, request.owner_id)}</dd></div>
                {!request.location_id && <>
                  <div><dt>{t('State')}</dt><dd data-no-translate={request.state ? true : undefined}>{request.state || t('Not provided')}</dd></div>
                  <div><dt>{t('Pincode')}</dt><dd>{request.pincode || t('Not provided')}</dd></div>
                </>}
                {view === 'assigned' && <div><dt>{t('Assigned on')}</dt><dd>{fmtDate(request.assigned_at || request.updated_at || request.created_at)}</dd></div>}
                {!showingPending && request.admin_note && <div><dt>{t('Note to owner')}</dt><dd data-no-translate>{request.admin_note}</dd></div>}
              </dl>
              {request.equipment_id && <RequestMachinePhotos equipmentId={request.equipment_id} />}
            </div>
            {showingPending && <div className="admin-service-actions">
              {!request.location_id && <div className="admin-service-notes">
                <label htmlFor={'parking-yard-' + request.id}>{t('Assign parking yard')}</label>
                <select id={'parking-yard-' + request.id} value={assignedYards[request.id] || ''} disabled={busy || !!locations.error}
                  onChange={event => { setAssignedYards(previous => ({ ...previous, [request.id]: event.target.value })); setDecisionError(null); }}>
                  <option value="">{t('Select a listed parking location.')}</option>
                  {(locations.rows || []).filter(location => location.active).map(location => <option key={location.id} value={location.id}>{[location.name, location.address].filter(Boolean).join(' · ')}</option>)}
                </select>
              </div>}
              <p className="small muted">{t('Capacity is checked for every date when you approve.')}</p>
              <div className="admin-service-notes">
                <label htmlFor={noteId}>{t('Note to owner')} <span className="muted">{t('(optional)')}</span></label>
                <textarea id={noteId} rows={2} value={notes[request.id] || ''} disabled={busy}
                  onChange={event => setNotes(previous => ({ ...previous, [request.id]: event.target.value }))} />
              </div>
              {error && <div className="field-error" role="alert">{error}
                {' '}<button type="button" className="btn small" onClick={pending.reload}>{t('Refresh requests')}</button>
              </div>}
              <div className="row wrap-r">
                <button type="button" className="btn primary" disabled={!!busyId || !!pending.error || (!request.location_id && (!assignedYards[request.id] || !!locations.error))}
                  onClick={() => decide(request, 'approved')}>{t('Approve')}</button>
                <button type="button" className="btn danger" disabled={!!busyId || !!pending.error}
                  onClick={() => decide(request, 'declined')}>{t('Decline')}</button>
              </div>
              {busy && <p className="small muted" role="status">{t('Saving decision…')}</p>}
            </div>}
          </article>
        );
      })}

      <section className="card stack">
        <h3>{t('Free parking locations')}</h3>
        <ParkingLocationList rows={locations.rows} error={locations.error} reload={locations.reload} />
      </section>
    </div>
  );
}
