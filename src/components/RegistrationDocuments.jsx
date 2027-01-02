import { requiresApplicantIdentity, APPLICANT_DECLARATION_TEXT } from '../../shared/applicantIdentity.js';
import { useId, useState } from 'react';
import { requiredRegistrationDocuments } from '../../shared/registrationDocuments.js';
import { t, useLang } from '../lib/i18n.js';
import UploadSourcePicker from './UploadSourcePicker.jsx';
import { GST_CERTIFICATE_MIN_PAGES, GST_CERTIFICATE_PAGE_ERROR, requiresMultiPageGst } from '../../shared/gstCertificate.js';

const DOCUMENTS = [['pan', 'PAN card copy'], ['gst', 'GST registration certificate'], ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business proof']];
const SHORT_NAMES = { pan: 'PAN card', gst: 'GST certificate', cheque: 'Bank proof', address: 'Business proof', authority: 'Proof of signing authority', personal_id:'Applicant’s PAN or masked Aadhaar' };
const ADDRESS_TYPES = [['electricity_bill', 'Electricity bill'], ['rent_agreement', 'Rent agreement'], ['msme_certificate', 'MSME certificate']];
function DocumentIcon({ kind = 'file' }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind === 'upload' ? <><path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6" /></> : kind === 'check' ? <path d="m5 12 4 4L19 6" /> : kind === 'bank' ? <><path d="m3 8 9-5 9 5H3Zm0 13h18M6 11v7m6-7v7m6-7v7" /></> : <><path d="M14 3H5v18h14V8l-5-5Z" /><path d="M14 3v5h5M8 12h8m-8 4h6" /></>}</svg>;
}

export default function RegistrationDocuments({ hasGst, onToggleGst, onError, savedDocuments = [], onChoose, onRemoveGst, checks = {}, uploading, maximumBytes, authorityProof, addressType: selectedAddressType, onAddressTypeChange, missingKinds = [], businessType, identityAccepted = false, onIdentityAcceptedChange, identityError = false, highlightedKind, gstError, onGstError }) {
  useLang();
  const id = useId();
  const [localAddressType, setLocalAddressType] = useState('');
  const addressType = selectedAddressType ?? localAddressType;
  const setAddressType = value => { if (selectedAddressType === undefined) setLocalAddressType(value); onAddressTypeChange?.(value); };
  const [fileErrors, setFileErrors] = useState({});
  const [gstPages, setGstPages] = useState(() => Array(GST_CERTIFICATE_MIN_PAGES).fill(null));
  const requiresGstPages = hasGst && requiresMultiPageGst(businessType);
  const gstPhotoCount = gstPages.filter(Boolean).length;
  const requiredKinds = requiredRegistrationDocuments(hasGst, !!authorityProof, businessType);
  const businessDocuments = authorityProof ? [...DOCUMENTS, ['authority', 'Proof of signing authority']] : DOCUMENTS;
  const documents = requiresApplicantIdentity(businessType) ? [...businessDocuments,['personal_id','Applicant’s PAN or masked Aadhaar']] : businessDocuments;
  const count = requiredKinds.filter(kind => savedDocuments.some(doc => doc.kind === kind)).length;
  const renderDocument = ([kind, label]) => {
    const saved = savedDocuments.filter(doc => doc.kind === kind);
    const attached = saved.length > 0;
    const action = attached ? 'Replace' : 'Upload';
    const isBusy = !!uploading?.[kind];
    const needsType = kind === 'address' && !ADDRESS_TYPES.some(([value]) => value === addressType);
    const reading = saved[0] && checks[saved[0].path];
    const warning = reading && /unavailable|could not|error|fail|limit|not found|uncertain|review required|missing|invalid|timed out|timeout|unreadable|rejected/i.test(reading);
    const multiPageGst = kind === 'gst' && requiresGstPages;
    const fileError = multiPageGst ? gstError ?? fileErrors[kind] : fileErrors[kind];
    const showFileError = error => {
      if (multiPageGst && onGstError) {
        onGstError(error);
        return;
      }
      setFileErrors(current => ({ ...current, [kind]: error }));
      onError(error);
    };
    const choose = async (files, fromCamera) => {
      const [file] = files;
      const invalidSize = candidate => !candidate.size || (!fromCamera && candidate.size > maximumBytes);
      const sizeError = `File size must be between 1 byte and ${maximumBytes / (1024 * 1024)} MB.`;
      if (files.some(invalidSize)) return showFileError(sizeError);
      if (multiPageGst && files.every(candidate => candidate.type.startsWith('image/'))) {
        const available = files.length === GST_CERTIFICATE_MIN_PAGES ? GST_CERTIFICATE_MIN_PAGES : GST_CERTIFICATE_MIN_PAGES - gstPhotoCount;
        if (files.length > available) return showFileError(t(GST_CERTIFICATE_PAGE_ERROR));
        setGstPages(current => {
          if (files.length === GST_CERTIFICATE_MIN_PAGES) return files;
          let index = 0;
          return current.map(page => page || files[index++] || null);
        });
        showFileError('');
        return;
      }
      const error = needsType ? 'Select the address-proof type first.'
        : multiPageGst && files.length !== 1 ? t(GST_CERTIFICATE_PAGE_ERROR) : '';
      showFileError(error);
      if (!error && await onChoose(kind, [file], fromCamera) && multiPageGst) setGstPages(Array(GST_CERTIFICATE_MIN_PAGES).fill(null));
    };
    const uploadControl = <UploadSourcePicker disabled={isBusy || needsType} onFiles={choose}
      accept="image/jpeg,image/png,image/webp,application/pdf" multiple={multiPageGst} title="Upload document"
      triggerClassName="btn small registration-upload-action" triggerLabel={`${t(label)}: ${t(action)}`}
      deviceLabel={`${action} ${label}`} invalid={Boolean(missingKinds.includes(kind) || fileError) || undefined}
      describedBy={fileError ? `${id}-${kind}-error` : missingKinds.includes(kind) ? `${id}-${kind}-missing` : kind === 'address' ? `${id}-address-help` : undefined}>
      <DocumentIcon kind="upload" />{t(isBusy ? 'Uploading…' : action)}
    </UploadSourcePicker>;
    return <div key={kind} className={`registration-upload-row ${attached ? 'is-uploaded' : ''} ${missingKinds.includes(kind) ? 'registration-upload-invalid' : ''} ${highlightedKind === kind ? 'registration-upload-correction-target' : ''}`} data-document-kind={kind}>
      <div className="registration-upload-title"><DocumentIcon kind={kind === 'cheque' ? 'bank' : 'file'} /><strong>{SHORT_NAMES[kind]} {requiredKinds.includes(kind) ? <span className="required-mark">*</span> : <span className="optional-mark">(Optional)</span>}</strong></div>
      <div className="registration-upload-content">
        {kind === 'address' && <div className="registration-address-controls"><div className="registration-proof-type"><label htmlFor={`${id}-proof-type`} className="sr">Document type</label><select id={`${id}-proof-type`} value={addressType} aria-invalid={missingKinds.includes(kind) && !addressType ? 'true' : undefined} disabled={isBusy} onChange={event => {setAddressType(event.target.value);setFileErrors(current=>({...current,address:''}));}} aria-describedby={`${id}-address-help`}><option value="">Select document type</option>{ADDRESS_TYPES.map(([value,name])=><option key={value} value={value}>{name}</option>)}<option value="other" disabled>Other (not available)</option></select></div>{uploadControl}</div>}
        <div className="registration-upload-summary"><div className="registration-upload-state" role="status">{isBusy ? 'Uploading…' : attached ? <><DocumentIcon kind="check" /><span>Uploaded</span></> : null}</div>
        {saved.map(doc=><div key={doc.id || doc.path} className="registration-upload-filename" data-no-translate>{doc.original_name || 'Uploaded document'}</div>)}</div>
        {reading && !['Ready for verification','Saved','Uploaded'].includes(reading) && <p className={`registration-reading-state ${warning ? 'needs-attention' : ''}`} role="status">{reading}</p>}
        {kind === 'gst' && requiresApplicantIdentity(businessType) && <p className="registration-upload-help">Include Annexure B with the applicant’s name and designation.</p>}
        {kind === 'personal_id' && <p className="registration-upload-help">Upload a self-attested copy, signed by the applicant. For Aadhaar, hide the first eight digits.</p>}
        {kind === 'cheque' && <p className="registration-upload-help">Upload Clear Cancel Cheque</p>}
        {multiPageGst && <div className="registration-gst-pages">
          <p className="registration-gst-note">{t('3 Pages Pdf or 3 photos of GST')}</p>
          {fileError && <p id={`${id}-${kind}-error`} className="registration-field-error" role="alert">{fileError}</p>}
          <div role="status">{gstPhotoCount > 0 && <span className="registration-gst-photo-count">{t('{count} of 3 page photos added').replace('{count}', gstPhotoCount)}</span>}</div>
          {gstPhotoCount > 0 && <ol aria-label={t('GST page photos')}>
            {gstPages.map((photo, index) => <li key={index}>
              <span>{t('Page {number}').replace('{number}', index + 1)}{photo ? ` · ${photo.name}` : ''}</span>
              {photo && <button type="button" className="linkbtn" disabled={isBusy} aria-label={t('Remove page {number}').replace('{number}', index + 1)}
                onClick={() => setGstPages(current => current.map((page, i) => i === index ? null : page))}>{t('Remove')}</button>}
            </li>)}
          </ol>}
          {gstPhotoCount === GST_CERTIFICATE_MIN_PAGES && <button type="button" className="btn primary small" disabled={isBusy} onClick={async () => {
            showFileError('');
            if (await onChoose(kind, gstPages, false, { combineGstPhotos: true })) setGstPages(Array(GST_CERTIFICATE_MIN_PAGES).fill(null));
          }}>{t('Upload 3 GST page photos')}</button>}
        </div>}
        {kind === 'address' && <p className="sr" id={`${id}-address-help`}>Choose the type, then upload your proof.</p>}
        {kind === 'authority' && <p className="registration-upload-help">{authorityProof}. Combine multiple pages into one PDF.</p>}
        {missingKinds.includes(kind) && <p id={`${id}-${kind}-missing`} className="registration-field-error" role="alert">Upload {SHORT_NAMES[kind].toLowerCase()}.</p>}
        {!multiPageGst && fileError && <p id={`${id}-${kind}-error`} className="field-error" role="alert">{fileError}</p>}
        {kind === 'gst' && attached && onRemoveGst && <button type="button" className="linkbtn registration-remove-gst" disabled={isBusy} onClick={onRemoveGst}>Remove GST certificate</button>}
      </div>
      {kind !== 'address' && uploadControl}

    </div>;
  };
  return <div className="registration-documents">
    <p className="registration-file-rules"><DocumentIcon /><span>PDF, JPG, PNG, WebP · Up to {maximumBytes / (1024 * 1024)} MB each</span></p>
    {onToggleGst && <div className="registration-gst-choice"><strong id={`${id}-gst-label`}>Do you have GST?</strong><div role="group" aria-labelledby={`${id}-gst-label`}>{[['Yes',true],['No',false]].map(([label,value])=><button key={label} type="button" className="btn small" aria-pressed={hasGst === value} disabled={!!uploading?.gst} onClick={()=>{if(hasGst !== value)onToggleGst();}}>{label}</button>)}</div></div>}
    <p className="registration-upload-count" role="status">{count} of {requiredKinds.length} required files uploaded</p>
    <div className="registration-upload-list">{documents.filter(([kind])=>kind !== 'gst' || hasGst).map(doc=>doc[0] === 'address' && hasGst ? <details key="address" className="registration-optional-proof" open={savedDocuments.some(item=>item.kind==='address') || undefined}><summary><span>Business proof <span>(optional)</span></span><svg className="registration-disclosure-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary>{renderDocument(doc)}</details> : renderDocument(doc))}</div>
      {requiresApplicantIdentity(businessType) && <div className="registration-identity-consent"><label className="reg-check-box"><input id="registration-identity-consent" type="checkbox" checked={identityAccepted} disabled={Object.values(uploading || {}).some(Boolean)} aria-required="true" aria-invalid={identityError && !identityAccepted ? 'true' : undefined} aria-describedby={identityError && !identityAccepted ? 'registration-identity-error' : undefined} onChange={event=>onIdentityAcceptedChange?.(event.target.checked)} /><span className="reg-check-visual" aria-hidden="true" /><span>{APPLICANT_DECLARATION_TEXT}<span className="required-mark" aria-hidden="true"> *</span></span></label>{identityError && !identityAccepted && <p id="registration-identity-error" className="registration-field-error" role="alert">Confirm your role and the declaration to continue.</p>}</div>}
  </div>;
}
