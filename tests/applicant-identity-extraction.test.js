process.env.KYC_PREPROCESSING_ENABLED='false';
import test from 'node:test';import assert from 'node:assert/strict';import {extractKycDocument,kycExtractionVersion} from '../server/_kycExtraction.js';
test('personal ID API schema never requests Aadhaar number and never persists full personal PAN',async t=>{
 process.env.OPENAI_API_KEY='fixture';let calls=0;
 t.mock.method(globalThis,'fetch',async(_url,options)=>{calls++;const request=JSON.parse(options.body);assert.match(request.instructions,/Never transcribe or return any Aadhaar number/);assert.equal(Object.hasOwn(request.text.format.schema.properties,'aadhaar_number'),false);return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({document_type:'pan',readable:true,holder_name:'Test Applicant',pan:'AAAPR5055K',aadhaar_masked:false,uncertain_fields:[],visual_issues:[]})}]}]});});
 const result=await extractKycDocument(Buffer.from('%PDF-1.7 fixture'),'personal_id');assert.equal(calls,1);assert.equal(result.individual_pan,true);assert.equal(JSON.stringify(result).includes('AAAPR5055K'),false);assert.match(kycExtractionVersion('personal_id'),/personal_id-applicant-v2/);
});
test('an uncertain personal name gets one bounded reread and conflicting readings stay uncertain',async t=>{
 process.env.OPENAI_API_KEY='fixture';let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({document_type:'pan',readable:true,holder_name:calls===1?'First Name':'Other Name',pan:'AAAPR5055K',aadhaar_masked:false,uncertain_fields:calls===1?['holder_name']:[],visual_issues:[]})}]}]});});
 const result=await extractKycDocument(Buffer.from('%PDF-1.7 fixture'),'personal_id');assert.equal(calls,2);assert.equal(result.uncertain_fields.includes('holder_name'),true);
});
test('self-attestation marks are allowed without introducing an extra signature rejection gate',async t=>{
 process.env.OPENAI_API_KEY='fixture';
 t.mock.method(globalThis,'fetch',async(_url,options)=>{const request=JSON.parse(options.body);assert.match(request.instructions,/Self-attestation signatures, dates/);assert.equal(Object.hasOwn(request.text.format.schema.properties,'signed'),false);return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({document_type:'pan',readable:true,holder_name:'Test Applicant',pan:'AAAPR5055K',aadhaar_masked:false,uncertain_fields:[],visual_issues:[]})}]}]});});
 assert.equal((await extractKycDocument(Buffer.from('%PDF-1.7 fixture'),'personal_id')).individual_pan,true);
});
