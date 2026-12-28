const assetNames = {
  access: 'secure-device',
  company: 'workshop',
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
  return <img className={`feature-icon${compact ? ' feature-icon--compact' : ''}`}
    src={`/icons/industrial/${assetNames[name]}.webp`} alt="" aria-hidden="true"
    width="128" height="128" decoding="async" loading={lazy ? 'lazy' : undefined} />;
}
