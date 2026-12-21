export const MAX_REGISTRATION_DOCUMENT_BYTES = 1024 * 1024;

export function requiredRegistrationDocuments(hasGstin) {
  return hasGstin ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
}
