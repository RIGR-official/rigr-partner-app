export const STAFF_VENDOR_DOCUMENT_LIMIT = 5 * 1024 * 1024;

export function requiredStaffVendorDocuments(hasGstin) {
  return hasGstin ? ['pan', 'gst', 'cheque'] : ['pan', 'cheque', 'address'];
}
