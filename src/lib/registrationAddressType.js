const TYPES = new Set(['electricity_bill', 'rent_agreement', 'msme_certificate']);
const keyFor = ownerId => `rigr:registration:address-type:v1:${encodeURIComponent(ownerId)}`;
// A declaration for the current vendor's form, never verification evidence.
// Keep only the enum value, not document bytes, filenames or account details.
export function readAddressProofType(ownerId, storage) {
  if (!ownerId) return '';
  try { const value = (storage ?? window.localStorage).getItem(keyFor(ownerId)); return TYPES.has(value) ? value : ''; }
  catch { return ''; }
}
export function saveAddressProofType(ownerId, value, storage) {
  if (!ownerId || (value !== '' && !TYPES.has(value))) return;
  try { const target = storage ?? window.localStorage; if (value) target.setItem(keyFor(ownerId), value); else target.removeItem(keyFor(ownerId)); }
  catch { /* In-memory navigation still works if browser storage is blocked. */ }
}
