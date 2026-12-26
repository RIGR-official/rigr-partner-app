const legacyPair = 'The applicant name differs from the proprietor’s PAN name. The PAN holder name differs from the GST legal name.';
const legacyTriple = legacyPair + ' The bank account holder name differs from the PAN holder and business names.';

export function canRequestNameReview(profile) {
  return profile?.status === 'rejected' && profile.rejection_source === 'ai' && !profile.reviewed_by &&
    profile.business_type === 'proprietor' && profile.representative_role === 'principal' &&
    [legacyPair, legacyTriple].includes(profile.reject_reason);
}

function correctionText(profile) {
  const reason = profile.reject_reason || 'Review your details and submit your corrections.';
  if (profile.rejection_source !== 'ai') return reason;
  if (canRequestNameReview(profile)) return 'We could not reconcile the names on your documents. You can request staff review from the final step.';
  return reason
    .replace('The bank proof has visible signs of alteration.', 'Cheques marked CANCEL or CANCELLED are accepted. If the printed details are unchanged, attach the original bank proof again and submit it for staff review.')
    .replace('The applicant name differs from the proprietor’s PAN name.', 'Check the applicant’s full name against the proprietor’s PAN card.')
    .replace('The PAN holder name differs from the GST legal name.', 'Check that the PAN card and GST certificate identify the same person or business.')
    .replace('The bank account holder name differs from the PAN holder and business names.', 'Provide bank proof showing the account holder and their link to this business.')
    .replace('The account holder name on the bank proof is unreadable, missing or uncertain.', 'Upload a clearer bank document showing the account holder’s name.')
    .replace('The holder name on the PAN card is unreadable, missing or uncertain.', 'Upload a clear PAN card showing the full holder name.');
}

export function registrationNotice(profile, retry, fresh = false) {
  if (profile?.status === 'rejected') {
    const date = profile.reviewed_at ? new Date(profile.reviewed_at).toLocaleDateString('en-IN') : '';
    return { title: fresh ? 'Changes needed' : 'Previous decision' + (date ? ' · ' + date : ''), text: correctionText(profile) };
  }
  if (profile?.status !== 'draft' || !retry) return null;
  if (retry.attempts >= 4) return { title: 'Automatic checks stopped', text: 'Your application is saved. Retry from the review step or contact support.' };
  return { title: 'Verification pending', text: 'Your application is saved. We’ll retry automatically. You can also retry from the review step.' };
}


const reviewMessages = {
  PAN_NAME_CONFLICT: 'The name read from your PAN needs to be checked against your other documents.',
  REGISTRY_NAME_CONFLICT: 'The PAN name and GST legal name need to be checked by our team.',
  CERTIFICATE_NAME_CONFLICT: 'The GST certificate name and registry name need to be checked by our team.',
  APPLICANT_NAME_VARIATION: 'Your applicant name and PAN name need to be checked by our team.',
  BANK_TITLE_AMBIGUOUS: 'The bank account title needs to be checked against the owner and business names.',
  BANK_ACCOUNT_UNCERTAIN: 'We could not confidently read every account-number digit. Our team will check the bank proof.',
  AUTHORITY_REVIEW: 'Our team needs to verify the applicant’s authority to act for the business.',
  NON_GST_REVIEW: 'Our team needs to review the business and address proof for this non-GST registration.',
  ADDRESS_REVIEW: 'Your GST address check is awaiting review.',
  APPLICANT_IDENTITY_REVIEW: 'Our team will review the applicant’s ID and declared role.',
  RESUBMISSION: 'Your corrected application needs staff review before approval.',
  LEGACY_NAME_REVIEW: 'Your earlier name-related decision has been sent to staff for review.',
};
export function publicReviewReasons(report) {
  const reasons = (report?.reasonCodes || []).map(code => reviewMessages[code]).filter(Boolean);
  return [...new Set(reasons.length ? reasons : ['Our team needs to review your documents before approval.'])];
}
// Presentation-only correction links. Unrecognised reasons remain visible verbatim.
export function registrationCorrectionItems(profile) {
  if (canRequestNameReview(profile)) return [{ title: 'Name checks', text: correctionText(profile), action: 'Review application', step: 4 }];
  const text = correctionText(profile);
  if (profile?.rejection_source !== 'ai') return [{ title: 'Review requested', text, action: 'Review documents', step: 2 }];
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/u);
  return [...new Set(sentences.map(value => value.trim()).filter(Boolean))].map(source => {
    if (source === 'The PAN on the uploaded card differs from the PAN entered.') return { title: 'PAN number', text: 'Check the number against your PAN card.', action: 'Fix PAN', step: 1, field: 'pan' };
    if (source === 'The GSTIN on the certificate differs from the GSTIN entered.') return { title: 'GST number', text: 'Check the number against your GST certificate.', action: 'Fix GSTIN', step: 1, field: 'gstin' };
    if (/^(Check the applicant’s full name against the proprietor’s PAN card|The applicant name differs from (?:the proprietor’s PAN name|the PAN holder name))\./.test(source)) return { title: 'Applicant name', text: source.startsWith('Check') ? 'Check the name against the proprietor’s PAN.' : source, action: 'Fix name', step: 1, field: 'representative-name' };
    if (/personal ID|personal PAN|masked Aadhaar|personal document/i.test(source)) return {title:'Personal ID',text:source,action:'Review document',step:2,document:'personal_id'};
    if (/self-declaration|signed declaration/i.test(source)) return {title:'Self-declaration',text:'Confirm your role using the declaration checkbox.',action:'Confirm declaration',step:2,control:'registration-identity-consent'};
    const kind = /address proof/i.test(source) ? 'address' : /bank proof|bank document|account holder|bank account|cheques? marked|IFSC/i.test(source) ? 'cheque' : /GST certificate/i.test(source) ? 'gst' : /PAN card/i.test(source) ? 'pan' : null;
    if (kind === 'address' && /^The address proof upload looks like a bank document\.$/.test(source)) return { title: 'Address proof', text: 'Replace the bank document with address proof.', action: 'Replace proof', step: 2, document: kind };
    if (kind && /^The (?:address proof|bank proof|GST certificate|PAN card) has covered or cut-off information\.$/.test(source)) return { title: 'Document readability', text: 'Show the full document with no covered edges.', action: 'Upload clearer proof', step: 2, document: kind };
    return { title: kind === 'address' ? 'Address proof' : kind === 'cheque' ? 'Bank proof' : kind === 'gst' ? 'GST certificate' : kind === 'pan' ? 'PAN card' : 'Application details', text: source, action: kind ? 'Review document' : 'Review details', step: kind ? 2 : 1, ...(kind ? { document: kind } : { field: 'business' }) };
  });
}
