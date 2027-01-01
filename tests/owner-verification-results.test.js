import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerVerificationResults } from '../src/lib/ownerVerificationResults.js';
test('saved outcomes use clear names without treating unrecognized checks as success',()=>{
 const report={comparisons:{applicant_pan:'exact',bank_business:'mismatch'},checks:{gst:'active',address_document:'readable',gst_lookup:'cache',future_check:{passed:true},personal_id_document:'staff_review_required'}};
 const original=structuredClone(report); const rows=ownerVerificationResults(report);
 assert.deepEqual(rows.map(r=>r.text),['Matches','Does not match','Active','Readable','Saved registry result','Review required','Review required']);
 assert.equal(rows[3].label,'Address proof');assert.equal(rows[6].label,'Applicant identity document');
 assert.equal(rows[5].tone,'attention');assert.deepEqual(report,original);
});
test('missing, skipped, unavailable and additional readings remain distinct',()=>{
 assert.deepEqual(ownerVerificationResults(),[]);
 const rows=ownerVerificationResults({checks:{gst:'not_requested',gst_address:'not_required',pan_document:'unavailable',pan:null},panRead:'second_read'});
 assert.deepEqual(rows.map(r=>r.text),['Not requested','Not required','Unavailable — review original','Review required','Additional reading available']);
 assert.equal(rows.some(r=>r.tone==='good'),false);
});
