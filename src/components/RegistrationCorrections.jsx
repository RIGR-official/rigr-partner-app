import { forwardRef } from 'react';
import { t, useLang } from '../lib/i18n.js';
const RegistrationCorrections = forwardRef(function RegistrationCorrections({ title, items, onFix, attention }, ref) {
 useLang();
 return <section ref={ref} tabIndex={-1} className={`registration-corrections ${attention ? 'registration-corrections-attention' : ''}`} aria-labelledby="registration-corrections-title" role="region">
  <header><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3v1"/></svg><div><h2 id="registration-corrections-title">{t(title)}</h2><p>{t('Fix these items, then resubmit.')}</p></div></header>
  <ul>{items.map((item,index)=><li key={index}><div><strong>{t(item.title)}</strong>{item.points?.length>1?<ul className="registration-correction-points">{item.points.map((point,index)=><li key={index}>{t(point)}</li>)}</ul>:<p>{t(item.text)}</p>}</div><button type="button" className="linkbtn" aria-label={item.ariaLabel?t(item.ariaLabel):undefined} onClick={()=>onFix(item)}>{t(item.action)}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg></button></li>)}</ul>
  <p className="registration-corrections-note">{t('We’ll check the corrections when you resubmit.')}</p>
 </section>;
});
export default RegistrationCorrections;
