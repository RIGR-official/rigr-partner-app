import { Building2, Phone } from 'lucide-react';
import { t } from '../../lib/i18n.js';
import { TECHNICIAN_LABELS } from '../../../shared/technicianTracking.js';

export default function TechnicianDetailSummary({ request, machine, owner, ownerLabel }) {
  const phone = owner?.contact_mobile || owner?.mobile;
  return <section className="tech-detail-summary">
    <header className="request-card-heading">
      <span className="request-equipment-icon"><Building2 size={20} aria-hidden="true" /></span>
      <div className="request-card-identity">
        <h2 data-no-translate>{machine?.make_model || t('Machine')}</h2>
        <p data-no-translate>{owner?.business_name || ownerLabel}</p>
        <p className="tech-request-reference" data-no-translate>#{request.id.slice(0, 8).toUpperCase()}{machine?.reg_number ? ' · ' + machine.reg_number : ''}</p>
        <span className={'tech-stage is-' + request.status}>{t(TECHNICIAN_LABELS[request.status] || request.status)}</span>
      </div>
      {phone && <a className="request-call" href={'tel:' + phone.replace(/[^+\d]/g, '')} aria-label={`${t('Call')} ${owner?.business_name || t('Owner')}`} title={phone}><Phone size={18} aria-hidden="true" /><span>{t('Call')}</span></a>}
    </header>
    <dl className="tech-summary-fields">
      <div><dt>{t('Service type')}</dt><dd>{t(request.problem_type || 'Problem area not provided')}</dd></div>
      <div><dt>{t('Location')}</dt><dd data-no-translate>{request.city || t('City not provided')}</dd></div>
    </dl>
    {request.urgency === 'breakdown' && <span className="tech-urgent">{t('Machine down')}</span>}
    {request.details && <div className="tech-summary-problem"><h3>{t('Problem details')}</h3><p data-no-translate>{request.details}</p></div>}
    {phone && <details className="tech-owner-contact"><summary>{t('Contact details')}</summary><a href={'tel:' + phone.replace(/[^+\d]/g, '')} data-no-translate>{phone}</a></details>}
  </section>;
}
