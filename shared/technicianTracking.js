export const TECHNICIAN_STAGES = Object.freeze([
  ['requested', 'Requested'], ['assigned', 'Technician assigned'], ['scheduled', 'Visit scheduled'],
  ['on_site', 'On site'], ['awaiting_confirmation', 'Vendor confirmation'], ['closed', 'Closed'],
]);
export const ACTIVE_TECHNICIAN_STAGES = ['requested', 'assigned', 'scheduled', 'on_site', 'awaiting_confirmation'];
export const TECHNICIAN_OUTCOMES = { resolved: 'Resolved — awaiting confirmation', parts_required: 'Parts required', revisit: 'Another visit required', unable: 'Unable to repair', follow_up: 'Vendor needs more help' };
export const TECHNICIAN_LABELS = Object.fromEntries([...TECHNICIAN_STAGES, ['awaiting_confirmation', 'Awaiting vendor confirmation'], ['visited', 'Visit recorded (legacy)'], ['cancelled', 'Cancelled'], ['declined', 'Declined']]);
export const technicianActive = status => ACTIVE_TECHNICIAN_STAGES.includes(status);
export function technicianNextAction(request) {
  if (request.status === 'requested') return 'Assign a technician';
  if (request.status === 'assigned') return 'Schedule the visit';
  if (request.status === 'scheduled') return 'Record technician arrival';
  if (request.status === 'on_site') return request.work_outcome && request.work_outcome !== 'resolved' ? 'Arrange follow-up' : 'Record the work outcome';
  if (request.status === 'awaiting_confirmation') return 'Waiting for vendor confirmation';
  return 'View service history';
}
export function validateTechnicianAttachments(files) {
  if (files.length > 3) return 'Attach up to 3 files per update.';
  for (const file of files) {
    if (!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)) return 'Use JPG, PNG, WebP or PDF files.';
    if (!file.size || file.size > 5 * 1048576) return 'Each file must be non-empty and up to 5 MB.';
  }
  return '';
}
