import { useEffect, useState } from 'react';
import { useAdminQueueTools } from '../../components/admin/AdminQueueTools.jsx';
import { useAdminQueueRows } from '../../lib/useAdminQueueRows.js';
import { t, useLang } from '../../lib/i18n.js';
import { ACTIVE_TECHNICIAN_STATUSES } from '../../../shared/requestStatuses.js';
import { TECHNICIAN_LABELS, technicianNextAction } from '../../../shared/technicianTracking.js';
import TechnicianRequestDetail from '../../components/technician/TechnicianRequestDetail.jsx';
import { technicianDate } from '../../components/technician/TrackingEvidence.jsx';
export default function TechnicianQueue({me,highlightedRequest,RequestQueue,useOwners,who,RequestMachinePhotos}){
 useLang();const{rows,error:loadError,reload,reconcile}=useAdminQueueRows('technician_requests');
 const{rows:machines}=useAdminQueueRows('equipment',{columns:'id,make_model,type,reg_number'}),owners=useOwners();
 const[selected,setSelected]=useState(null);useEffect(()=>{if(highlightedRequest)setSelected(highlightedRequest);},[highlightedRequest]);
 const tools=useAdminQueueTools({rows:rows||[],fields:[{key:'city',label:'City',allLabel:'All cities',missingLabel:'City not provided'},{key:'status',label:'Request stage',allLabel:'All stages',formatLabel:value=>TECHNICIAN_LABELS[value]||value},{key:'urgency',label:'Urgency',allLabel:'All urgency levels',formatLabel:value=>({breakdown:'Machine down',soon:'Within a few days',planned:'Planned service'})[value]||value}],getSearch:r=>[who(owners,r.owner_id),owners.get(r.owner_id)?.mobile,machines?.find(m=>m.id===r.equipment_id)?.make_model,r.city,r.problem_type,r.details,r.technician_name,r.id]});
 const current=rows?.find(r=>r.id===selected);
 if(current)return <TechnicianRequestDetail key={current.id} request={current} actor={me} admin machine={machines?.find(m=>m.id===current.equipment_id)} ownerLabel={who(owners,current.owner_id)} onUpdated={row=>{reconcile(row);void reload();}} onClose={()=>setSelected(null)} renderMachinePhotos={current.equipment_id?()=> <RequestMachinePhotos equipmentId={current.equipment_id} showHeading={false}/>:undefined}/>;
 return <RequestQueue title="Technician requests" rows={rows} activeStatuses={ACTIVE_TECHNICIAN_STATUSES} tools={tools} loadError={loadError} onRetry={reload} renderRequest={r=><article key={r.id} data-notification-ref={r.id} className={'admin-service-card tech-request-row'+(highlightedRequest===r.id?' notification-highlight':'')}><div className="tech-detail-header"><div><h3 data-no-translate>{machines?.find(m=>m.id===r.equipment_id)?.make_model||t('Machine')}</h3><p data-no-translate>{who(owners,r.owner_id)}</p></div><span className={'tech-stage is-'+r.status}>{t(TECHNICIAN_LABELS[r.status]||r.status)}</span></div><p><strong>{t(r.problem_type||'Problem area not provided')}</strong> · <span data-no-translate>{r.city||t('City not provided')}</span></p>{r.urgency==='breakdown'&&<p className="tech-urgent">{t('Machine down')}</p>}<p>{r.visit_start?technicianDate(r.visit_start):t('Visit time not scheduled')}</p><p className="small"><strong>{t('Next action')}: </strong>{t(technicianNextAction(r))}</p>{r.decision_reason&&<p className="tech-decision-reason" data-no-translate>{r.decision_reason}</p>}<button className="btn primary small" type="button" onClick={()=>setSelected(r.id)}>{t('Open request')}</button></article>}/>;
}
