import {applicantDocumentReasons} from '../server/_applicantIdentity.js';
import test from 'node:test';import assert from 'node:assert/strict';import {registrationCorrectionItems} from '../shared/registrationReview.js';
const profile=reason=>({status:'rejected',rejection_source:'ai',reject_reason:reason});
test('correction summary maps number, name, document type and readability to the actual control',()=>{
 const items=registrationCorrectionItems(profile('The PAN on the uploaded card differs from the PAN entered. The address proof has covered or cut-off information. The address proof upload looks like a bank document. The applicant name differs from the proprietor’s PAN name.'));
 assert.equal(items.length,4);assert.equal(items[0].field,'pan');assert.equal(items[1].document,'address');assert.equal(items[2].document,'address');assert.equal(items[3].field,'representative-name');assert.ok(items.every(item=>item.text.length<90));
 assert.equal(registrationCorrectionItems(profile('The GSTIN on the certificate differs from the GSTIN entered.'))[0].field,'gstin');
 for(const [name,kind] of [['PAN card','pan'],['bank proof','cheque'],['GST certificate','gst'],['address proof','address']]) assert.equal(registrationCorrectionItems(profile(`The ${name} has covered or cut-off information.`))[0].document,kind);
});
test('unknown and staff reasons stay intact and duplicate messages are not repeated',()=>{
 const text='Please check reference v1.2 at example.com. Extra instruction.';assert.equal(registrationCorrectionItems({...profile(text),rejection_source:'staff'})[0].text,text);assert.equal(registrationCorrectionItems(profile('Unknown instruction at example.com.'))[0].text,'Unknown instruction at example.com.');assert.equal(registrationCorrectionItems(profile('Unknown issue. Unknown issue.')).length,1);
});

test('retired signed-upload errors link to the current declaration checkbox',()=>{
 const [item]=registrationCorrectionItems({status:'rejected',rejection_source:'ai',reject_reason:'The self-declaration needs a visible signature or thumb impression.'});
 assert.equal(item.control,'registration-identity-consent');assert.equal(item.action,'Confirm declaration');assert.equal(item.document,undefined);assert.doesNotMatch(item.text,/upload|signature/i);
});

test('applicant sample and wrong-type errors become one concise item with the exact upload target',()=>{
 const reasons=applicantDocumentReasons({representative_name:'Test Applicant'},'personal_id',{document_type:'other',readable:true,holder_name:null,visual_issues:['sample_document'],uncertain_fields:['holder_name']});
 assert.ok(reasons.every(reason=>!reason.includes('personal ID')));
 const items=registrationCorrectionItems(profile(reasons.join(' ')));assert.equal(items.length,1);
 const item=items[0];assert.equal(item.title,'Applicant’s PAN or masked Aadhaar');assert.equal(item.document,'personal_id');assert.equal(item.step,2);assert.equal(item.action,'Fix upload');assert.equal(item.points.length,1);assert.ok(item.text.length<90);assert.match(item.text,/samples aren’t accepted/);
});
test('legacy applicant errors group with new messages while preserving distinct reasons and unrelated fields',()=>{
 const text='The personal ID has covered or cut-off details. Upload a clear complete copy. Upload masked Aadhaar with the first eight digits hidden and the last four visible. The applicant’s PAN or masked Aadhaar has covered or cut-off details. Upload a clear complete copy. The PAN on the uploaded card differs from the PAN entered.';
 const items=registrationCorrectionItems(profile(text));assert.equal(items.length,2);assert.equal(items[0].points.length,2);assert.equal(items[0].document,'personal_id');assert.equal(items[1].field,'pan');assert.equal(items[1].step,1);
});
test('unknown applicant-specific reasons remain visible with the applicant upload destination',()=>{
 const reason='The personal ID needs a check against reference T41.';const [item]=registrationCorrectionItems(profile(reason));assert.equal(item.text,reason);assert.equal(item.document,'personal_id');
});

test('GST person evidence errors stay together and focus GST rather than personal ID or business name',()=>{
 const text='Upload the GST certificate including Annexure B showing the applicant’s name and designation. The designation in GST Annexure B differs from the applicant’s selected role. Check the role and certificate.';
 const items=registrationCorrectionItems(profile(text));assert.equal(items.length,1);assert.equal(items[0].document,'gst');assert.equal(items[0].step,2);assert.equal(items[0].points.length,2);assert.equal(items[0].action,'Fix GST pages');
});
