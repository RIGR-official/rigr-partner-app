import { t, useLang } from '../../lib/i18n.js';

export default function OwnerDecisionSummary({ owner }) {
  useLang();
  if (!['approved', 'rejected'].includes(owner.status)) return null;
  const date = owner.reviewed_at ? new Date(owner.reviewed_at) : null;
  const validDate = date && Number.isFinite(date.getTime());
  return <dl className={`owner-decision-summary is-${owner.status}`}>
    <div><dt hidden={!validDate}>{t(owner.status === 'approved' ? 'Approved on' : 'Rejected on')}</dt><dd>{validDate
      ? <time dateTime={date.toISOString()} title={date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST'}>{date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}</time>
      : t(owner.status === 'approved' ? 'Approval date not recorded' : 'Rejection date not recorded')}</dd></div>
    {owner.status === 'rejected' && <div className="owner-rejection-reason"><dt>{t('Rejection reason')}</dt><dd data-no-translate>{owner.reject_reason || t('Rejection reason not recorded')}</dd></div>}
  </dl>;
}
