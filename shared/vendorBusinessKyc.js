export const businessKyc = {
  proprietor: { label: 'Sole proprietorship', panCode: 'P', panLabel: 'Proprietor’s PAN', role: 'Proprietor', proof: 'Authorization from the proprietor' },
  company: { label: 'Private Limited or Limited company', panCode: 'C', panLabel: 'Company PAN', role: 'Director', proof: 'Board resolution or company authorization letter' },
  llp: { label: 'Limited Liability Partnership (LLP)', panCode: 'F', panLabel: 'LLP PAN', role: 'Designated partner', proof: 'LLP agreement or partner authorization' },
  partnership: { label: 'Partnership firm', panCode: 'F', panLabel: 'Firm PAN', role: 'Partner', proof: 'Partnership deed and any required authorization' },
};

// Temporarily paused pending the business-policy review.
export const SIGNING_AUTHORITY_REQUIRED = false;
export function requiresRepresentativeProof(type, role) {
  return SIGNING_AUTHORITY_REQUIRED && (type !== 'proprietor' || role !== 'principal');
}

export function checkBusinessKyc({ business_type, representative_role, representative_name, pan }) {
  const type = Object.hasOwn(businessKyc, business_type) ? businessKyc[business_type] : null;
  if (!type) return 'Select your business type.';
  if (!['principal', 'authorized'].includes(representative_role) ||
      typeof representative_name !== 'string' || !representative_name.trim() || representative_name.trim().length > 150) {
    return 'Enter the full name and role of the person applying.';
  }
  if (String(pan || '').trim().toUpperCase()[3] !== type.panCode) {
    return `Enter the ${type.panLabel} for the selected business type.`;
  }
  return '';
}

// Self-service registration accepts the principal role shown for each business.
// Keep the general KYC checker compatible with already-saved staff/legacy records.
export function checkRegistrationApplicant(values) {
  if (!Object.hasOwn(businessKyc, values.business_type)) return 'Select your business type.';
  if (values.representative_role !== 'principal') return 'Select your role in the business.';
  return checkBusinessKyc(values);
}
