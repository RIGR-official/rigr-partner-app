import { useAdminQueueTools } from '../../components/admin/AdminQueueTools.jsx';
import { useAdminQueueRows } from '../../lib/useAdminQueueRows.js';
import { useRef, useState } from 'react';
import { Chip, RequestTimestamp, statusKind } from '../../components/ui.jsx';
import { db } from '../../lib/db.js';
import { t, useLang } from '../../lib/i18n.js';
import { ACTIVE_TECHNICIAN_STATUSES, REQUEST_STATUS_LABELS } from '../../../shared/requestStatuses.js';

const URGENCY_LABELS = {
  breakdown: 'Machine down',
  soon: 'Within a few days',
  planned: 'Planned service',
};

const UPDATE_MESSAGES = {
  assigned: 'A RIGR technician is assigned to your request.',
  visited: 'Your RIGR technician visit was marked complete.',
  declined: 'Your technician request was declined.',
};

export default function TechnicianQueue({
  me, highlightedRequest, RequestQueue, useOwners, who, audit, notify, addBusinessHours, RequestMachinePhotos,
}) {
  useLang();
  const { rows, error: loadError, reload, reconcile } = useAdminQueueRows('technician_requests');
  const { rows: machines } = useAdminQueueRows('equipment', {columns:'id,make_model,type'});
  const owners = useOwners();
  const tools = useAdminQueueTools({rows:rows||[],fields:[{key:'city',label:'City',allLabel:'All cities',missingLabel:'City not provided'},{key:'status',label:'Request stage',allLabel:'All stages',missingLabel:'Request stage not recorded',formatLabel:value=>REQUEST_STATUS_LABELS[value]||value},{key:'urgency',label:'Urgency',allLabel:'All urgency levels',missingLabel:'Urgency not provided',formatLabel:value=>URGENCY_LABELS[value]||value}],getSearch:request=>[who(owners,request.owner_id),owners.get(request.owner_id)?.mobile,owners.get(request.owner_id)?.contact_mobile,machines?.find(machine=>machine.id===request.equipment_id)?.make_model,request.city,request.problem_type,request.details,request.technician_name,request.notes,request.id]});
  const [names, setNames] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const saving = useRef(false);

  async function updateRequest(request, status, extra = {}) {
    if (saving.current) return;
    saving.current = true;
    setBusyId(request.id);
    setError('');
    try {
      const [updated] = await db.from('technician_requests').update({ status, ...extra }, { eq: { id: request.id, status: request.status } });
      if (!updated) { await reload(); throw new Error(t('The request changed. Check its current status.')); }
      reconcile(updated); void reload();
      await audit(me, 'tech_' + status, request.id);
      notify(request.owner_id, UPDATE_MESSAGES[status], 'request_technician_' + status, request.id);
    } catch (updateError) {
      setError(updateError.message);
    } finally {
      saving.current = false;
      setBusyId(null);
    }
  }

  return (
    <RequestQueue title="Technician requests" rows={rows} activeStatuses={ACTIVE_TECHNICIAN_STATUSES}
      tools={tools} loadError={loadError} onRetry={reload} error={error}
      renderRequest={(request, readOnly) => {
        const machine = machines?.find(({ id }) => id === request.equipment_id);
        const submitted = new Date(request.created_at);
        const acknowledgeBy = addBusinessHours(submitted, 2);
        const visitBy = new Date(submitted.getTime() + 48 * 3600e3);
        const overdueAt = request.status === 'requested' ? acknowledgeBy : visitBy;
        const technician = names[request.id] ?? request.technician_name ?? '';
        const technicianId = 'technician-name-' + request.id;
        return (
          <article key={request.id} data-notification-ref={request.id}
            className={'admin-service-card' + (highlightedRequest === request.id ? ' notification-highlight' : '')}
            aria-busy={busyId === request.id}>
            <header className="admin-service-heading">
              <div>
                <h3>{machine?.make_model ? <span data-no-translate>{machine.make_model}</span> : t(request.equipment_id ? 'Machine' : 'Other machine')}</h3>
                <p className="muted" data-no-translate>{who(owners, request.owner_id)}</p>
              </div>
              <div className="admin-service-badges">
                <Chip kind={request.status === 'assigned' ? 'info' : statusKind(request.status)}>{t(REQUEST_STATUS_LABELS[request.status] || request.status)}</Chip>
                {request.urgency && <Chip kind={request.urgency === 'breakdown' ? 'bad' : ''}>{t(URGENCY_LABELS[request.urgency] || request.urgency)}</Chip>}
                {!readOnly && overdueAt < new Date() && <Chip kind="bad">{t('Overdue')}</Chip>}
              </div>
            </header>
            <div className="admin-service-body">
              <RequestTimestamp value={request.created_at} label={t('Submitted')} />
              <dl className="admin-service-fields">
                <div><dt>{t('Problem area')}</dt><dd>{t(request.problem_type || 'Not provided')}</dd></div>
                <div><dt>{t('Location')}</dt><dd data-no-translate>{request.city || t('Not provided')}</dd></div>
                {request.preferred_time && <div><dt>{t('Preferred time')}</dt><dd data-no-translate>{request.preferred_time}</dd></div>}
                {request.technician_name && <div><dt>{t('Assigned technician')}</dt><dd data-no-translate>{request.technician_name}</dd></div>}
                <div><dt>{t('Acknowledge by')}</dt><dd>{Number.isFinite(acknowledgeBy.getTime()) ? acknowledgeBy.toLocaleString('en-IN') : t('Not provided')}</dd></div>
                <div><dt>{t('Visit by')}</dt><dd>{Number.isFinite(visitBy.getTime()) ? visitBy.toLocaleString('en-IN') : t('Not provided')}</dd></div>
              </dl>
              {request.details && <div className="admin-service-notes"><strong>{t('Problem details')}</strong><p data-no-translate>{request.details}</p></div>}
              {request.equipment_id && <RequestMachinePhotos equipmentId={request.equipment_id} />}
            </div>
            {!readOnly && <div className="admin-service-actions">
              <div>
                <label htmlFor={technicianId}>{t('Technician name')}</label>
                <input id={technicianId} placeholder={t('Enter technician name')} value={technician} disabled={!!busyId}
                  onChange={event => setNames(previous => ({ ...previous, [request.id]: event.target.value }))} />
              </div>
              <div className="admin-service-buttons">
                <button type="button" className="btn primary" disabled={!!busyId || !technician.trim()}
                  onClick={() => updateRequest(request, 'assigned', { technician_name: technician.trim() })}>{t('Assign')}</button>
                <button type="button" className="btn" disabled={!!busyId} onClick={() => updateRequest(request, 'visited')}>{t('Mark visited')}</button>
                <button type="button" className="btn danger" disabled={!!busyId} onClick={() => updateRequest(request, 'declined')}>{t('Decline')}</button>
              </div>
              {busyId === request.id && <p role="status">{t('Saving request…')}</p>}
            </div>}
          </article>
        );
      }} />
  );
}
