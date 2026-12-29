const assetNames = {
  access: 'secure-device',
  community: 'radios',
  equipment: 'excavator',
  identity: 'identity-badge',
  language: 'language-plates',
  location: 'map-pin',
  notice: 'notification-bell',
  person: 'account-person',
  operator: 'machine-operator',
  ownership: 'clipboard',
  parking: 'parking-bay',
  payment: 'cashbox',
  service: 'service-kit',
};

export default function FeatureIcon({ name, compact = false, lazy = false }) {
  const className = `feature-icon${compact ? ' feature-icon--compact' : ''}`;
  if (name === 'business' || name === 'company') {
    return <svg className={className} viewBox="0 0 24 24" width="128" height="128"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false">
      <path d="M3 21h18M5 21V6l9-3v18M14 10h5v11" />
      <path d="M8 8h2M8 12h2M8 16h2M16.5 13h.01M16.5 16h.01" />
      <path d="M8 21v-2h3v2" stroke="#F47920" />
    </svg>;
  }
  return <img className={className}
    src={`/icons/industrial/${assetNames[name]}.webp`} alt="" aria-hidden="true"
    width="128" height="128" decoding="async" loading={lazy ? 'lazy' : undefined} />;
}
