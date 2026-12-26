export const APPLICANT_DECLARATION_VERSION = 'applicant-checkbox-v2';
export const APPLICANT_DECLARATION_TEXT = 'I confirm my role and authority to register this business, and that these details and documents are correct.';
export const APPLICANT_DOCUMENT_KINDS = ['personal_id'];
export const requiresApplicantIdentity = type => ['company', 'llp', 'partnership'].includes(type);
export const isApplicantDocument = kind => APPLICANT_DOCUMENT_KINDS.includes(kind);
export function applicantDeclarationContext(values, documents) {
 return {business_type:values.business_type,business_name:values.business_name.trim(),representative_name:values.representative_name.trim(),representative_role:values.representative_role,business_pan:values.pan.trim().toUpperCase(),gstin:values.gstin?.trim().toUpperCase()||null,documents:Object.fromEntries(documents.filter(d=>!['authority','declaration'].includes(d.kind)).sort((a,b)=>String(a.id).localeCompare(String(b.id))).map(d=>[d.id,{kind:d.kind,path:d.path}]))};
}
