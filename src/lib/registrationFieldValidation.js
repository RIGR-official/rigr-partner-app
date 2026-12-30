import { businessKyc } from '../../shared/vendorBusinessKyc.js';
import { normMobile, validPan, validGstin } from './validate.js';
export function registrationFieldErrors(values, { consentRequired=false, consent=false, requireVerification=false, verified=false, sent=false, code='' }={}) {
 const errors={};const type=Object.hasOwn(businessKyc,values.business_type)?businessKyc[values.business_type]:null;
 if(!values.business_name?.trim())errors.business_name='Enter your business name.';
 if(!type)errors.business_type='Select your business type.';
 if(values.representative_role!=='principal')errors.representative_role='Select your role in the business.';
 if(!['india','states'].includes(values.service_area_scope))errors.service_area_scope='Select where your business operates.';
 else if(values.service_area_scope==='states'&&!values.service_area_states?.length)errors.service_area_states='Select at least one state or union territory.';
 if(!values.representative_name?.trim())errors.representative_name='Enter the applicant’s full name.';
 else if(values.representative_name.trim().length>150)errors.representative_name='Use 150 characters or fewer.';
 if(!validPan(values.pan?.trim()))errors.pan='Enter a valid 10-character PAN.';
 else if(type&&values.pan.trim().toUpperCase()[3]!==type.panCode)errors.pan=`Enter the ${type.panLabel} for this business.`;
 if(values.gstin?.trim()){const error=validGstin(values.gstin,values.pan);if(error)errors.gstin=error.includes('does not match')?'GSTIN must contain the PAN entered above.':'Enter a valid 15-character GSTIN.';}
 if(!normMobile(values.mobile))errors.mobile='Enter a valid 10-digit mobile number.';
 else if(requireVerification&&!verified)errors.mobile='Verify this number with WhatsApp OTP.';
 if(values.email?.trim()&&!/^\S+@\S+\.\S+$/.test(values.email.trim()))errors.email='Enter a valid email or leave it blank.';
 if(sent&&!verified&&!/^\d{6}$/.test(code))errors.code='Enter the 6-digit WhatsApp OTP.';
 if(consentRequired&&!consent)errors.consent='Agree to the privacy policy and usage terms.';
 return errors;
}
