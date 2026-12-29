import { normMobile } from './validate.js';

// Presentation only. Keep stored values, authentication and dial/WhatsApp targets unchanged.
export function formatPhoneNumber(value) {
  const original = String(value ?? '').trim();
  const normalized = normMobile(original);
  if (!normalized) return original;
  const national = normalized.slice(2);
  return '+91 ' + national.slice(0, 5) + ' ' + national.slice(5);
}

export function matchesPhoneSearch(value, query) {
  const text = String(query ?? '').trim();
  if (!/^[+\d\s().-]+$/.test(text)) return false;
  const digits = text.replace(/\D/g, '');
  return digits.length >= 3 && String(value ?? '').replace(/\D/g, '').includes(digits);
}
