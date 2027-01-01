import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { t } from '../../lib/i18n.js';

export function communityProfileOrigin(location) {
  return /^\/app\/community(?:\/|$)/.test(location.pathname) ||
    (location.pathname === '/admin' && new URLSearchParams(location.search).get('tab') === 'chat');
}

export default function VendorAuthorLink({ authorId, children, className = '', name }) {
  const { profile, mfa } = useAuth();
  const location = useLocation();
  if (!authorId || !['admin', 'super_admin'].includes(profile?.role) || !mfa?.aal2) return <span className={className}>{children}</span>;
  return <Link className={`vendor-author-link ${className}`} to={`/admin/vendors/${encodeURIComponent(authorId)}`}
    state={communityProfileOrigin(location) ? { vendorProfileBackground: location } : undefined}
    aria-label={t('View vendor profile') + (name || typeof children === 'string' ? ' · ' + (name || children) : '')} onClick={event => event.stopPropagation()}>
    {children}
  </Link>;
}
