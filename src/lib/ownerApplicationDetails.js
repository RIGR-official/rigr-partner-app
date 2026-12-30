import { businessKyc } from '../../shared/vendorBusinessKyc.js';
import { formatPhoneNumber } from './phoneDisplay.js';

export function ownerApplicationDetails(profile) {
  const type = Object.hasOwn(businessKyc, profile.business_type) ? businessKyc[profile.business_type] : null;
  const value = input => input === null || input === undefined ? '' : String(input).trim();
  const mobile = formatPhoneNumber(profile.mobile), contact = formatPhoneNumber(profile.contact_mobile);
  const role = profile.representative_role === 'principal' ? type?.role || 'Principal applicant'
    : profile.representative_role === 'authorized' ? 'Authorized representative' : value(profile.representative_role);
  return {
    businessType: type?.label || value(profile.business_type),
    panLabel: type?.panLabel || 'Business PAN',
    pan: value(profile.pan),
    gstin: value(profile.gstin),
    applicantName: value(profile.representative_name),
    city: value(profile.city),
    applicantRole: role,
    mobile: mobile || contact,
    mobileLabel: mobile ? 'Registered mobile' : 'Contact mobile',
    additionalContact: mobile && contact && mobile !== contact ? contact : '',
    email: value(profile.email),
    whatsapp: profile.digest_opt_in === true ? 'Enabled' : profile.digest_opt_in === false ? 'Disabled' : 'Preference not recorded',
    language: profile.lang === 'hi' ? 'Hindi' : profile.lang === 'en' ? 'English' : 'Language not recorded',
  };
}
