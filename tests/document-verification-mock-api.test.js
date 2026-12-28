import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {POST as extract} from '../server/routes/extract-kyc.js';
import {POST as submit} from '../server/routes/verify-kyc.js';
import {cachedGstLookup} from '../server/_vendorVerification.js';
import {sbAdmin} from '../server/_lib.js';
import {syntheticDocumentFixture} from '../server/_documentVerificationMock.js';
test('authenticated upload-to-extract-to-GST-to-decision integration makes no paid API calls and segregates caches',async t=>{
 const owner=randomUUID(),settings={NODE_ENV:'test',VERCEL_ENV:'preview',APP_ENV:'test',SUPABASE_URL:'https://qa.example.test',VITE_SUPABASE_URL:'https://qa.example.test',SUPABASE_SERVICE_ROLE_KEY:'test-key',DOCUMENT_VERIFICATION_MOCK_ENABLED:'true',DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID:'qa-documents',DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL:'https://qa.example.test',DOCUMENT_VERIFICATION_MOCK_OWNER_IDS:owner,DOCUMENT_VERIFICATION_MOCK_SCENARIO:'success',GSTINAPI_KEY:'test-key'};
 const original=new Map(Object.keys(settings).map(k=>[k,process.env[k]]));for(const [key,value] of Object.entries(settings))process.env[key]=value;t.after(()=>{for(const [key,value] of original){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 const profile={...syntheticDocumentFixture('company'),id:owner,role:'owner',alias_id:randomUUID(),mobile:'919000000001'};
 const docs=['pan','gst','cheque','personal_id'].map(kind=>({id:randomUUID(),owner_id:owner,kind,path:owner+'/'+kind+'.pdf'}));
 const rows=new Map();let cache=null,external=0,downloads=0,reservations=0,decisions=0,quarantines=0;
 t.mock.method(globalThis,'fetch',async(input,init={})=>{
  const url=new URL(input);const path=url.pathname;
  if(url.hostname!=='qa.example.test'){
   external++;assert.equal(process.env.DOCUMENT_VERIFICATION_MOCK_ENABLED,'false','Mock mode must never make an external service call');assert.equal(url.hostname,'www.gstinapi.in');return Response.json({success:true,data:{gstin:profile.gstin,status:'Active',legal_name:profile.business_name,trade_name:profile.business_name,address:profile.address}});
  }
  if(path==='/auth/v1/user')return Response.json({id:owner});
  if(path==='/rest/v1/profiles')return Response.json([profile]);
  if(path==='/rest/v1/rpc/rigr_session_deadline')return Response.json('2099-01-01T00:00:00Z');
  if(path==='/rest/v1/rpc/registration_identity_status')return Response.json(true);
  if(path==='/rest/v1/document_verification_environment')return Response.json([{environment_id:'qa-documents',supabase_url:settings.SUPABASE_URL}]);
  if(path==='/rest/v1/rpc/authorize_document_simulation'){quarantines++;return Response.json(true);}
  if(path==='/rest/v1/kyc_documents'){const id=url.searchParams.get('id')?.replace('eq.','');return Response.json(id?docs.filter(d=>d.id===id):docs);}
  if(path.startsWith('/storage/v1/object/')){downloads++;return new Response(Buffer.from('%PDF-1.4 dummy upload'),{headers:{'content-type':'application/pdf'}});}
  if(path==='/rest/v1/rpc/reserve_kyc_extraction'){reservations++;return Response.json(true);}
  if(path==='/rest/v1/kyc_document_extractions'){
   if(init.method==='POST'){const row=JSON.parse(init.body);rows.set(row.document_id,row);return new Response(null,{status:201});}
   const id=url.searchParams.get('document_id')?.replace('eq.','');return Response.json(id?(rows.has(id)?[rows.get(id)]:[]):[...rows.values()]);
  }
  if(path==='/rest/v1/vendor_gst_prechecks'){
   if(init.method==='POST'){cache=JSON.parse(init.body);return new Response(null,{status:201});}return Response.json(cache?[cache]:[]);
  }
  if(path==='/rest/v1/rpc/decide_vendor_registration'){decisions++;const data=JSON.parse(init.body);assert.equal(data.p_decision,'approve');assert.equal(data.p_report.verification_provenance.simulated,true);assert.equal(data.p_report.checks.personal_id_document,'readable');return Response.json({mode:'approved'});}
  throw Error('Unexpected request '+path);
 });
 const claims=Buffer.from(JSON.stringify({sub:owner,session_id:randomUUID()})).toString('base64url');const headers={authorization:'Bearer e30.'+claims+'.signature'};
 const request=(path,body={},auth=headers)=>new Request('http://localhost/api/'+path,{method:'POST',headers:auth,body:JSON.stringify(body)});
 assert.equal((await extract(request('extract-kyc',{documentId:docs[0].id},{}))).status,403);
 for(const doc of docs){const response=await extract(request('extract-kyc',{documentId:doc.id,mockEnabled:false,scenario:'extraction_failure'}));assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).status,'processed');}
 assert.equal(reservations,4);assert.equal(downloads,4);assert.equal(rows.size,4);for(const row of rows.values()){assert.equal(row.extracted.verification_provenance.simulated,true);assert.match(row.model,/^document-mock-v1:/);}
 const oldPanRow=rows.get(docs[0].id);
 const initialProfile={...profile};
 Object.assign(profile,syntheticDocumentFixture('llp'));
 const changedType=await extract(request('extract-kyc',{documentId:docs[0].id}));
 assert.equal(changedType.status,200,await changedType.clone().text());
 assert.equal(rows.get(docs[0].id).extracted.verification_provenance.businessType,'llp');
 assert.notEqual(rows.get(docs[0].id).model,oldPanRow.model);
 assert.equal(rows.get(docs[0].id).cache_hit,false);
 Object.assign(profile,initialProfile);
 const restored=await extract(request('extract-kyc',{documentId:docs[0].id}));
 assert.equal(restored.status,200);
 assert.equal(rows.get(docs[0].id).extracted.verification_provenance.businessType,'company');
 const cached=await extract(request('extract-kyc',{documentId:docs[0].id}));assert.equal(cached.status,200);assert.equal(reservations,6);
 const submitted=await submit(request('verify-kyc'));assert.equal(submitted.status,200,await submitted.clone().text());assert.deepEqual(await submitted.json(),{approved:true,pending:false});assert.equal(external,0);assert.equal(decisions,1);assert.ok(quarantines>0);assert.equal(cache.result.verification_provenance.simulated,true);
 cache.result.verification_provenance=Object.fromEntries(Object.entries(cache.result.verification_provenance).reverse());
 assert.equal((await cachedGstLookup(sbAdmin(),profile)).lookupSource,'cache');assert.equal(external,0);
 process.env.DOCUMENT_VERIFICATION_MOCK_ENABLED='false';const real=await cachedGstLookup(sbAdmin(),profile);assert.equal(real.lookupSource,'provider');assert.equal(external,1);assert.equal(cache.result.verification_provenance,undefined);
 process.env.DOCUMENT_VERIFICATION_MOCK_ENABLED='true';await cachedGstLookup(sbAdmin(),profile);assert.equal(external,1);assert.equal(cache.result.verification_provenance.simulated,true);
});
