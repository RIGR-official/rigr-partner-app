import test from 'node:test';import assert from 'node:assert/strict';
import { ownerApplicationDetails } from '../src/lib/ownerApplicationDetails.js';
test('all four entity types keep the declared applicant role separate from the correct business PAN',()=>{
 for(const[business_type,role,pan]of[['proprietor','Proprietor','Proprietor’s PAN'],['partnership','Partner','Firm PAN'],['llp','Designated partner','LLP PAN'],['company','Director','Company PAN']]){
  const original={business_type,representative_role:'principal'};const result=ownerApplicationDetails(original);assert.equal(result.applicantRole,role);assert.equal(result.panLabel,pan);assert.ok(result.businessType);assert.deepEqual(original,{business_type,representative_role:'principal'});
 }
});
test('missing or legacy roles are displayed honestly instead of inferred as an authorized representative',()=>{
 assert.equal(ownerApplicationDetails({business_type:'partnership'}).applicantRole,'');
 assert.equal(ownerApplicationDetails({business_type:'partnership',representative_role:'authorized'}).applicantRole,'Authorized representative');
 assert.equal(ownerApplicationDetails({business_type:'legacy_type',representative_role:'principal'}).applicantRole,'Principal applicant');
 assert.equal(ownerApplicationDetails({business_type:'legacy_type'}).businessType,'legacy_type');
 assert.equal(ownerApplicationDetails({business_type:'__proto__'}).panLabel,'Business PAN');
});
test('contact details retain distinct numbers and do not invent preferences or duplicate equivalent formats',()=>{
 const result=ownerApplicationDetails({mobile:'919876543210',contact_mobile:'+91 98765 43210',email:' vendor@example.test ',digest_opt_in:false,lang:'hi'});
 assert.equal(result.mobile,'+91 98765 43210');assert.equal(result.additionalContact,'');assert.equal(result.email,'vendor@example.test');assert.equal(result.whatsapp,'Disabled');assert.equal(result.language,'Hindi');
 const alternate=ownerApplicationDetails({mobile:'919876543210',contact_mobile:'919876543211',digest_opt_in:true});assert.equal(alternate.additionalContact,'+91 98765 43211');assert.equal(alternate.whatsapp,'Enabled');
 assert.equal(ownerApplicationDetails({contact_mobile:'919876543210'}).mobileLabel,'Contact mobile');assert.equal(ownerApplicationDetails({}).whatsapp,'Preference not recorded');
});
