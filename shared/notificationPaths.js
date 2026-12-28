export const ADMIN_NOTIFICATION_TABS = Object.freeze({
  admin_registration: 'owners',
  admin_machine: 'machines',
  admin_technician: 'tech',
  admin_operator: 'operator',
  admin_parking: 'parking',
});

export function notificationPath(kind, refId) {
  if (refId && ['reply', 'mention'].includes(kind)) return '/app/community/t/' + encodeURIComponent(refId);
  if (Object.hasOwn(ADMIN_NOTIFICATION_TABS, kind)) return '/admin?tab=' + ADMIN_NOTIFICATION_TABS[kind];
  if (kind?.startsWith('request_')) return '/app/parking/requests';
  if (kind === 'registration_correction') return '/register';
  if (kind === 'order_update') return '/app/orders';
  if (kind === 'machine_update' || (kind === 'status' && refId)) return '/app/equipment';
  return '/app/me';
}
