export function localDateValue(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function insuranceExpiryError(value, now = new Date()) {
  if (!value) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : null;
  if (!date || Number.isNaN(date.getTime()) || localDateValue(date) !== value) {
    return 'Enter a valid insurance expiry date.';
  }
  return value < localDateValue(now) ? 'Insurance expiry must be today or a future date.' : '';
}
