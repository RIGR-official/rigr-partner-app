import test from 'node:test';import assert from 'node:assert/strict';
import {checkGstApplicant,normalizeGstPeople} from '../server/_gstApplicant.js';
import {checkVendorRegistration} from '../server/_vendorVerification.js';
import {applicantFixture,gstPeopleFixture} from './fixtures/applicantDocuments.js';
import {gstChecksum} from '../src/lib/validate.js';
const profile={business_type:'company',business_name:'Example Services',representative_name:'Test Applicant',representative_role:'principal',pan:'AAACR5055K',status:'draft'};
const base='07'+profile.pan+'1Z',gstin=base+gstChecksum(base),personal={holder_name:profile.representative_name};
const certificate=(p=profile)=>({document_type:'gst',gstin,readable:true,visual_issues:[],uncertain_fields:[],...gstPeopleFixture(p,gstin)});
test('GST list preserves name/designation association and finds an applicant beyond the first entry',()=>{
 const c=certificate();c.gst_people.unshift({...c.gst_people[0],name:'Other Director'});const result=checkGstApplicant(profile,c,personal);assert.equal(result.matched,true);assert.equal(result.page,3);
});
for(const name of ['TEST APPLICANT','Mr Test Applicant','Applicant Test'])test('GST person normalization accepts '+name,()=>{
 const c=certificate();c.gst_people[0].name=name;assert.equal(checkGstApplicant(profile,c,personal).matched,true);
});
for(const designation of ['Director','Managing Director','Whole-time Director','Independent Director','Director & Authorized Signatory','ManagingDirector','WholeTimeDirector'])test('explicit company designation '+designation+' remains compatible',()=>{
 const c=certificate();c.gst_people[0].designation=designation;assert.equal(checkGstApplicant(profile,c,personal).matched,true);
});
for(const designation of ['Authorized Signatory','Promoter','Former Director','Assistant Director','Not a Director','Partner','Former / Director','Assistant to / Director'])test('does not infer Director from '+designation,()=>{
 const c=certificate();c.gst_people[0].designation=designation;assert.equal(checkGstApplicant(profile,c,personal).matched,false);
});
test('LLP Designated Partner is explicit, while ordinary Partner does not prove that designation',()=>{
 const p={...profile,business_type:'llp'};const c=certificate(p);assert.equal(checkGstApplicant(p,c,personal).matched,true);c.gst_people[0].designation='Partner';assert.equal(checkGstApplicant(p,c,personal).status,'role_mismatch');c.gst_people[0].designation='Designated Partner and Partner';assert.equal(checkGstApplicant(p,c,personal).matched,true);
});
test('partner status, uncertain names/roles, absent pages and incomplete lists have precise outcomes',()=>{
 const p={...profile,business_type:'partnership'},c=certificate(p);c.gst_people[0].designation='Managing Partner';assert.equal(checkGstApplicant(p,c,personal).matched,true);
 const cases=[
  [{...c,gst_people_section:'missing',gst_people_complete:false,gst_people:[]},'missing_person_pages'],
  [{...c,gst_people_section:'unreadable',gst_people_complete:false,gst_people:[]},'unreadable_person_section'],
  [{...c,gst_people:[{...c.gst_people[0],name:'Another Person'}]},'applicant_not_listed'],
  [{...c,gst_people_complete:false,gst_people:[{...c.gst_people[0],name:'Another Person'}]},'missing_person_pages'],
  [{...c,gst_people:[{...c.gst_people[0],name_certain:false}]},'name_needs_review'],
  [{...c,gst_people:[{...c.gst_people[0],designation_certain:false}]},'role_unconfirmed'],
  [{...c,gst_people:[{...c.gst_people[0],source:'authorized_signatory'}]},'role_unconfirmed'],
  [{...c,gst_people:[{...c.gst_people[0],section_gstin:null,gstin_certain:false}]},'unconfirmed_certificate_link'],
 ];for(const [doc,status]of cases)assert.equal(checkGstApplicant(p,doc,personal).status,status);
 const ambiguous=certificate();ambiguous.gst_people[0].name='Test K Applicant';assert.equal(checkGstApplicant(profile,ambiguous,personal).status,'name_needs_review');
});
test('mixed GSTINs, conflicting entries and malformed saved evidence cannot authorize automatic approval',()=>{
 const c=certificate(),other='27'+profile.pan+'1Z0';c.gst_people.push({...c.gst_people[0],section_gstin:other});assert.equal(checkGstApplicant(profile,c,personal).status,'mixed_certificates');
 const conflict=certificate();conflict.gst_people.push({...conflict.gst_people[0],designation:'Partner'});assert.equal(checkGstApplicant(profile,conflict,personal).status,'conflicting_designations');
 for(const bad of [[null],[{...c.gst_people[0],source:'approving_officer'}]])assert.equal(checkGstApplicant(profile,{...certificate(),gst_people:bad},personal).status,'extraction_outdated');
 assert.throws(()=>normalizeGstPeople({...certificate(),gst_people_complete:'yes'}));
 assert.throws(()=>normalizeGstPeople({...certificate(),gst_people:Array(101).fill(c.gst_people[0])}));
 const raw={...certificate(),gst_people:[{...certificate().gst_people[0],pan:'private-number',aadhaar_number:'private-number'}]};const clean=normalizeGstPeople(raw);assert.equal(JSON.stringify(clean).includes('private-number'),false);
});
for(const type of ['company','llp','partnership'])for(const idType of ['pan','aadhaar'])test(type+' GST cross-check with '+idType+' gates GST API use and preserves staff resubmission',async()=>{
 const pan=type==='company'?'AAACR5055K':'AAAFR5055K',gstBase='07'+pan+'1Z',g=gstBase+gstChecksum(gstBase),p={...profile,business_type:type,pan,gstin:g};const identity=applicantFixture(p);if(idType==='aadhaar')Object.assign(identity.rows[0].extracted,{document_type:'aadhaar',aadhaar_masked:true,individual_pan:false});
 const fields={pan:{document_type:'pan',pan,holder_name:p.business_name},gst:{document_type:'gst',gstin:g,holder_name:p.business_name,...gstPeopleFixture(p,g)},cheque:{document_type:'bank',holder_name:p.business_name,account_number:'000123456789',ifsc:'TEST0001234'}};
 const docs=Object.keys(fields).map(kind=>({id:kind,kind,path:'fixture/'+kind})).concat(identity.docs),rows=Object.keys(fields).map(kind=>({document_id:kind,source_path:'fixture/'+kind,extracted:{readable:true,visual_issues:[],uncertain_fields:[],...fields[kind]}})).concat(identity.rows);
 let calls=0;const options={identityDeclaration:true,gstLookup:async()=>{calls++;return{status:'active',legalName:p.business_name,tradeName:p.business_name};}};
 let result=await checkVendorRegistration(p,docs,rows,options);assert.equal(result.decision,'approve',JSON.stringify(result));assert.equal(result.report.checks.gst_applicant_role,'listed_role_match');assert.equal(calls,1);
 const bad=rows.map(row=>row.document_id==='gst'?{...row,extracted:{...row.extracted,gst_people_section:'missing',gst_people_complete:false,gst_people:[]}}:row);calls=0;result=await checkVendorRegistration(p,docs,bad,options);assert.equal(result.decision,'reject');assert.match(result.reasons.join(' '),/Annexure B/);assert.equal(calls,0,'Missing local role evidence must not call GSTINAPI');
 result=await checkVendorRegistration({...p,status:'rejected'},docs,bad,options);assert.equal(result.decision,'manual');assert.equal(result.report.checks.gst_applicant_role,'missing_person_pages');assert.equal(calls,0);
});
