import {gstChecksum} from '../src/lib/validate.js';
import {mockProvenance} from './_documentVerificationConfig.js';
export function syntheticDocumentFixture(type='proprietor'){
 const pan={proprietor:'ZZZPZ1234Z',partnership:'ZZZFZ1234Z',llp:'ZZZFZ5678Z',company:'ZZZCZ1234Z'}[type],base='07'+pan+'1Z';
 return {status:'draft',business_type:type,representative_role:'principal',representative_name:'Aarav Synthetic Tester',business_name:{proprietor:'Synthetic QA Equipment',partnership:'Synthetic QA Partners',llp:'Synthetic QA Equipment LLP',company:'Synthetic QA Equipment Private Limited'}[type],pan,gstin:base+gstChecksum(base),address:'12 Synthetic Test Road, Delhi',pincode:'110001'};
}
export const mockDocumentProvider={
 async extract(c,_bytes,kind){
 const p=syntheticDocumentFixture(c.businessType),holder=p.business_type==='proprietor'?p.representative_name:p.business_name;
 const fields={pan:null,gstin:null,holder_name:null,business_name:null,account_number:null,ifsc:null,address:null,pincode:null,date_of_birth:null};
 const entries={
 pan:{document_type:'pan',pan:p.pan,holder_name:holder},
 gst:{document_type:'gst',gstin:p.gstin,holder_name:holder,business_name:p.business_name,address:p.address,pincode:p.pincode,gst_people_section:'present',gst_people_complete:true,gst_people:[{name:p.representative_name,designation:{proprietor:'Proprietor',partnership:'Partner',llp:'Designated Partner',company:'Director'}[p.business_type],section_gstin:p.gstin,source:'annexure_b',page:2,name_certain:true,designation_certain:true,gstin_certain:true}]},
 cheque:{document_type:'bank',holder_name:'FOR '+holder,account_number:'000099991234',ifsc:'TEST0001234',address:p.address,pincode:p.pincode,bank_marking:'cancelled'},
 address:{document_type:c.addressType,holder_name:holder,business_name:p.business_name,address:p.address,pincode:p.pincode},
 personal_id:{document_type:c.identityType,holder_name:p.representative_name,individual_pan:c.identityType==='pan',pan_category:c.identityType==='pan'?'individual':null,aadhaar_masked:c.identityType==='aadhaar'},
 authority:{document_type:'authorization',business_name:p.business_name,authority_granted:true,authority_basis:'authorization_letter',authorized_representatives:[p.representative_name],valid_until:null},
 declaration:{document_type:'authorization',holder_name:p.representative_name,business_name:p.business_name}};
 if(!entries[kind])throw Object.assign(Error('Unsupported simulated document type'),{status:400});
 let result={...fields,readable:true,uncertain_fields:[],visual_issues:[],...entries[kind]};
 if(c.documentKind===kind){
 if(c.scenario==='invalid_document')result={...result,document_type:'other',readable:false,visual_issues:['unreadable']};
 if(c.scenario==='name_mismatch')result={...result,holder_name:'Unrelated Synthetic Person',business_name:'Unrelated Synthetic Business',...(kind==='gst'?{gst_people:result.gst_people.map(p=>({...p,name:'Unrelated Synthetic Person'}))}:{})};
 if(c.scenario==='missing_fields')result={...result,holder_name:null,pan:null,gstin:null,ifsc:null,account_number:null,address:null};

 }
 return {...result,verification_provenance:mockProvenance(c)};
 },
 async gst(c,profile,options={}){const p=syntheticDocumentFixture(c.businessType),holder=p.business_type==='proprietor'?p.representative_name:p.business_name;return {status:'active',panMatched:profile.pan===p.pan,checkedAt:new Date().toISOString(),...(options.includeBusiness?{legalName:holder,tradeName:p.business_name,address:p.address,registrationDate:'2020-01-01'}:{}),verification_provenance:mockProvenance(c)};},
 async readPan(c){const p=syntheticDocumentFixture(c.businessType);return p.business_type==='proprietor'?p.representative_name:p.business_name;}
};
