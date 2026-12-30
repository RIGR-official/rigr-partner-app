import { ACTIVE_TECHNICIAN_STAGES } from './technicianTracking.js';
export const ACTIVE_TECHNICIAN_STATUSES = ACTIVE_TECHNICIAN_STAGES;
export const ACTIVE_OPERATOR_STATUSES = ['requested', 'matching'];

export const REQUEST_STATUS_LABELS = {
  requested: 'Requested',
  assigned: 'Technician assigned',
  visited: 'Technician visited',
  matching: 'Being matched',
  provided: 'Operator provided',
  declined: 'Declined',
  closed: 'Closed',
};
