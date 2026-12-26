import { requiresApplicantIdentity, APPLICANT_DECLARATION_TEXT } from '../../shared/applicantIdentity.js';
import { useId, useState } from 'react';
import { requiredRegistrationDocuments } from '../../shared/registrationDocuments.js';

const DOCUMENTS = [['pan', 'PAN card copy'], ['gst', 'GST registration certificate'], ['cheque', 'Cancelled cheque or bank proof'], ['address', 'Business address proof']];
const SHORT_NAMES = { pan: 'PAN card', gst: 'GST certificate', cheque: 'Bank proof', address: 'Business address proof', authority: 'Proof of signing authority', personal_id:'Personal PAN or masked Aadhaar', declaration:'Signed self-declaration' };
const ADDRESS_TYPES = [['electricity_bill', 'Electricity bill'], ['rent_agreement', 'Rent agreement'], ['msme_certificate', 'MSME certificate']];
function DocumentIcon({ kind = 'file' }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind === 'upload' ? <><path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6" /></> : kind === 'check' ? <path d="m5 12 4 4L19 6" /> : kind === 'bank' ? <><path d="m3 8 9-5 9 5H3Zm0 13h18M6 11v7m6-7v7m6-7v7" /></> : <><path d="M14 3H5v18h14V8l-5-5Z" /><path d="M14 3v5h5M8 12h8m-8 4h6" /></>}</svg>;
}

