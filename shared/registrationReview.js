import { MAX_REGISTRATION_DOCUMENT_MB } from './registrationDocuments.js';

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
// Presentation-only correction links. Unknown and staff-written reasons stay intact.
const applicantSource = /personal ID|personal PAN|masked Aadhaar|personal document|applicant[’']s (?:PAN|ID)/i;
const applicantFollowups = new Set([
 'Upload a smaller document.', 'Upload PDF, JPG, PNG or WebP.',
 'Upload a clear complete document.', 'Upload a clear complete copy.',
 'Upload a clearer copy.', 'Check the applicant name and personal document.',
 'Upload your own personal PAN or masked Aadhaar.', 'Upload a clearer personal ID.',
]);
function applicantCorrectionPoint(source) {
 if (/marked as a sample/i.test(source)) return {key:'sample',text:'Upload an actual document; samples aren’t accepted.'};
 if (/^Upload (?:a personal PAN or masked Aadhaar as the personal ID|the applicant[’']s PAN or masked Aadhaar)\.$/i.test(source)) return {key:'wrong_type',text:'Upload the applicant’s PAN or masked Aadhaar.'};
 if (/exceeds (?:1|5) MB/i.test(source)) return {key:'file_size',text:`Choose a file up to ${MAX_REGISTRATION_DOCUMENT_MB} MB.`};
 if (/unsupported file format/i.test(source)) return {key:'format',text:'Use PDF, JPG, PNG or WebP.'};
 if (/missing or unrelated pages/i.test(source)) return {key:'pages',text:'Upload all relevant pages in one file.'};
 if (/covered or cut-off/i.test(source)) return {key:'covered',text:'Keep the whole document and required details visible.'};
 if (/signs of altered details/i.test(source)) return {key:'altered',text:'Upload an unaltered copy.'};
 if (/name.*could not be read|holder name.*(?:unreadable|uncertain)/i.test(source)) return {key:'name_unclear',text:'The name is unclear. Upload a clearer copy.'};
 if (/name.*differs.*applicant name/i.test(source)) return {key:'name_mismatch',text:'The document name differs from the applicant’s name.'};
 if (/shows a business PAN/i.test(source)) return {key:'business_pan',text:'Upload the applicant’s personal PAN, not the business PAN.'};
 if (/could not confidently read.*PAN/i.test(source)) return {key:'pan_unclear',text:'PAN details are unclear. Upload a clearer copy.'};
 if (/first eight|last four|unmasked/i.test(source)) return {key:'mask',text:'Hide the first eight Aadhaar digits; keep the last four visible.'};
 if (/could not be read|is unreadable/i.test(source)) return {key:'unreadable',text:'Upload a clear, complete copy.'};
 return {key:source,text:source};
}
const gstApplicantSource=/GST Annexure B|GST certificate person details|GST certificate including Annexure B|Upload Annexure B|GST shows the applicant as an authorized signatory/i;
const gstApplicantFollowups=new Set(['Retry the GST document check.','Upload clearer pages.','Check the applicant details or upload the matching certificate.','Upload a clear designation entry.','Check the role and certificate.','Upload a clear matching certificate.','Upload pages from the same certificate.']);
function gstApplicantPoint(source){
 if(/not been read/i.test(source))return 'Retry reading the GST certificate.';
 if(/authorized signatory|Upload Annexure B confirming/i.test(source))return 'Annexure B must confirm the selected Partner or Director role.';
 if(/conflicting designations/i.test(source))return 'Upload clear, consistent applicant entries in Annexure B.';
 if(/GSTIN/i.test(source))return 'Annexure B must show the same GSTIN as the certificate.';
 if(/name was not found/i.test(source))return 'The applicant’s name was not found in Annexure B.';
 if(/full name against/i.test(source))return 'Check the applicant’s full name against Annexure B.';
 if(/designation.*differs/i.test(source))return 'The listed designation differs from the selected role.';
 if(/not clearly confirm/i.test(source))return 'Upload a clear entry showing the applicant’s designation.';
 if(/names and designations.*unclear/i.test(source))return 'Upload clearer Annexure B pages.';
 if(/including Annexure B/i.test(source))return 'Include Annexure B with the applicant’s name and designation.';
 return source;
}
export function registrationCorrectionItems(profile) {
 if (canRequestNameReview(profile)) return [{title:'Name checks',text:correctionText(profile),action:'Review application',step:4}];
 const text=correctionText(profile);
 if(profile?.rejection_source!=='ai')return [{title:'Review requested',text,action:'Review documents',step:2}];
 const sentences=[...new Set(text.split(/(?<=[.!?])\s+(?=[A-Z])/u).map(value=>value.trim()).filter(Boolean))];
 const items=[];let applicantItem=null;let followingApplicant=false;const applicantPoints=[];let gstItem=null,followingGst=false;
 for(const source of sentences){
  if(followingGst&&gstApplicantFollowups.has(source))continue;
  if(gstApplicantSource.test(source)){
   followingGst=true;followingApplicant=false;
   if(!gstItem){gstItem={title:'GST certificate',text:'',points:[],action:'Fix GST pages',ariaLabel:'Fix GST applicant details',step:2,document:'gst'};items.push(gstItem);}
   const point=gstApplicantPoint(source);if(!gstItem.points.includes(point))gstItem.points.push(point);continue;
  }
  followingGst=false;
  if(followingApplicant&&applicantFollowups.has(source))continue;
  if(applicantSource.test(source)){
   followingApplicant=true;
   if(!applicantItem){applicantItem={title:'Applicant’s PAN or masked Aadhaar',text:'',points:[],action:'Fix upload',ariaLabel:'Fix applicant PAN or Aadhaar',step:2,document:'personal_id'};items.push(applicantItem);}
   const point=applicantCorrectionPoint(source);if(!applicantPoints.some(item=>item.key===point.key))applicantPoints.push(point);
   continue;
  }
  followingApplicant=false;
  if(source==='The PAN on the uploaded card differs from the PAN entered.'){items.push({title:'PAN number',text:'Check the number against your PAN card.',action:'Fix PAN',step:1,field:'pan'});continue;}
  if(source==='The GSTIN on the certificate differs from the GSTIN entered.'){items.push({title:'GST number',text:'Check the number against your GST certificate.',action:'Fix GSTIN',step:1,field:'gstin'});continue;}
  if(/^(Check the applicant’s full name against the proprietor’s PAN card|The applicant name differs from (?:the proprietor’s PAN name|the PAN holder name))\./.test(source)){items.push({title:'Applicant name',text:source.startsWith('Check')?'Check the name against the proprietor’s PAN.':source,action:'Fix name',step:1,field:'representative-name'});continue;}
  if(/self-declaration|signed declaration/i.test(source)){items.push({title:'Self-declaration',text:'Confirm your role using the declaration checkbox.',action:'Confirm declaration',step:2,control:'registration-identity-consent'});continue;}
  const kind=/address proof/i.test(source)?'address':/bank proof|bank document|account holder|bank account|cheques? marked|IFSC/i.test(source)?'cheque':/GST certificate/i.test(source)?'gst':/PAN card/i.test(source)?'pan':null;
  if(kind==='address'&&/^The address proof upload looks like a bank document\.$/.test(source)){items.push({title:'Address proof',text:'Replace the bank document with address proof.',action:'Replace proof',step:2,document:kind});continue;}
  if(kind&&/^The (?:address proof|bank proof|GST certificate|PAN card) has covered or cut-off information\.$/.test(source)){items.push({title:'Document readability',text:'Show the full document with no covered edges.',action:'Upload clearer proof',step:2,document:kind});continue;}
  items.push({title:kind==='address'?'Address proof':kind==='cheque'?'Bank proof':kind==='gst'?'GST certificate':kind==='pan'?'PAN card':'Application details',text:source,action:kind?'Review document':'Review details',step:kind?2:1,...(kind?{document:kind}:{field:'business'})});
 }
 if(applicantItem){
  const rootProblem=applicantPoints.some(p=>['sample','wrong_type'].includes(p.key));
  const secondary=new Set(['unreadable','name_unclear','name_mismatch','pan_unclear']);
  let points=applicantPoints.filter(p=>!rootProblem||!secondary.has(p.key));
  if(points.some(p=>p.key==='sample')&&points.some(p=>p.key==='wrong_type'))points=[{key:'document',text:'Upload an actual PAN or masked Aadhaar; samples aren’t accepted.'},...points.filter(p=>!['sample','wrong_type'].includes(p.key))];
  applicantItem.points=points.map(point=>point.text);applicantItem.text=applicantItem.points.join(' ');
 }
 if(gstItem)gstItem.text=gstItem.points.join(' ');
 return items;
}
