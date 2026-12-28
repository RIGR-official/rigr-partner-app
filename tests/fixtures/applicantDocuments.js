// Explicit valid applicant evidence for tests focused on the pre-existing business checks.
import { requiresApplicantIdentity } from '../../shared/applicantIdentity.js';
export function applicantFixture(profile){
 if(!requiresApplicantIdentity(profile.business_type))return {docs:[],rows:[]};
 const docs=['personal_id'].map(kind=>({id:kind,kind,path:'fixture/'+kind}));
 const rows=docs.map(doc=>({document_id:doc.id,source_path:doc.path,extracted:{document_type:'pan',readable:true,holder_name:profile.representative_name,individual_pan:true,visual_issues:[],uncertain_fields:[]}}));
 return {docs,rows};
}
