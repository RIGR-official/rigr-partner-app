import { requiredRegistrationDocuments } from '../../shared/registrationDocuments.js';

const DOCUMENTS = [
  ['pan', 'PAN card copy'], ['gst', 'GST registration certificate'],
  ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business address proof'],
];

export default function RegistrationDocuments({ hasGst, onToggleGst, onError, savedDocuments = [], onChoose, onRemoveGst, checks = {}, uploading, maximumBytes, authorityProof }) {
  const requiredKinds = requiredRegistrationDocuments(hasGst, !!authorityProof);
  const documents = authorityProof ? [...DOCUMENTS, ['authority', 'Proof of signing authority']] : DOCUMENTS;
  return documents.map(([kind, label]) => {
    const saved = savedDocuments.filter(doc => doc.kind === kind);
    const attached = saved.length > 0;
    const action = attached ? 'Replace' : 'Upload';
    return (
      <div key={kind} className={`reg-doc-card ${attached ? 'ok' : ''} ${kind === 'gst' ? 'gst-doc-card' : ''}`}>
        <div className="reg-doc-details">
          <strong>{label} {requiredKinds.includes(kind) ? <span className="required-mark">*</span> : <span className="optional-mark">(Optional)</span>}</strong>
          {kind === 'gst' && onToggleGst && <div className="gst-inline-choice">
            <span>{hasGst ? 'I Have GST' : 'I Don’t Have GST'}</span>
            <button type="button" className={`gst-switch ${hasGst ? 'is-on' : ''}`} role="switch" aria-checked={hasGst} aria-label="Toggle GST registration" disabled={!!uploading?.gst} onClick={onToggleGst}><span aria-hidden="true" /></button>
          </div>}
          {kind === 'cheque' && <small className="reg-doc-help">Cheques marked CANCEL or CANCELLED are accepted. Keep the account holder’s name, account number and IFSC readable.</small>}
          {kind === 'address' && <small className="reg-doc-help">Upload any one: Electricity Bill, Rent Agreement, or MSME Certificate.</small>}
          {kind === 'authority' && <small className="reg-doc-help">{authorityProof}. If you need multiple pages, combine them into one PDF.</small>}
          <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{saved.map(doc => doc.original_name || 'Uploaded').join(', ') || 'Not selected'}</div>
          {attached && <small role="status">{checks[saved[0].path] || 'Saved'}</small>}
          {kind === 'gst' && attached && onRemoveGst && <button type="button" className="linkbtn" disabled={!!uploading?.gst} onClick={onRemoveGst}>Remove GST certificate</button>}
        </div>
        {kind === 'gst' && !hasGst ? <span className="gst-not-registered">Not registered</span> : <label className="btn small reg-doc-upload">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V3m-4 4 4-4 4 4M4 12v4h12v-4" /></svg>
          {uploading?.[kind] ? 'Uploading…' : action}
          <input className="sr" type="file" disabled={!!uploading?.[kind]} accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={`${action} ${label}`} aria-required={requiredKinds.includes(kind)} onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            const oversized = !file.size || file.size > maximumBytes;
            if (oversized) { onError(`File size must be between 1 byte and ${maximumBytes / (1024 * 1024)} MB.`); return; }
            onError('');
            onChoose(kind, [file]);
          }} />
        </label>}
      </div>
    );
  });
}
