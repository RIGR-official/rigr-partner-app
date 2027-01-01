import { ArrowRight, Building2, CalendarDays, Clock3, MapPin, Phone, Wrench } from 'lucide-react';
import { t } from '../../lib/i18n.js';
import { TECHNICIAN_LABELS, technicianNextAction } from '../../../shared/technicianTracking.js';
import { technicianDate } from './TrackingEvidence.jsx';

export function StatusChip({ tone = 'info', children }) {
  return <span className={`request-status-chip is-${tone}`}>{children}</span>;
}

export function NextAction({ children }) {
  return <div className="request-next-action"><span>{t('Next action')}</span><p>{children}</p></div>;
}

const statusTone = status => ({ closed: 'success', cancelled: 'neutral', declined: 'danger', awaiting_confirmation: 'warning' })[status] || 'info';

export default function TechnicianRequestCard({ request, machine, owner, highlighted, onOpen }) {
  const phone = owner?.contact_mobile || owner?.mobile;
  return (
    <article data-notification-ref={request.id} className={`admin-service-card tech-request-row technician-request-card${highlighted ? ' notification-highlight' : ''}`}>
      <header className="request-card-heading">
        <span className="request-equipment-icon"><Building2 size={20} aria-hidden="true" /></span>
        <div className="request-card-identity">
          <h3 data-no-translate>{machine?.make_model || t('Machine')}</h3>
          <p data-no-translate>{owner?.business_name || t('Owner')}</p>
        </div>
        {phone && <a className="request-call" href={'tel:' + phone.replace(/[^+\d]/g, '')} aria-label={`${t('Call')} ${owner?.business_name || t('Owner')}`} title={phone}><Phone size={18} aria-hidden="true" /><span>{t('Call')}</span></a>}
      </header>
      <div className="request-card-statuses">
        <StatusChip tone={statusTone(request.status)}>{t(TECHNICIAN_LABELS[request.status] || request.status)}</StatusChip>
        {request.urgency === 'breakdown' && <StatusChip tone="danger">{t('Machine down')}</StatusChip>}
      </div>
      <dl className="request-card-fields">
        <div><dt><Wrench size={16} aria-hidden="true" />{t('Service type')}</dt><dd>{t(request.problem_type || 'Problem area not provided')}</dd></div>
        <div><dt><MapPin size={16} aria-hidden="true" />{t('Location')}</dt><dd data-no-translate>{request.city || t('City not provided')}</dd></div>
        <div className="request-card-schedule"><dt><CalendarDays size={16} aria-hidden="true" />{t('Visit schedule')}</dt><dd>{request.visit_start ? technicianDate(request.visit_start) : <StatusChip tone="warning"><Clock3 size={14} aria-hidden="true" />{t('Visit time not scheduled')}</StatusChip>}</dd></div>
      </dl>
      <NextAction>{t(technicianNextAction(request))}</NextAction>
      {request.decision_reason && <p className="tech-decision-reason" data-no-translate>{request.decision_reason}</p>}
      <button className="btn primary request-open" type="button" onClick={onOpen}>{t('Open request')}<ArrowRight size={18} aria-hidden="true" /></button>
    </article>
  );
}
