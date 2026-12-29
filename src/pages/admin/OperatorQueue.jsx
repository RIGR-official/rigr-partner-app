import { useAdminQueueTools } from '../../components/admin/AdminQueueTools.jsx';
import { useAdminQueueRows } from '../../lib/useAdminQueueRows.js';
import { useRef, useState } from 'react';
import { Chip, RequestTimestamp, fmtDate, statusKind } from '../../components/ui.jsx';
import { db } from '../../lib/db.js';
import { t, useLang } from '../../lib/i18n.js';
import { ACTIVE_OPERATOR_STATUSES, REQUEST_STATUS_LABELS } from '../../../shared/requestStatuses.js';

const OWNER_UPDATES = {
  matching: 'RIGR is matching an operator to your request.',
  provided: 'RIGR has found an operator for you. We will share the details with you.',
  declined: 'Your operator request was declined.',
};

export default function OperatorQueue({
  me, highlightedRequest, RequestQueue, useOwners, who, audit, notify, RequestMachinePhotos,
}) {
  useLang();
  const { rows, error: loadError, reload, reconcile } = useAdminQueueRows('operator_requests');
  const { rows: machines } = useAdminQueueRows('equipment', {columns:'id,make_model,type'});
  const owners = useOwners();
  const tools = useAdminQueueTools({rows:rows||[],fields:[{key:'city',label:'City',allLabel:'All cities',missingLabel:'City not provided'},{key:'status',label:'Request stage',allLabel:'All stages',missingLabel:'Request stage not recorded',formatLabel:value=>REQUEST_STATUS_LABELS[value]||value},{key:'shift',label:'Shift',allLabel:'All shifts',missingLabel:'Shift not provided'}],getSearch:request=>[who(owners,request.owner_id),owners.get(request.owner_id)?.mobile,owners.get(request.owner_id)?.contact_mobile,machines?.find(machine=>machine.id===request.equipment_id)?.make_model,request.city,request.problem_type,request.details,request.technician_name,request.notes,request.id]});
  const updating = useRef(false);
  const [busy, setBusy] = useState(null);
  const [errors, setErrors] = useState({});

  const setStatus = async (request, status) => {
    if (updating.current) return;
    updating.current = true;
    setBusy(request.id);
    setErrors(previous => ({ ...previous, [request.id]: '' }));
    try {
      const [updated] = await db.from('operator_requests').update({ status }, {
        eq: { id: request.id, status: request.status },
      });
      if (!updated) { await reload(); throw new Error(t('The request changed. Check its current status.')); }
      reconcile(updated); void reload();

      await audit(me, `operator_${status}`, request.id);
      notify(request.owner_id, OWNER_UPDATES[status], 'request_operator_' + status, request.id);
      if (status === 'provided' && request.show_success && !request.success_posted) {
        const machine = machines?.find(item => item.id === request.equipment_id);
        const type = machine?.type || 'machine';
        // The public post includes only the equipment type.
        await db.from('threads').insert({
          room_id: 'general',
          author_id: null,
          kind: 'success',
          pinned: false,
          status: 'ok',
          title: `Operator found for a ${type}`,
          body: `An owner asked RIGR for a ${type} operator, and RIGR connected them. Need one too? Request an operator from your Equipment tab.`,
          reply_count: 0,
          last_activity: new Date().toISOString(),
        });
        await db.from('operator_requests').update({ success_posted: true }, { eq: { id: request.id } });
      }
    } catch (error) {
      setErrors(previous => ({ ...previous, [request.id]: error.message || t('Could not update the operator request.') }));
    } finally {
      updating.current = false;
      setBusy(null);
    }
  };

  return <RequestQueue title="Operator requests" rows={rows} activeStatuses={ACTIVE_OPERATOR_STATUSES}
    tools={tools} loadError={loadError} onRetry={reload} renderRequest={(request, readOnly) => {
      const machine = machines?.find(item => item.id === request.equipment_id);
      const highlighted = highlightedRequest === request.id;
      const fields = [
        ['Operators', request.operator_count ?? 1],
        ['Start date', request.start_date ? fmtDate(request.start_date) : null],
        ['Shift', request.shift],
        ['Duration', request.duration],
        ['Language', request.language],
        ['Skill', request.skill],
      ];

      return <article data-notification-ref={request.id} key={request.id}
        className={`admin-service-card${highlighted ? ' notification-highlight' : ''}`}
        aria-busy={busy === request.id}>
        <header className="admin-service-heading">
          <div>
            {highlighted && <span className="notification-highlight-label">{t('New operator request')}</span>}
            <h3 data-no-translate>{machine?.make_model || t('Machine')}</h3>
            <p className="small muted" data-no-translate>{who(owners, request.owner_id)}{request.city ? ` · ${request.city}` : ''}</p>
          </div>
          <Chip kind={request.status === 'matching' ? 'info' : statusKind(request.status)}>
            {t(REQUEST_STATUS_LABELS[request.status] || (request.status === 'cancelled' ? 'Cancelled' : request.status))}
          </Chip>
        </header>
        <div className="admin-service-body">
          <dl className="admin-service-fields">
            {fields.map(([label, value]) => <div key={label}>
              <dt>{t(label)}</dt>
              <dd>{value ?? t('Not provided')}</dd>
            </div>)}
          </dl>
          {request.notes && <div className="admin-service-notes">
            <h4>{t('Notes')}</h4><p data-no-translate>{request.notes}</p>
          </div>}
          <RequestMachinePhotos equipmentId={request.equipment_id} />
          <RequestTimestamp value={request.created_at} label={t('Submitted')} />
          <p className="small muted">{t(request.show_success ? 'Owner agreed to a success story.' : 'No success story.')}</p>
        </div>
        {errors[request.id] && <p className="field-error" role="alert">{errors[request.id]}</p>}
        {!readOnly && <footer className="admin-service-actions">
          <button type="button" className="btn primary" disabled={!!busy}
            onClick={() => setStatus(request, 'provided')}>{t('Operator provided')}</button>
          <button type="button" className="btn" disabled={!!busy}
            onClick={() => setStatus(request, 'matching')}>{t('Being matched')}</button>
          <button type="button" className="btn danger" disabled={!!busy}
            onClick={() => setStatus(request, 'declined')}>{t('Decline')}</button>
          {busy === request.id && <p role="status">{t('Saving…')}</p>}
        </footer>}
      </article>;
    }} />;
}
