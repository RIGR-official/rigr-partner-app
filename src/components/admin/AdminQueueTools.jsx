import { useId, useState } from 'react';
import { t, useLang } from '../../lib/i18n.js';
import { filterAdminQueue, queueFieldValues, MISSING_QUEUE_VALUE } from '../../lib/adminQueueFilters.js';

export function useAdminQueueTools({ rows = [], fields = [], getSearch, getDate, getValue } = {}) {
  const [search,setSearch] = useState(''), [values,setValues] = useState({}), [period,setPeriod] = useState('all'), [sort,setSort] = useState('newest');
  const apply = input => filterAdminQueue(input, {search,values,period,sort,getSearch:row=>(getSearch?getSearch(row):Object.values(row)).flatMap(value=>[value,t(String(value??''))]),getDate,getValue});
  const reset = () => { setSearch(''); setValues({}); setPeriod('all'); setSort('newest'); };
  const activeCount = Number(!!search.trim()) + Object.values(values).filter(Boolean).length + Number(period!=='all') + Number(sort!=='newest');
  return { search,setSearch,values,setValues,period,setPeriod,sort,setSort,reset,activeCount,apply,
    fields:fields.map(field=>({...field,options:field.options ?? [...new Set(rows.flatMap(row=>queueFieldValues(getValue?getValue(row,field.key):row[field.key])))].sort((a,b)=>a.localeCompare(b))})) };
}

export default function AdminQueueTools({ tools, searchLabel, hideSearch = false, shown, total, unavailable = false, loading = false }) {
  useLang();const [expanded,setExpanded] = useState(false);const id=useId();
  const summary=tools.fields.filter(field=>tools.values[field.key]).map(field=>t(field.label)+': '+t(tools.values[field.key]===MISSING_QUEUE_VALUE?(field.missingLabel||'Value not provided'):field.formatLabel?field.formatLabel(tools.values[field.key]):tools.values[field.key]));
  if(tools.period!=='all')summary.push(t({today:'Today',week:'Last 7 days',month:'Last 30 days',undated:'Date not recorded'}[tools.period]));
  if(tools.sort==='oldest')summary.push(t('Oldest first'));
  return <div className="admin-queue-tools">
    <div className="admin-queue-tools-bar">
      {!hideSearch && <label className="admin-queue-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><input type="search" aria-label={t(searchLabel)} placeholder={t(searchLabel)} value={tools.search} onChange={event=>tools.setSearch(event.target.value)} /></label>}
      <button type="button" className="btn small admin-queue-filter-toggle" aria-expanded={expanded} aria-controls={id} onClick={()=>setExpanded(value=>!value)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d={expanded ? "m6 6 12 12M18 6 6 18" : "M3 6h18M6 12h12M9 18h6"}/></svg>{t('Filters')}{tools.activeCount>0&&<span data-no-translate>{tools.activeCount}</span>}</button>
      {tools.activeCount>0&&<button type="button" className="linkbtn admin-queue-clear" onClick={tools.reset}>{t('Clear filters')}</button>}
      <p className="admin-queue-results" role="status">{loading?t('Loading results…'):unavailable?t('Results unavailable'):<><span data-no-translate>{shown}</span> {t('of')} <span data-no-translate>{total}</span> {t('shown')}</>}</p>
    </div>
    {!expanded && summary.length>0 && <p className="admin-queue-selection">{summary.join(' · ')}</p>}
    <div id={id} hidden={!expanded} className="admin-queue-filter-fields">
      {tools.fields.map(field=><label key={field.key}>{t(field.label)}<select aria-label={t(field.label)} value={tools.values[field.key]||''} onChange={event=>tools.setValues(previous=>({...previous,[field.key]:event.target.value}))}><option value="">{t(field.allLabel||'All')}</option>{field.options.map(value=><option key={value} value={value}>{t(value===MISSING_QUEUE_VALUE?(field.missingLabel||'Value not provided'):field.formatLabel?field.formatLabel(value):value)}</option>)}</select></label>)}
      <label>{t('Date range')}<select aria-label={t('Date range')} value={tools.period} onChange={event=>tools.setPeriod(event.target.value)}>{[['all','All dates'],['today','Today'],['week','Last 7 days'],['month','Last 30 days'],['undated','Date not recorded']].map(([value,label])=><option key={value} value={value}>{t(label)}</option>)}</select></label>
      <label>{t('Sort records')}<select aria-label={t('Sort records')} value={tools.sort} onChange={event=>tools.setSort(event.target.value)}><option value="newest">{t('Newest first')}</option><option value="oldest">{t('Oldest first')}</option></select></label>
    </div>
  </div>;
}
