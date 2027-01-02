// Match the database's five-minute clock-skew allowance. The server remains
// authoritative; validate again on submit, even when the form has been open.
export function minimumLocalVisitStart(now = Date.now()) {
  // datetime-local defaults to minute precision. Round up so the earliest
  // selectable minute is still inside the server's clock-skew allowance.
  const date = new Date(Math.ceil((now - 5 * 60 * 1000) / 60000) * 60000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function validateTechnicianVisitWindow(start, end, now = Date.now()) {
  const first = start ? new Date(start).getTime() : NaN;
  const last = end ? new Date(end).getTime() : NaN;
  const errors = {};
  if (!Number.isFinite(first)) errors.start = 'Choose a valid visit start date and time.';
  else if (first < now - 5 * 60 * 1000) errors.start = 'The visit start is in the past. Choose a future date and time.';
  if (!Number.isFinite(last)) errors.end = 'Choose a valid visit end date and time.';
  else if (Number.isFinite(first) && last <= first) errors.end = 'The visit end must be after the start.';
  return errors;
}
