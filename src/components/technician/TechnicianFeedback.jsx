import { useEffect, useState } from 'react';
import { t } from '../../lib/i18n.js';
import { TrackingIcon } from './TrackingEvidence.jsx';

export default function TechnicianFeedback({ request, action }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [help, setHelp] = useState(false);
  const [reason, setReason] = useState('');
  const pending = request.status === 'awaiting_confirmation';
  useEffect(() => {
    if (action.success?.action === 'needs_help') {
      setHelp(false); setReason(''); setRating(0); setComment('');
    }
  }, [action.success]);
  if (!pending && !(request.status === 'closed' && request.confirmed_at && !request.feedback_at)) return null;
  const values = { ...(rating ? { rating } : {}), comment: comment.trim() };
  return <section className="tech-section tech-confirmation">
    <h3>{t(pending ? 'Is your problem resolved?' : 'Rate your experience')}</h3>
    {pending && <>
      <p>{t('Your confirmation closes this request.')}</p>
      <button type="button" className="btn primary" disabled={!!action.busy} onClick={() => action.run('confirm', values)}>{t('Yes, resolved')}</button>
      <button type="button" className="btn" disabled={!!action.busy} aria-expanded={help} onClick={() => setHelp(!help)}>{t('No, I still need help')}</button>
      {help && <form onSubmit={async event => {
        event.preventDefault();
        if (await action.run('needs_help', { body: reason.trim(), ...values })) { setHelp(false); setReason(''); }
      }}>
        <label htmlFor={'tech-help-' + request.id}>{t('What still needs attention?')}</label>
        <textarea id={'tech-help-' + request.id} value={reason} onChange={event => setReason(event.target.value)} required minLength={5} maxLength={2000} rows={3} disabled={!!action.busy} />
        <button className="btn primary" disabled={!!action.busy || reason.trim().length < 5}>{t('Send for follow-up')}</button>
      </form>}
    </>}
    <div className="tech-feedback-fields">
      <fieldset className="tech-rating" disabled={!!action.busy}>
        <legend>{t('Rate your experience')} <span className="small muted">{t('(Optional)')}</span></legend>
        <div role="radiogroup" aria-label={t('Service rating')}>
          {[1, 2, 3, 4, 5].map(value => <label key={value} className={rating >= value ? 'is-selected' : ''}>
            <input type="radio" name={'rating-' + request.id} value={value} checked={rating === value} onChange={() => setRating(value)} aria-label={value + ' / 5'} />
            <TrackingIcon kind="star" />
          </label>)}
        </div>
        {rating > 0 && <button type="button" className="linkbtn" onClick={() => setRating(0)}>{t('Clear rating')}</button>}
      </fieldset>
      <label className="sr-only" htmlFor={'tech-feedback-' + request.id}>{t('Feedback comment (optional)')}</label>
      <textarea id={'tech-feedback-' + request.id} maxLength={1000} rows={2} value={comment} onChange={event => setComment(event.target.value)} placeholder={t('Tell us about the visit…')} disabled={!!action.busy} />
      {!pending && <button type="button" className="btn primary" disabled={!!action.busy} onClick={() => action.run('feedback', values)}>{t('Submit feedback')}</button>}
    </div>
  </section>;
}
