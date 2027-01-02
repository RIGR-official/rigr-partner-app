import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeApplicantExtraction, checkApplicantDocuments } from '../server/_applicantIdentity.js';
import { checkVendorRegistration } from '../server/_vendorVerification.js';
import { requiredRegistrationDocuments, createRegistrationDocumentUpload } from '../shared/registrationDocuments.js';
import { applicantFixture, gstPeopleFixture } from './fixtures/applicantDocuments.js';
import { applicantDeclarationContext, APPLICANT_DECLARATION_VERSION } from '../shared/applicantIdentity.js';
import { gstChecksum } from '../src/lib/validate.js';
const profile={business_type:'company',business_name:'Example Services',representative_name:'Test Applicant',representative_role:'principal',pan:'AAACR5055K',gstin:'',status:'draft'};
test('personal number minimisation, personal PAN category and masked Aadhaar',()=>{
 const raw={document_type:'pan',readable:true,holder_name:'Test Applicant',pan:'AAAPR5055K',aadhaar_masked:false,uncertain_fields:[],visual_issues:[]};
 const extracted=normalizeApplicantExtraction(raw,'personal_id');assert.equal(extracted.individual_pan,true);assert.equal(JSON.stringify(extracted).includes(raw.pan),false);assert.equal(Object.hasOwn(extracted,'pan'),false);
 assert.equal(normalizeApplicantExtraction({...raw,pan:'AAACR5055K'},'personal_id').individual_pan,false);
 assert.equal(normalizeApplicantExtraction({...raw,uncertain_fields:['pan']},'personal_id').individual_pan,false);
 assert.equal(normalizeApplicantExtraction({...raw,document_type:'aadhaar',pan:null,aadhaar_masked:true},'personal_id').aadhaar_masked,true);
 assert.throws(()=>normalizeApplicantExtraction({...raw,visual_issues:['invented']},'personal_id'));
});
test('new proof kinds use account/type/unique storage paths without source filenames',async()=>{
 for(const kind of ['personal_id']){const file=new File(['%PDF-1.7 test'],'any private name.pdf');const result=await createRegistrationDocumentUpload('account',kind,file);assert.match(result.path,new RegExp('^account/'+kind+'-[0-9a-f-]+[.]pdf$'));assert.equal(result.path.includes('private'),false);}
});
test('sole proprietor remains unchanged; entities need applicant ID and the declaration checkbox',()=>{
 assert.deepEqual(requiredRegistrationDocuments(true,false,'proprietor'),['pan','gst','cheque']);
 for(const type of ['company','llp','partnership'])assert.deepEqual(requiredRegistrationDocuments(false,false,type),['pan','cheque','address','personal_id']);
 assert.equal(checkApplicantDocuments({...profile,business_type:'proprietor'},[],[],false).decision,'pass');
 const e=applicantFixture(profile);assert.equal(checkApplicantDocuments(profile,e.docs,e.rows,false).decision,'incomplete');
 assert.equal(checkApplicantDocuments(profile,e.docs.slice(0,0),e.rows,true).decision,'incomplete');
 assert.equal(checkApplicantDocuments(profile,[...e.docs,e.docs[0]],e.rows,true).decision,'incomplete');
 assert.equal(checkApplicantDocuments(profile,e.docs,[],true).decision,'document_checks_unavailable');
});
test('applicant ID rejects wrong person, business PAN, uncertain readings and unmasked Aadhaar',()=>{
 const e=applicantFixture(profile);
 const cases=[['personal_id',{holder_name:'Other Person'}],['personal_id',{individual_pan:false}],['personal_id',{holder_name:null,uncertain_fields:['holder_name']}],['personal_id',{document_type:'aadhaar',aadhaar_masked:false}],['personal_id',{document_type:'gst'}]];
 for(const [kind,patch] of cases){const rows=e.rows.map(r=>r.document_id===kind?{...r,extracted:{...r.extracted,...patch}}:r);assert.equal(checkApplicantDocuments(profile,e.docs,rows,true).decision,'reject',JSON.stringify(patch));}
 for(const name of ['Mr Test Applicant','Applicant Test']){const rows=e.rows.map(r=>({...r,extracted:{...r.extracted,holder_name:name}}));assert.equal(checkApplicantDocuments(profile,e.docs,rows,true).decision,'pass');}
});
for(const type of ['company','llp','partnership'])for(const gst of [true,false])for(const idType of ['pan','aadhaar'])test(type+' '+(gst?'GST':'non-GST')+' '+idType+' complete identity permits normal business checks',async()=>{
 const pan=type==='company'?'AAACR5055K':'AAAFR5055K',base='07'+pan+'1Z',gstin=base+gstChecksum(base);
 const p={...profile,business_type:type,pan,gstin:gst?gstin:''};const e=applicantFixture(p);
 if(idType==='aadhaar')Object.assign(e.rows[0].extracted,{document_type:'aadhaar',aadhaar_masked:true,individual_pan:false});
 const fields={pan:{document_type:'pan',holder_name:p.business_name,pan},gst:{document_type:'gst',holder_name:p.business_name,gstin,...gstPeopleFixture(p,gstin)},cheque:{document_type:'bank',holder_name:p.business_name,account_number:'0012345678',ifsc:'TEST0001234'},address:{document_type:'electricity_bill',holder_name:p.business_name,address:'12 Example Road'}};
 const docs=['pan','cheque',gst?'gst':'address'].map(kind=>({id:kind,kind,path:'fixture/'+kind})).concat(e.docs);
 const rows=docs.filter(d=>fields[d.kind]).map(d=>({document_id:d.id,source_path:d.path,extracted:{readable:true,visual_issues:[],uncertain_fields:[],...fields[d.kind]}})).concat(e.rows);
 let calls=0;const options={identityDeclaration:true,gstLookup:async()=>{calls++;return{status:'active',legalName:p.business_name,tradeName:p.business_name};}};
 const good=await checkVendorRegistration(p,docs,rows,options);assert.equal(good.decision,'approve',JSON.stringify(good));assert.equal(good.report.checks.personal_id_document,'readable');assert.equal(good.report.applicantIdentityPolicy,APPLICANT_DECLARATION_VERSION);assert.equal(calls,gst?1:0);
 calls=0;const bad=rows.map(r=>r.document_id==='personal_id'?{...r,extracted:{...r.extracted,holder_name:'Other Person'}}:r);
 assert.equal((await checkVendorRegistration(p,docs,bad,options)).decision,'reject');assert.equal(calls,0,'Personal ID failure must not spend GST API credits');
 assert.equal((await checkVendorRegistration({...p,status:'rejected'},docs,bad,options)).decision,'manual','Correction resubmissions route to staff rather than automatic approval');
 assert.equal((await checkVendorRegistration({...p,status:'rejected'},docs,rows,options)).decision,'manual');
});
test('declaration context includes the current business and all uploaded evidence',()=>{
 const e=applicantFixture(profile),a=applicantDeclarationContext(profile,e.docs);
 assert.notDeepEqual(a,applicantDeclarationContext({...profile,representative_name:'New Applicant'},e.docs));
 assert.notDeepEqual(a,applicantDeclarationContext(profile,[...e.docs,{id:'bank',kind:'cheque',path:'new-path'}]));
});

test('retired signed declaration files are optional and excluded from checkbox binding',()=>{
 const e=applicantFixture(profile);const old={id:'old-declaration',kind:'declaration',path:'old/file.pdf'};
 assert.equal(checkApplicantDocuments(profile,[...e.docs,old],e.rows,true).decision,'pass');
 assert.deepEqual(applicantDeclarationContext(profile,e.docs),applicantDeclarationContext(profile,[...e.docs,old]));
});