export default function RegistrationDocuments({ hasGst, onToggleGst, onError, savedDocuments = [], onChoose, onRemoveGst, checks = {}, uploading, maximumBytes, authorityProof, addressType: selectedAddressType, onAddressTypeChange, missingKinds = [], businessType, identityAccepted = false, onIdentityAcceptedChange, identityError = false, declarationTemplate }) {
  const id = useId();
  const [localAddressType, setLocalAddressType] = useState('');
  const addressType = selectedAddressType ?? localAddressType;
  const setAddressType = value => { if (selectedAddressType === undefined) setLocalAddressType(value); onAddressTypeChange?.(value); };
  const [fileErrors, setFileErrors] = useState({});
  const requiredKinds = requiredRegistrationDocuments(hasGst, !!authorityProof, businessType);
  const businessDocuments = authorityProof ? [...DOCUMENTS, ['authority', 'Proof of signing authority']] : DOCUMENTS;
  const documents = requiresApplicantIdentity(businessType) ? [...businessDocuments,['personal_id','Personal PAN or masked Aadhaar'],['declaration','Signed self-declaration']] : businessDocuments;
  const count = requiredKinds.filter(kind => savedDocuments.some(doc => doc.kind === kind)).length;
  const renderDocument = ([kind, label]) => {
    const saved = savedDocuments.filter(doc => doc.kind === kind);
    const attached = saved.length > 0;
    const action = attached ? 'Replace' : 'Upload';
    const isBusy = !!uploading?.[kind];
    const needsType = kind === 'address' && !ADDRESS_TYPES.some(([value]) => value === addressType);
    const reading = saved[0] && checks[saved[0].path];
    const warning = reading && /unavailable|could not|error|fail|limit|not found|uncertain|review required|missing|invalid|timed out|timeout|unreadable|rejected/i.test(reading);
    const choose = event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) return;
      let error = needsType ? 'Select the address-proof type first.' : !file.size || file.size > maximumBytes ? `File size must be between 1 byte and ${maximumBytes / (1024 * 1024)} MB.` : '';
      setFileErrors(current => ({ ...current, [kind]: error }));
      onError(error);
      if (!error) onChoose(kind, [file]);
    };
    const uploadControl = <label className={`btn small registration-upload-action ${isBusy || needsType ? 'is-disabled' : ''}`}><DocumentIcon kind="upload" />{isBusy ? 'Uploading…' : action}<input className="sr" type="file" disabled={isBusy || needsType} accept="image/jpeg,image/png,image/webp,application/pdf" aria-label={`${action} ${label}`} aria-required={requiredKinds.includes(kind)} aria-invalid={missingKinds.includes(kind) || fileErrors[kind] ? 'true' : undefined} aria-describedby={fileErrors[kind] ? `${id}-${kind}-error` : missingKinds.includes(kind) ? `${id}-${kind}-missing` : kind === 'address' ? `${id}-address-help` : undefined} onChange={choose} /></label>;
    return <div key={kind} className={`registration-upload-row ${attached ? 'is-uploaded' : ''} ${missingKinds.includes(kind) ? 'registration-upload-invalid' : ''}`} data-document-kind={kind}>
      <div className="registration-upload-title"><DocumentIcon kind={kind === 'cheque' ? 'bank' : 'file'} /><strong>{SHORT_NAMES[kind]} {requiredKinds.includes(kind) ? <span className="required-mark">*</span> : <span className="optional-mark">(Optional)</span>}</strong></div>
      <div className="registration-upload-content">
        {kind === 'address' && <div className="registration-address-controls"><div className="registration-proof-type"><label htmlFor={`${id}-proof-type`} className="sr">Document type</label><select id={`${id}-proof-type`} value={addressType} aria-invalid={missingKinds.includes(kind) && !addressType ? 'true' : undefined} disabled={isBusy} onChange={event => {setAddressType(event.target.value);setFileErrors(current=>({...current,address:''}));}} aria-describedby={`${id}-address-help`}><option value="">Select document type</option>{ADDRESS_TYPES.map(([value,name])=><option key={value} value={value}>{name}</option>)}<option value="other" disabled>Other (not available)</option></select></div>{uploadControl}</div>}
        <div className="registration-upload-summary"><div className="registration-upload-state" role="status">{isBusy ? 'Uploading…' : attached ? <><DocumentIcon kind="check" /><span>Uploaded</span></> : null}</div>
        {saved.map(doc=><div key={doc.id || doc.path} className="registration-upload-filename" data-no-translate>{doc.original_name || 'Uploaded document'}</div>)}</div>
        {reading && !['Ready for verification','Saved','Uploaded'].includes(reading) && <p className={`registration-reading-state ${warning ? 'needs-attention' : ''}`} role="status">{reading}</p>}
        {kind === 'personal_id' && <p className="registration-upload-help">Upload your own PAN or masked Aadhaar. Keep your name clear. Hide the first eight Aadhaar digits.</p>}
        {kind === 'declaration' && <><p className="registration-upload-help">Include your name, business name and role. Sign or add a thumb impression.</p>{declarationTemplate && <a className="registration-declaration-template" download="rigr-self-declaration.txt" href={'data:text/plain;charset=utf-8,'+encodeURIComponent(declarationTemplate)}>Download declaration text</a>}</>}
        {kind === 'cheque' && <p className="registration-upload-help">CANCEL/CANCELLED accepted. Keep name, account no. and IFSC clear.</p>}
        {kind === 'address' && <p className="sr" id={`${id}-address-help`}>Choose the type, then upload your proof.</p>}
        {kind === 'authority' && <p className="registration-upload-help">{authorityProof}. Combine multiple pages into one PDF.</p>}
        {missingKinds.includes(kind) && <p id={`${id}-${kind}-missing`} className="registration-field-error" role="alert">Upload {SHORT_NAMES[kind].toLowerCase()}.</p>}
        {fileErrors[kind] && <p id={`${id}-${kind}-error`} className="field-error" role="alert">{fileErrors[kind]}</p>}
        {kind === 'gst' && attached && onRemoveGst && <button type="button" className="linkbtn registration-remove-gst" disabled={isBusy} onClick={onRemoveGst}>Remove GST certificate</button>}
      </div>
      {kind !== 'address' && uploadControl}
      {kind === 'declaration' && <div className="registration-identity-consent"><label className="reg-check-box"><input id="registration-identity-consent" type="checkbox" checked={identityAccepted} disabled={isBusy} aria-required="true" aria-invalid={identityError && !identityAccepted ? 'true' : undefined} aria-describedby={identityError && !identityAccepted ? 'registration-identity-error' : undefined} onChange={event=>onIdentityAcceptedChange?.(event.target.checked)} /><span className="reg-check-visual" aria-hidden="true" /><span>{APPLICANT_DECLARATION_TEXT}<span className="required-mark" aria-hidden="true"> *</span></span></label>{identityError && !identityAccepted && <p id="registration-identity-error" className="registration-field-error" role="alert">Confirm your role and the declaration to continue.</p>}</div>}
    </div>;
  };
  return <div className="registration-documents">
    <p className="registration-file-rules"><DocumentIcon /><span>PDF, JPG, PNG, WebP · Up to {maximumBytes / (1024 * 1024)} MB each</span></p>
    {onToggleGst && <div className="registration-gst-choice"><strong id={`${id}-gst-label`}>Do you have GST?</strong><div role="group" aria-labelledby={`${id}-gst-label`}>{[['Yes',true],['No',false]].map(([label,value])=><button key={label} type="button" className="btn small" aria-pressed={hasGst === value} disabled={!!uploading?.gst} onClick={()=>{if(hasGst !== value)onToggleGst();}}>{label}</button>)}</div></div>}
    <p className="registration-upload-count" role="status">{count} of {requiredKinds.length} required files uploaded</p>
    <div className="registration-upload-list">{documents.filter(([kind])=>kind !== 'gst' || hasGst).map(doc=>doc[0] === 'address' && hasGst ? <details key="address" className="registration-optional-proof" open={savedDocuments.some(item=>item.kind==='address') || undefined}><summary><span>Business address proof <span>(optional)</span></span><svg className="registration-disclosure-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></summary>{renderDocument(doc)}</details> : renderDocument(doc))}</div>
  </div>;
}
