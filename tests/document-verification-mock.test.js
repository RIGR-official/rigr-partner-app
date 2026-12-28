import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {documentVerificationConfig,authorizeDocumentEnvironment,assertProductionDocumentAccount,MOCK_SCENARIOS} from '../server/_documentVerificationConfig.js';
import {runDocumentProvider} from '../server/_documentVerificationProvider.js';
import {syntheticDocumentFixture} from '../server/_documentVerificationMock.js';
import {extractKycDocument,kycExtractionVersion,readPanName,prepareExtractionContent} from '../server/_kycExtraction.js';
import {checkVendorRegistration,cachedGstLookup} from '../server/_vendorVerification.js';
import {GET} from '../server/routes/document-verification-mode.js';
const owner='11111111-1111-4111-8111-111111111111';
const base={DOCUMENT_VERIFICATION_MOCK_ENABLED:'true',NODE_ENV:'test',APP_ENV:'test',SUPABASE_URL:'https://qa.example.test',DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL:'https://qa.example.test',DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID:'qa-documents',DOCUMENT_VERIFICATION_MOCK_OWNER_IDS:owner};
const originals=new WeakMap();
function setEnv(t,key,value){if(!originals.has(t)){originals.set(t,new Map());t.after(()=>{for(const [k,v] of originals.get(t)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});}const old=originals.get(t);if(!old.has(key))old.set(key,process.env[key]);process.env[key]=value;}
function configure(t,extra={}){for(const [key,value] of Object.entries({...base,...extra}))setEnv(t,key,value);setEnv(t,'VERCEL_ENV','preview');setEnv(t,'VITE_SUPABASE_URL',base.SUPABASE_URL);}
const pdf=Buffer.from('%PDF-1.4 synthetic fixture');
const blocked=()=>{throw Error('Unexpected external network call');};
test('mock configuration is opt-in, strict, isolated and production forbidden',()=>{
 assert.deepEqual(documentVerificationConfig({}),{enabled:false});assert.deepEqual(documentVerificationConfig({DOCUMENT_VERIFICATION_MOCK_ENABLED:'false'}),{enabled:false});
 for(const flag of ['TRUE','1','yes',' false '])assert.throws(()=>documentVerificationConfig({DOCUMENT_VERIFICATION_MOCK_ENABLED:flag}));
 assert.equal(documentVerificationConfig(base).enabled,true);
 for(const patch of [{NODE_ENV:'production'},{VERCEL_ENV:'production'},{APP_ENV:'production'},{APP_ENV:''},{DOCUMENT_VERIFICATION_MOCK_OWNER_IDS:'*'},{DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL:'https://production.example.test'},{DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID:''},{DOCUMENT_VERIFICATION_MOCK_SCENARIO:'anything'},{DOCUMENT_VERIFICATION_MOCK_DELAY_MS:'-1'},{DOCUMENT_VERIFICATION_MOCK_DELAY_MS:'10001'},{DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE:'passport'}])assert.throws(()=>documentVerificationConfig({...base,...patch}));
});
test('server cold start rejects production simulation before serving requests',()=>{
 const child=spawnSync(process.execPath,['--input-type=module','-e',"import './server/_lib.js'"],{cwd:process.cwd(),env:{...process.env,...base,NODE_ENV:'production'},encoding:'utf8'});
 assert.notEqual(child.status,0);assert.match(child.stderr,/forbidden in production/);
});
test('disabled provider delegates exactly once with unchanged contracts',async t=>{setEnv(t,'DOCUMENT_VERIFICATION_MOCK_ENABLED','false');let calls=0;const result={status:'active'};assert.equal(await runDocumentProvider('gst',async(...args)=>{calls++;assert.deepEqual(args,[1,2]);return result;},[1,2]),result);assert.equal(calls,1);});
test('authorization requires QA account, database binding and atomic quarantine',async t=>{
 configure(t);let rpc=0;const sb={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{environment_id:'qa-documents',supabase_url:base.SUPABASE_URL}})})})}),rpc:async()=>{rpc++;return {data:true};}};
 assert.equal((await authorizeDocumentEnvironment(sb,{id:owner})).enabled,true);assert.equal(rpc,1);
 await assert.rejects(authorizeDocumentEnvironment(sb,{id:'another'}),{code:'MOCK_ACCOUNT_FORBIDDEN'});
 await assert.rejects(authorizeDocumentEnvironment({...sb,rpc:async()=>({error:{}})},{id:owner}),{code:'MOCK_DATABASE_FORBIDDEN'});
 await assert.rejects(authorizeDocumentEnvironment({from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})})},{id:owner}),{code:'MOCK_DATABASE_FORBIDDEN'});
});
for(const type of ['proprietor','partnership','llp','company'])for(const gst of [true,false])test(type+' '+(gst?'GST':'non-GST')+' passes existing matching with synthetic evidence and no network',async t=>{
 configure(t);t.mock.method(globalThis,'fetch',blocked);
 const profile={...syntheticDocumentFixture(type),id:owner,...(!gst?{gstin:''}:{})};
 const kinds=['pan','cheque',gst?'gst':'address',...(type==='proprietor'?[]:['personal_id'])];
 const docs=kinds.map(kind=>({id:kind,kind,path:owner+'/'+kind+'.pdf'}));
 const rows=await Promise.all(docs.map(async doc=>({document_id:doc.id,source_path:doc.path,model:kycExtractionVersion(doc.kind,profile),extracted:await extractKycDocument(pdf,doc.kind,profile)})));
 const result=await checkVendorRegistration(profile,docs,rows,{identityDeclaration:true,gstLookup:(...args)=>runDocumentProvider('gst',blocked,args,args[0])});
 assert.equal(result.decision,'approve',JSON.stringify(result));assert.equal(result.report.verification_provenance.simulated,true);
 assert.equal(result.report.verification_provenance.businessType,type);
 assert.equal((await checkVendorRegistration({...profile,status:'rejected'},docs,rows,{identityDeclaration:true})).decision,'manual');
});
for(const kind of ['pan','gst','cheque','address','personal_id','authority','declaration'])test('all available document kinds simulate '+kind,async t=>{configure(t);t.mock.method(globalThis,'fetch',blocked);assert.equal((await extractKycDocument(pdf,kind,syntheticDocumentFixture())).verification_provenance.simulated,true);});
for(const scenario of MOCK_SCENARIOS)test('scenario '+scenario+' follows service/error contracts',async t=>{
 configure(t,{DOCUMENT_VERIFICATION_MOCK_SCENARIO:scenario});t.mock.method(globalThis,'fetch',blocked);
 if(['api_timeout','extraction_failure'].includes(scenario)){await assert.rejects(extractKycDocument(pdf,'cheque',syntheticDocumentFixture()),{status:503,simulated:true});return;}
 const profile={...syntheticDocumentFixture(),id:owner,gstin:''};const docs=['pan','cheque','address'].map(kind=>({id:kind,kind,path:owner+'/'+kind}));const rows=await Promise.all(docs.map(async d=>({document_id:d.id,source_path:d.path,extracted:await extractKycDocument(pdf,d.kind,profile)})));
 const result=await checkVendorRegistration(profile,docs,rows,{identityDeclaration:true});
 assert.equal(result.decision,scenario==='success'?'approve':scenario==='manual_review'?'manual':'reject',JSON.stringify(result));
});
test('Aadhaar and all business-address fixtures, read retries, delay and upload security',async t=>{
 configure(t,{DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE:'aadhaar',DOCUMENT_VERIFICATION_MOCK_DELAY_MS:'25'});t.mock.method(globalThis,'fetch',blocked);
 const start=performance.now();const id=await extractKycDocument(pdf,'personal_id',syntheticDocumentFixture());assert.ok(performance.now()-start>=20);assert.equal(id.aadhaar_masked,true);assert.equal(id.pan,null);
 for(const type of ['electricity_bill','rent_agreement','msme']){setEnv(t,'DOCUMENT_VERIFICATION_MOCK_ADDRESS_TYPE',type);assert.equal((await extractKycDocument(pdf,'address',syntheticDocumentFixture())).document_type,type);}
 assert.equal(await readPanName(pdf,syntheticDocumentFixture()),'Aarav Synthetic Tester');
 await assert.rejects(prepareExtractionContent(pdf)); // paid orientation cannot escape the switch
 await assert.rejects(extractKycDocument(Buffer.from('fake'),'pan'),{status:400});await assert.rejects(extractKycDocument(Buffer.alloc(1024*1024+1),'pan'),{status:400});
});
test('cache keys segregate scenarios; real policy rejects simulated extraction evidence',async t=>{
 configure(t);const key=kycExtractionVersion('gst',syntheticDocumentFixture());setEnv(t,'DOCUMENT_VERIFICATION_MOCK_SCENARIO','name_mismatch');assert.notEqual(key,kycExtractionVersion('gst',syntheticDocumentFixture()));
 setEnv(t,'DOCUMENT_VERIFICATION_MOCK_ENABLED','false');await assert.rejects(checkVendorRegistration({...syntheticDocumentFixture(),id:owner},[],[{model:'document-mock-v1:old',extracted:{}}]),{code:'SIMULATED_EVIDENCE'});
 assert.deepEqual(await (await GET()).json(),{simulated:false});setEnv(t,'DOCUMENT_VERIFICATION_MOCK_ENABLED','true');assert.deepEqual(await (await GET()).json(),{simulated:true});
});

