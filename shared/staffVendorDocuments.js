export const STAFF_VENDOR_DOCUMENT_LIMIT = 1024 * 1024;

export function requiredStaffVendorDocuments(hasGstCertificate) {
  return hasGstCertificate ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
}
