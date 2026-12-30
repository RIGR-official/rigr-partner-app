// Presentation only. Never used to authorize an approval or change a decision.
const labels = {
 pan_registry:'PAN name and GST legal name', applicant_pan:'Applicant name and PAN name',
 applicant_registry:'Applicant name and GST legal name', bank_business:'Bank holder and business name',
 bank_person_registry:'Bank holder and GST legal name', bank_person_pan:'Bank holder and PAN name',
 bank_title:'Bank account holder', gst:'GST registration', gst_lookup:'GST information source',
 gst_address:'GST address check', bank_holder:'Bank account holder', representative:'Applicant authority',
 name_evidence:'Name consistency', document_precheck:'Document checks', address_cross_document:'Address consistency',
 personal_id:'Applicant identity document', applicant_identity:'Applicant identity document',
 applicant_name:'Applicant name', applicant_role:'Applicant role', declaration:'Self-declaration',
 pan:'PAN check', panRead:'Additional PAN reading',
};
const documents={pan:'PAN document',gst:'GST certificate',cheque:'Bank proof',address:'Address proof',personal_id:'Applicant identity document',authority:'Signing authority proof',declaration:'Declaration document'};
const outcomes={
 exact:['Matches','good'],match:['Matches','good'],passed:['Passed','good'],readable:['Readable','good'],active:['Active','good'],
 mismatch:['Does not match','attention'],different:['Does not match','attention'],failed:['Needs correction','attention'],rejected:['Needs correction','attention'],
 unavailable:['Unavailable — review original','attention'],missing:['Information missing','attention'],
 not_required:['Not required','neutral'],not_requested:['Not requested','neutral'],requested:['Pending','neutral'],
 provider:['Registry provider','neutral'],cache:['Saved registry result','neutral'],
 sole_proprietor_title:['Business and proprietor account title','neutral'],
 self_declared:['Self-declared — check supporting documents','neutral'],proprietor_name_check:['Checked against proprietor details','neutral'],
 authority_confirmed:['Authority confirmed','good'],single_document:['One address source available','neutral'],
 second_read:['Additional reading available','neutral'],
};
export function ownerVerificationResults(report={}) {
 const entries=[...Object.entries(report.comparisons||{}),...Object.entries(report.checks||{}),...(report.panRead?[['panRead',report.panRead]]:[])];
 return entries.map(([key,value],index)=>{
  const label=labels[key] || (key.endsWith('_document') && documents[key.slice(0,-9)]) || 'Additional verification check';
  const [text,tone]=typeof value==='string' && Object.hasOwn(outcomes,value) ? outcomes[value] : ['Review required','attention'];
  return {id:key+'-'+index,label,text,tone};
 });
}
