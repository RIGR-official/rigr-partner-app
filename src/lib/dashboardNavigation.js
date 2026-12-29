// A navigation hint only. Destination pages retain authentication, approval,
// role and MFA guards; a dashboard link never grants access.
const ADMIN_QUEUE_ROLES = new Set(['super_admin', 'admin', 'kyc', 'moderator']);

export function getDashboardDestination({ session, profile, loading = false, recovering = false }) {
  if (loading || recovering || !session?.user?.id || profile?.id !== session.user.id) return null;
  if (profile.status === 'draft' || profile.status === 'rejected') return '/register';
  if (profile.status !== 'approved') return '/app/status';
  // Experts keep their existing equipment/community workspace; they do not
  // have a queue in Admin and must not be sent to an inaccessible screen.
  return ADMIN_QUEUE_ROLES.has(profile.role) ? '/admin' : '/app/equipment';
}
