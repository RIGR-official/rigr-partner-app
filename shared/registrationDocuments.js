export function requiredRegistrationDocuments(hasGstin) {
  return hasGstin ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
}
