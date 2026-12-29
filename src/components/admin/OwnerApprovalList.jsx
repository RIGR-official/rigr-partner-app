import { matchesPhoneSearch } from '../../lib/phoneDisplay.js';
import OwnerDecisionSummary from './OwnerDecisionSummary.jsx';
import { t, useLang } from '../../lib/i18n.js';
import { requiredRegistrationDocuments } from '../../../shared/registrationDocuments.js';
import { requiresRepresentativeProof } from '../../../shared/vendorBusinessKyc.js';

const TYPE_LABELS = { proprietor: 'Proprietorship', partnership: 'Partnership', llp: 'LLP', company: 'Company' };
export function OwnerListIcon({ kind = 'document' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'search' ? <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></> : kind === 'arrow' ? <path d="M4 12h16m-6-6 6 6-6 6" /> : <><path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6" /></>}
  </svg>;
}

export default function OwnerApprovalList({ owners, ownerStatus = 'pending', documents, documentsError, search, onSearch, onReview, reviewButtons, highlightedRequest }) {
  useLang();
  const query = search.trim().toLocaleLowerCase();
  const matches = owners.filter(owner => [owner.business_name, owner.city, owner.mobile, owner.contact_mobile,
    TYPE_LABELS[owner.business_type], t(TYPE_LABELS[owner.business_type] || '')].some(value => String(value || '').toLocaleLowerCase().includes(query)) || [owner.mobile, owner.contact_mobile].some(number => matchesPhoneSearch(number, query)));
  const pending = ownerStatus === 'pending';
  const statusLabel = { pending: 'Pending review', approved: 'Approved', rejected: 'Rejected' }[ownerStatus];
  if (!owners.length) return <div className="owner-list-empty" role="status"><strong>{t(pending ? 'No owners awaiting review' : ownerStatus === 'approved' ? 'No approved owners' : 'No rejected owners')}</strong><p>{t(pending ? 'New registrations will appear here.' : 'Applications will appear here after a decision.')}</p></div>;
  if (!matches.length) return <div className="owner-list-empty" role="status"><strong>{t('No matching owners')}</strong><p>{t('Try another business name or location.')}</p><button type="button" className="btn small" onClick={() => onSearch('')}>{t('Clear search')}</button></div>;
  return <div className="owner-approval-table" role="table" aria-label={t('Owner approvals')}>
    <div role="rowgroup" className="owner-table-header"><div role="row" className="owner-table-row">
      {['Business', 'Location', 'Business type', 'Documents', 'Status', 'Action'].map(label => <span role="columnheader" key={label}>{t(label)}</span>)}
    </div></div>
    <div role="rowgroup" className="owner-table-body">{matches.map(owner => {
      const mine = documents?.filter(doc => doc.owner_id === owner.id) || [];
      const kinds = new Set(mine.map(doc => doc.kind));
      const required = requiredRegistrationDocuments(Boolean(owner.gstin?.trim()) || kinds.has('gst'), requiresRepresentativeProof(owner.business_type, owner.representative_role), owner.business_type);
      const missing = required.some(kind => !kinds.has(kind));
      // A failed or potentially truncated response is not evidence of a missing file.
      const unknown = !!documentsError || documents?.length >= 1000;
      const loading = documents === null && !documentsError;
      const status = !pending ? statusLabel : loading ? 'Loading documents…' : unknown ? 'Check documents' : missing ? 'Document missing' : 'Pending review';
      const type = t(TYPE_LABELS[owner.business_type] || 'Business type not provided');
      const uploaded = [...kinds].filter(kind => ['pan', 'gst', 'cheque', 'address', 'personal_id', 'authority', 'declaration'].includes(kind)).length;
      return <div role="row" key={owner.id} data-notification-ref={owner.id} className={`owner-table-row${highlightedRequest === owner.id ? ' notification-highlight' : ''}`}>
        <div role="cell" className="owner-row-business"><strong data-no-translate>{owner.business_name || t('Business name not provided')}</strong>
          <OwnerDecisionSummary owner={owner} />
          <span className="owner-row-mobile-meta" aria-hidden="true"><span data-no-translate>{owner.city || t('City not provided')}</span><span> · {type}</span></span>
        </div>
        <div role="cell" className="owner-row-location" data-no-translate>{owner.city || t('City not provided')}</div>
        <div role="cell" className="owner-row-type">{type}</div>
        <div className="owner-row-doc-status" role="presentation">
          <div role="cell" className="owner-row-documents"><OwnerListIcon />{loading ? t('Loading…') : unknown ? t('Document count unavailable') : <span><span data-no-translate>{uploaded}</span> {t('uploaded')}</span>}</div>
          <div role="cell" className="owner-row-status"><span className={`owner-status ${!pending ? ownerStatus === 'approved' ? 'is-approved' : 'is-missing' : loading || unknown ? 'is-neutral' : missing ? 'is-missing' : 'is-pending'}`}>{t(status)}</span></div>
        </div>
        <div role="cell" className="owner-row-action"><button type="button" className="btn owner-review-action"
          ref={element => { if (element) reviewButtons.current.set(owner.id, element); else reviewButtons.current.delete(owner.id); }}
          aria-label={`${t(pending ? 'Review' : 'View details')} ${owner.business_name || t('Owner')}`} onClick={() => onReview(owner.id)}>{t(pending ? 'Review' : 'View details')}<OwnerListIcon kind="arrow" /></button></div>
      </div>;
    })}</div>
    <p className="owner-list-count" role="status">{query ? <><span data-no-translate>{matches.length}</span> {t('of')} <span data-no-translate>{owners.length}</span> {t('owners shown')}</> : <><span data-no-translate>{owners.length}</span> {t(pending ? 'owners awaiting review' : ownerStatus === 'approved' ? 'approved owners' : 'rejected owners')}</>}</p>
  </div>;
}
