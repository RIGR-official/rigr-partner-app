import { useId } from 'react';

export function OwnershipIcon({ kind = 'document' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'upload' ? <><path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6" /></> :
      kind === 'insurance' ? <path d="m12 3 8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z" /> :
      kind === 'pair' ? <><path d="M9 3H3v14h5M9 3v5h5M9 3l5 5" /><path d="M16 8h-6v13h11v-8zM16 8v5h5" /></> :
      kind === 'remove' ? <><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" /></> :
      kind === 'close' ? <path d="m6 6 12 12M6 18 18 6" /> :
      kind === 'check' ? <><path d="M14 3H5v18h14V8zM14 3v5h5M8 14l3 3 5-5" /></> :
      kind === 'invoice' ? <><path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h6" /></> :
      <><path d="M14 3H5v18h14V8zM14 3v5h5M9 12h6M9 16h6" /></>}
  </svg>;
}

export function OwnershipDocument({ kind, status, statusTone, filename, badges, feedback, children }) {
  const labels = { rc: 'Registration certificate', insurance: 'Insurance', invoice: 'Purchase invoice' };
  return <div className="ownership-document" data-document-kind={kind}>
    <span className="ownership-document-icon"><OwnershipIcon kind={kind} /></span>
    <div className="ownership-document-copy">
      <strong>{labels[kind]}</strong>
      {kind === 'insurance' && <span className="ownership-document-note">In the business name</span>}
      <span className={`ownership-document-status${statusTone ? ` is-${statusTone}` : ''}`} role="status">{status}</span>
      {filename && <span className="ownership-document-filename" data-no-translate>{filename}</span>}
      {badges && <div className="ownership-document-badges">{badges}</div>}
    </div>
    <div className="ownership-document-actions">{children}</div>
    {feedback && <div className="ownership-document-feedback">{feedback}</div>}
  </div>;
}

export default function OwnershipProof({ renderDocument, error, hasSelectedFiles = false }) {
  const id = useId();
  return <section className="ownership-proof" aria-labelledby={`${id}-title`}>
    <header className="ownership-proof-heading">
      <OwnershipIcon kind="check" />
      <div><h2 id={`${id}-title`}>Proof of ownership</h2><p>Choose one option</p></div>
    </header>
    <p className="ownership-file-rules"><OwnershipIcon /><span>PDF, JPG, PNG, WebP<br /><strong>Up to 5 MB each</strong></span></p>
    {hasSelectedFiles && <p className="ownership-selection-help" role="status">Uploading in the background. Keep this page open until saved.</p>}
    {error && <div className="field-error" role="alert">{error}</div>}
    <div className="ownership-option" role="group" aria-labelledby={`${id}-rc`}>
      <span className="ownership-option-label">Option 1</span>
      <h3 id={`${id}-rc`}><OwnershipIcon />RC only</h3>
      <div className="ownership-document-list">{renderDocument('rc')}</div>
    </div>
    <div className="ownership-or"><span>OR</span></div>
    <div className="ownership-option" role="group" aria-labelledby={`${id}-pair`}>
      <span className="ownership-option-label">Option 2</span>
      <h3 id={`${id}-pair`}><OwnershipIcon kind="pair" />Insurance + Invoice</h3>
      <div className="ownership-document-list">{['insurance', 'invoice'].map(renderDocument)}</div>
    </div>
  </section>;
}
