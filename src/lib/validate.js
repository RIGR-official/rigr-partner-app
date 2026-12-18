// PAN and GSTIN checks. These catch typing errors and obvious fakes; the admin still verifies the documents.
export const normMobile = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
  return /^[6-9]\d{9}$/.test(ten) ? `91${ten}` : null;
};
export const PAN_TYPES = { P: 'Individual', C: 'Company', H: 'HUF', F: 'Firm', A: 'Association of persons', T: 'Trust', B: 'Body of individuals', L: 'Local authority', J: 'Artificial juridical person', G: 'Government' };
export const validPan = (v) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(String(v || '').toUpperCase()) && !!PAN_TYPES[String(v).toUpperCase()[3]];
const CS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function gstChecksum(g15) {
  let sum = 0;
  for (let i = 0; i < 14; i++) { const p = CS.indexOf(g15[i]) * (i % 2 === 0 ? 1 : 2); sum += Math.floor(p / 36) + (p % 36); }
  return CS[(36 - (sum % 36)) % 36];
}
export function validGstin(v, pan) {
  const g = String(v || '').replace(/\s/g, '').toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return 'GSTIN should be 15 characters, like 07ABCDE1234F1Z5.';
  if (gstChecksum(g) !== g[14]) return 'This GSTIN does not pass the check digit. Please re-check it.';
  if (pan && g.slice(2, 12) !== String(pan).replace(/\s/g, '').toUpperCase()) return 'The PAN inside the GSTIN does not match the PAN you entered.';
  return '';
}
