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
