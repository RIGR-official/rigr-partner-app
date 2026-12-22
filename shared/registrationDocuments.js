export const MAX_REGISTRATION_DOCUMENT_BYTES = 1024 * 1024;

export function requiredRegistrationDocuments(hasGstin, requiresAuthority = false) {
  const documents = hasGstin ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
  if (requiresAuthority) documents.push('authority');
  return documents;
}
