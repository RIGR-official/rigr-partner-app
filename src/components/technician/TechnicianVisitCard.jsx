import { TECHNICIAN_OUTCOMES } from '../../../shared/technicianTracking.js';
import { t } from '../../lib/i18n.js';
import { TrackingIcon, technicianDate } from './TrackingEvidence.jsx';
import { CalendarDays, Phone, UserRound } from 'lucide-react';
import { StatusChip } from './TechnicianRequestCard.jsx';
export function technicianWindow(start,end,now=new Date()){
  const first=start?new Date(start):null,last=end?new Date(end):null;
  if(!first||!Number.isFinite(first.getTime()))return t('Visit time not scheduled');
  const options={timeZone:'Asia/Kolkata'};
  const day=date=>date.toLocaleDateString('en-IN',options);
  const date=date=>date.toLocaleDateString('en-IN',{...options,day:'numeric',month:'short'});
  const time=date=>date.toLocaleTimeString('en-IN',{...options,hour:'numeric',minute:'2-digit'}).replace(':00','');
  const prefix=day(first)===day(now)?t('Today'):date(first);
  if(!last||!Number.isFinite(last.getTime()))return prefix+', '+time(first)+' IST';
  return day(first)===day(last)?prefix+', '+time(first)+'–'+time(last)+' IST':technicianDate(start)+' — '+technicianDate(end);
}
export default function TechnicianVisitCard({request,admin,onChangeVisit,onRequestChange}){
  if(request.work_summary)return <section className="tech-visit-card tech-completed-visit" aria-label={t('Visit summary')}>
    <h3>{t('Visit summary')}</h3><dl><div><dt>{t('Technician')}</dt><dd data-no-translate>{request.technician_name||t('Technician not assigned')}</dd></div><div><dt>{t('Visit window')}</dt><dd>{technicianWindow(request.visit_start,request.visit_end)}</dd></div>{request.arrived_at&&<div><dt>{t('Arrival recorded by RIGR admin')}</dt><dd>{technicianDate(request.arrived_at)}</dd></div>}<div><dt>{t('Summary')}</dt><dd data-no-translate>{request.work_summary}</dd></div></dl>
    {request.work_outcome&&request.work_outcome!=='resolved'&&<p className="tech-notice">{t(TECHNICIAN_OUTCOMES[request.work_outcome]||request.work_outcome)}</p>}
  </section>;
  if(admin)return <section className="tech-visit-card tech-admin-visit" aria-label={t('Visit details')}>
    <h3>{t('Visit details')}</h3>
    <div className="tech-admin-contact"><UserRound size={20} aria-hidden="true"/><div><strong data-no-translate>{request.technician_name||t('Technician not assigned')}</strong><small>{t('Technician')}</small></div>{request.technician_phone&&<a className="request-call" href={'tel:'+request.technician_phone.replace(/[^+\d]/g,'')} title={request.technician_phone}><Phone size={18} aria-hidden="true"/>{t('Call')}</a>}</div>
    <div className="tech-admin-schedule"><CalendarDays size={20} aria-hidden="true"/><span>{t('Visit schedule')}</span>{request.visit_start?<strong>{technicianWindow(request.visit_start,request.visit_end)}</strong>:<StatusChip tone="warning">{t('Visit time not scheduled')}</StatusChip>}</div>
    {['assigned','scheduled','on_site'].includes(request.status)&&<button type="button" className="linkbtn tech-change-visit" onClick={onChangeVisit}>{t('Change visit')}</button>}
    {request.arrived_at&&<p className="tech-arrival-note">{t('Arrival recorded by RIGR admin')} · {technicianDate(request.arrived_at)}</p>}
  </section>;
  return <section className="tech-visit-card" aria-label={t('Visit details')}>
    <div className="tech-visit-time"><TrackingIcon kind="calendar"/><strong>{technicianWindow(request.visit_start,request.visit_end)}</strong></div>
    <div className="tech-visit-contact"><TrackingIcon kind="person"/><span>{t('Technician')}: <strong data-no-translate>{request.technician_name||t('Technician not assigned')}</strong></span></div>
    <div className="tech-visit-links">
      {request.technician_phone&&<a className="btn small tech-call" href={'tel:'+request.technician_phone.replace(/[^+\d]/g,'')}><TrackingIcon kind="phone"/>{t('Call')}</a>}
      {admin&&['assigned','scheduled','on_site'].includes(request.status)&&<button type="button" className="linkbtn" onClick={onChangeVisit}>{t('Change visit')}</button>}
      {!admin&&['assigned','scheduled'].includes(request.status)&&<button type="button" className="linkbtn" onClick={onRequestChange}>{t('Request a change')}</button>}
    </div>
    {request.arrived_at&&<p className="tech-arrival-note">{t('Arrival recorded by RIGR admin')} · {technicianDate(request.arrived_at)}</p>}
  </section>;
}
