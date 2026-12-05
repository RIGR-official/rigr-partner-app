export function availabilityAction(machine) {
  if (machine.status !== 'live') return 'awaiting-approval';
  if (machine.disabled_by_admin) return 'blocked';
  if (machine.disabled_by_owner) return 'edit';
  return 'toggle';
}

// Local preview counterpart of the database availability trigger.
export function guardAvailability(old, next, isAdmin = false) {
  if (!isAdmin && !!next.disabled_by_admin !== !!old?.disabled_by_admin) {
    throw new Error('Only RIGR can change an administrative disable.');
  }
  if (!isAdmin && old?.disabled_by_admin && (next.available || !!next.disabled_by_owner !== !!old.disabled_by_owner)) {
    throw new Error('This machine is disabled by RIGR. Please contact RIGR support.');
  }
  return { ...next, available: next.disabled_by_admin || next.disabled_by_owner ? false : next.available };
}
