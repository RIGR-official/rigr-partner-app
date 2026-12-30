import { requiresApplicantIdentity } from './applicantIdentity.js';
export const MAX_REGISTRATION_DOCUMENT_MB = 5;
export const MAX_REGISTRATION_DOCUMENT_BYTES = MAX_REGISTRATION_DOCUMENT_MB * 1024 * 1024;

// The storage key never contains the user-supplied filename. Detect the actual
// format so unusual names or missing extensions still preview correctly.
export async function createRegistrationDocumentUpload(ownerId, kind, file) {
  if (typeof ownerId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(ownerId) ||
      !['pan', 'gst', 'cheque', 'address', 'authority', 'personal_id', 'declaration'].includes(kind)) {
    throw new Error('Could not identify the document owner or type.');
  }
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (start, end) => String.fromCharCode(...bytes.slice(start, end));
  let extension, contentType;
  if (ascii(0, 5) === '%PDF-') { extension = 'pdf'; contentType = 'application/pdf'; }
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) { extension = 'jpg'; contentType = 'image/jpeg'; }
  else if ([137,80,78,71,13,10,26,10].every((byte, index) => bytes[index] === byte)) { extension = 'png'; contentType = 'image/png'; }
  else if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') { extension = 'webp'; contentType = 'image/webp'; }
  else throw new Error('Upload a PDF, JPG, PNG or WebP document.');
  return { path: ownerId + '/' + kind + '-' + crypto.randomUUID() + '.' + extension, contentType };
}

export function requiredRegistrationDocuments(hasGstin, _authorityRequired = false, businessType) {
  const documents = hasGstin ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
  return requiresApplicantIdentity(businessType) ? [...documents, 'personal_id'] : documents;
}
