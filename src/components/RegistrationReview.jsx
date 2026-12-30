import { businessKyc } from '../../shared/vendorBusinessKyc.js';
import { requiredRegistrationDocuments } from '../../shared/registrationDocuments.js';
import { t, useLang } from '../lib/i18n.js';
import FeatureIcon from './FeatureIcon.jsx';
const LABELS = {pan:'PAN card',gst:'GST certificate',cheque:'Bank proof',address:'Address proof',authority:'Signing authority',personal_id:'Applicant’s ID'};
function ReviewIcon({kind='document'}) { return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind==='bank'?<><path d="m3 8 9-5 9 5H3Zm0 13h18M6 11v7m6-7v7m6-7v7" /></>:kind==='check'?<path d="m5 12 4 4L19 6" />:kind==='arrow'?<path d="M4 12h16m-6-6 6 6-6 6" />:kind==='info'?<><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1" /></>:<><path d="M14 3H5v18h14V8l-5-5Z"/><path d="M14 3v5h5M8 12h8m-8 4h6"/></>}</svg>; }
export default function RegistrationReview({ values, username, documents, hasGst, authorityRequired, busy, progress, correction, submitLabel, canSubmit, onEdit, onDocuments, onSubmit }) {
 useLang();
 const type=businessKyc[values.business_type];
 const required=requiredRegistrationDocuments(hasGst,authorityRequired,values.business_type);
 const serviceArea=values.service_area_scope==='india'?t('Across India'):values.service_area_states?.map(state=>t(state)).join(', ');
 const kinds=[...new Set([...required,...documents.map(doc=>doc.kind).filter(kind=>kind!=='declaration' && (kind!=='authority'||authorityRequired))])];
 const details=[['Applicant',values.representative_name],['Role',values.representative_role==='principal'?type?.role:'Authorized representative'],['Username',username?'@'+username:'—'],[type?.panLabel||'PAN','••••'+values.pan.slice(-4)],...(values.gstin?[['GSTIN','••••'+values.gstin.slice(-4)]]:[]),...(values.email?[['Email address',values.email]]:[])];
 if(serviceArea)details.push(['Service areas',serviceArea]);
 return <section className="reg-card registration-final-review" aria-labelledby="registration-final-heading">
  <header><h1 id="registration-final-heading">{t('Review and submit')}</h1><p>{t('Check your details before submitting.')}</p></header>
  <section className="registration-review-business" aria-labelledby="registration-business-heading"><div className="registration-review-heading"><h2 id="registration-business-heading"><FeatureIcon name="business" compact />{t('Business details')}</h2><button type="button" className="linkbtn" aria-label={t('Edit details')} disabled={busy} onClick={onEdit}>{t('Edit')}</button></div>
   <strong className="registration-review-company" data-no-translate>{values.business_name}</strong><dl className="registration-review-values">{details.map(([label,value])=><div key={label}><dt>{t(label)}</dt><dd data-no-translate={['Applicant','Username','Email address','GSTIN',type?.panLabel||'PAN'].includes(label)||undefined}>{label==='Role'?t(value):value}</dd></div>)}</dl>
  </section>
  <section className="registration-review-documents" aria-labelledby="registration-documents-heading"><div className="registration-review-heading"><h2 id="registration-documents-heading"><FeatureIcon name="ownership" compact />{t('Documents')}</h2><button type="button" className="linkbtn" aria-label={t('Review documents')} disabled={busy} onClick={onDocuments}>{t('Review')}</button></div><ul>{kinds.map(kind=>{const attached=documents.some(doc=>doc.kind===kind);return <li key={kind}><ReviewIcon kind={kind==='cheque'?'bank':'document'} /><span>{t(LABELS[kind]||kind)}</span><span className={attached?'registration-review-uploaded':'registration-review-missing'}>{attached&&<ReviewIcon kind="check" />}{t(attached?'Uploaded':'Missing')}</span></li>;})}</ul></section>
  <p className="registration-review-next"><ReviewIcon kind="info" /><span>{t(correction?'A resubmitted application is reviewed by RIGR staff.':'Submit your application to start verification.')}</span></p>
  {busy&&<div className="register-submit-progress" role="status"><span className="pull-refresh-spinner" aria-hidden="true" />{progress}</div>}
  <div className="registration-review-actions"><button type="button" className="btn primary registration-final-submit" disabled={busy||!canSubmit} onClick={onSubmit}><span>{t(submitLabel)}</span><ReviewIcon kind="arrow" /></button></div>
 </section>;
}