test('production access rejects quarantined QA accounts even when mock mode is disabled',async()=>{
 const query=data=>({from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data})})})})});
 await assert.rejects(assertProductionDocumentAccount(query({owner_id:owner}),{id:owner},{NODE_ENV:'production'}),{code:'SIMULATED_ACCOUNT'});
 await assertProductionDocumentAccount(query(null),{id:owner},{VERCEL_ENV:'production'});
 await assert.rejects(assertProductionDocumentAccount({from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({error:{code:'42P01'}})})})})},{id:owner},{APP_ENV:'production'}),{code:'DOCUMENT_SAFETY_STORAGE'});
});

test('registry timeout occurs after successful local extraction and returns the existing retry outcome',async t=>{
 configure(t,{DOCUMENT_VERIFICATION_MOCK_SCENARIO:'api_timeout',DOCUMENT_VERIFICATION_MOCK_DOCUMENT_KIND:'gst',DOCUMENT_VERIFICATION_MOCK_FAILURE_STAGE:'registry'});t.mock.method(globalThis,'fetch',blocked);
 const profile={...syntheticDocumentFixture(),id:owner};const docs=['pan','gst','cheque'].map(kind=>({id:kind,kind,path:owner+'/'+kind}));const rows=await Promise.all(docs.map(async d=>({document_id:d.id,source_path:d.path,extracted:await extractKycDocument(pdf,d.kind,profile)})));
 const result=await checkVendorRegistration(profile,docs,rows,{gstLookup:(...args)=>runDocumentProvider('gst',blocked,args,args[0])});assert.equal(result.decision,'retry');assert.equal(result.report.checks.gst,'unavailable');assert.equal(result.report.verification_provenance.simulated,true);
});

test('mock mode requires the saved business type and never falls back to a paid provider',async t=>{
 configure(t);t.mock.method(globalThis,'fetch',blocked);
 await assert.rejects(extractKycDocument(pdf,'pan',{business_type:null}),{code:'MOCK_BUSINESS_TYPE_REQUIRED'});
});
