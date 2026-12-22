import { requiredStaffVendorDocuments, STAFF_VENDOR_DOCUMENT_LIMIT } from '../../shared/staffVendorDocuments.js';

const documents = [
  ['pan', 'PAN card copy'],
  ['gst', 'GST registration certificate'],
  ['cheque', 'Cancelled cheque or bank proof'],
  ['address', 'Business address proof'],
];

export default function StaffVendorDocuments({ files, setFiles, showGstCertificate, onToggleGstCertificate, onError }) {
  const required = requiredStaffVendorDocuments(Boolean(files.gst));
  return documents.map(([kind, label]) => {
    const selected = Array.isArray(files[kind]) ? files[kind] : files[kind] ? [files[kind]] : [];
    const action = selected.length ? 'Replace' : 'Upload';
    const isGst = kind === 'gst';
    return (
      <div key={kind} className={`reg-doc-card ${selected.length ? 'ok' : ''} ${isGst ? 'gst-doc-card' : ''}`}>
        <div className="reg-doc-details">
          <strong>{label} {required.includes(kind) ? <span className="required-mark">*</span> : <span className="optional-mark">(Optional)</span>}</strong>
          {isGst && <div className="gst-inline-choice">
            <span>Show certificate upload</span>
            <button type="button" className={`gst-switch ${showGstCertificate ? 'is-on' : ''}`} role="switch"
              aria-label="Show GST certificate upload" aria-checked={showGstCertificate} onClick={onToggleGstCertificate}>
              <span aria-hidden="true" />
            </button>
          </div>}
          {isGst && <small className="reg-doc-help">Attach a GST certificate or provide business address proof.</small>}
          {kind === 'address' && <small className="reg-doc-help">Upload an electricity bill, rent agreement, or MSME certificate.</small>}
          <div className="small muted">{selected.map(file => file.name).join(', ') || 'Not selected'}</div>
          {isGst && selected.length > 0 && <button type="button" className="linkbtn"
            onClick={() => setFiles(current => ({ ...current, gst: null }))}>Remove certificate</button>}
        </div>
        {isGst && !showGstCertificate ? null : <label className="btn small reg-doc-upload">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V3m-4 4 4-4 4 4M4 12v4h12v-4" /></svg>
          {action}
          <input className="sr" type="file" multiple={kind === 'address'} accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={`${action} ${label}`} aria-required={required.includes(kind)} onChange={(event) => {
            const next = [...(event.currentTarget.files || [])].slice(0, kind === 'address' ? 3 : 1);
            event.currentTarget.value = '';
            if (!next.length) return;
            if (next.some(file => !file.size || file.size > STAFF_VENDOR_DOCUMENT_LIMIT)) {
              onError('File size must be between 1 byte and 1 MB.');
              return;
            }
            onError('');
            setFiles(current => ({ ...current, [kind]: kind === 'address' ? next : next[0] }));
          }} />
        </label>}
      </div>
    );
  });
}
