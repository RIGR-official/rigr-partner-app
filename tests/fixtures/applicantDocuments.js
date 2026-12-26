// Explicit valid applicant evidence for tests focused on the pre-existing business checks.
import { requiresApplicantIdentity } from '../../shared/applicantIdentity.js';
export function applicantFixture(profile){
 if(!requiresApplicantIdentity(profile.business_type))return {docs:[],rows:[]};
 const docs=['personal_id','declaration'].map(kind=>({id:kind,kind,path:'fixture/'+kind}));
 const rows=docs.map(doc=>({document_id:doc.id,source_path:doc.path,extracted:{document_type:doc.kind==='personal_id'?'pan':'self_declaration',readable:true,holder_name:profile.representative_name,individual_pan:true,business_name:profile.business_name,declared_role:{company:'director',llp:'designated_partner',partnership:'partner'}[profile.business_type],signed:true,declaration_confirmed:true,visual_issues:[],uncertain_fields:[]}}));
 return {docs,rows};
}
