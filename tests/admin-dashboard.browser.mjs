// Actual Admin/Owners components and native browser behaviour with isolated data.
// No production credentials, requests, accounts or storage writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const bundle=await build({stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';
import {AuthContext} from './src/lib/authContext.js';import {db} from './src/lib/db.js';import Admin from './src/pages/admin/Admin.jsx';import {startTranslator,setLang} from './src/lib/i18n.js';
const mode=new URLSearchParams(location.search).get('case')||'normal';
const names=['Sharma Equipments','Northline Rentals','Metro Infra','Pioneer Machines','Eastern Equipment','Western Plant Hire','City Crane Services','Capital Earthmovers'];
const types=['proprietor','partnership','company','llp'];
const profiles=names.map((business_name,i)=>({id:'owner-'+i,business_name,city:['Gurugram','Delhi','Jaipur','Noida'][i%4],business_type:types[i%4],representative_role:'principal',representative_name:'Sample Applicant',status:'pending',role:'owner',created_by:[0,4].includes(i)?null:'staff',pan:i===6?'invalid':i%4===0?'AABPS1234F':i%4===2?'AAACN1234F':'AAAFN1234F',gstin:i===5?'INVALIDGST':'',alias_id:'alias-'+i,created_at:'2026-12-25T09:00:00Z'}));
const docs=profiles.flatMap((owner,i)=>['pan','cheque',...(i%4===0?[]:['personal_id']),...(i===2?[]:['address']),...(i===5?['gst']:[])].map(kind=>({id:owner.id+'-'+kind,owner_id:owner.id,kind,path:owner.id+'/'+kind+'.pdf'})));
const model='gpt-5.4-mini:upright-pages-v1:registration-v3';
const extractions=docs.map(doc=>({document_id:doc.id,owner_id:doc.owner_id,source_path:doc.path,model,content_hash:'hash-'+doc.id,cache_hit:true,
 extracted:{document_type:doc.kind==='pan'?'pan':doc.kind==='cheque'?'bank':doc.kind==='gst'?'gst':'electricity_bill',readable:true,holder_name:'Sample Applicant',business_name:doc.kind==='cheque'?'Sharma Equipments':null,pan:doc.kind==='pan'?'AABPS1234F':null,gstin:null,ifsc:doc.kind==='cheque'?'HDFC0000341':null,account_number:doc.kind==='cheque'?'1234567890123456':null,address:doc.kind==='address'?'Sample Street, Gurugram':null,uncertain_fields:[],visual_issues:[]},checks:{issues:doc.id==='owner-0-address'?['document_type_mismatch']:[],identityVerified:false,fieldsConsistent:doc.id!=='owner-0-address'}}));
const equipment=Array.from({length:6},(_,i)=>({id:'machine-'+i,owner_id:'owner-0',make_model:'JCB (2026)',type:'Excavator',status:'pending',city:'Delhi',monthly_rate:100000,year:2026,added_by_admin:false}));
const request=(id)=>({id:'request-'+id,equipment_id:'machine-0',owner_id:'owner-0',status:'requested',urgency:'normal',city:'Delhi',problem_type:'Service',created_at:new Date().toISOString(),ack_by:new Date(Date.now()+3600000).toISOString(),visit_by:new Date(Date.now()+86400000).toISOString()});
const state=window.fixture={tables:{profiles,kyc_documents:docs,kyc_document_extractions:extractions,vendor_pan_reads:[{owner_id:"owner-0",model,content_hash:"hash-owner-0-pan",holder_name:"Additional Sample Applicant"}],equipment,equipment_photos:[],equipment_proofs:[],alias_pool:names.map((_,i)=>({id:'alias-'+i,alias:'sample_user_'+i,status:'free'})),technician_requests:Array.from({length:3},(_,i)=>request('tech'+i)),operator_requests:Array.from({length:2},(_,i)=>request('op'+i)),parking_requests:Array.from({length:4},(_,i)=>({...request('parking'+i),location_id:'yard-1',from_date:'2027-01-01',to_date:'2027-01-02'})),parking_locations:[{id:'yard-1',name:'Sample Yard',city:'Delhi',active:true,slots:10,max_days:7}],threads:[{id:'held-1',title:'Sample discussion',status:'held',reply_count:1,body:'Sample review item',author_id:'owner-0'}],vendor_review_attempts:[0,4].map(i=>({id:'attempt-'+i,owner_id:'owner-'+i,submitted_at:'2026-12-25',verification_report:{flow:'non_gst',panRead:'second_read',checks:{pan:'review'}}}))},writes:[],calls:[],selects:[],failOwners:false,failOverviewDocs:false,failSelectedDocs:false,holdDocuments:false,holdDecision:false,failDecision:false};
if(mode==='empty'){for(const name of ['profiles','equipment','technician_requests','operator_requests','parking_requests','threads'])state.tables[name]=[];}
if(mode==='loading')state.holdDocuments=true;
if(mode==='truncated')state.tables.kyc_documents.push(...Array.from({length:1000-state.tables.kyc_documents.length},(_,i)=>({id:'historical-'+i,owner_id:'old-owner',kind:'pan',path:'historical.pdf'}))); 
if(mode==='owner-error')state.failOwners=true;
if(mode==='docs-error')state.failOverviewDocs=true;
const watchers=new Set();db.subscribe=(_t,cb)=>{watchers.add(cb);return()=>watchers.delete(cb);};window.emit=()=>watchers.forEach(cb=>cb());window.lang=setLang;
const matches=(row,opts={})=>Object.entries(opts.eq||{}).every(([key,value])=>Array.isArray(value)?value.includes(row[key]):row[key]===value)&&Object.entries(opts.neq||{}).every(([key,value])=>row[key]!==value);
db.from=table=>({
 count:async(opts={})=>{if(table==='profiles'&&state.failOwners)throw Error('Owner service unavailable');return (state.tables[table]||[]).filter(row=>matches(row,opts)).length;},
 select:async(opts={})=>{state.selects.push({table,opts});if(state.failMachineTable===table)throw Error('Machine service unavailable');if(table==='profiles'&&state.failOwners)throw Error('Owner service unavailable');
 if(table==='kyc_documents'){if(state.holdDocuments)await new Promise(resolve=>{(state.documentWaiters??=[]).push(resolve);});if(opts.eq?.owner_id?state.failSelectedDocs:state.failOverviewDocs)throw Error('Document service unavailable');}
 let rows=(state.tables[table]||[]).filter(row=>matches(row,opts));if(opts.limit)rows=rows.slice(opts.offset||0,(opts.offset||0)+opts.limit);
 if(table==='kyc_document_extractions'&&state.failExtraction)throw Error('Extraction unavailable');
 if(table==='vendor_review_attempts'&&state.failAttempts)throw Error('Attempt service unavailable');
 if(table==='vendor_pan_reads'&&state.failSecondRead)throw Error('Second reading unavailable');
 const snapshot=structuredClone(rows);if(table==='kyc_document_extractions'&&state.holdExtraction)await new Promise(resolve=>(state.extractionWaiters??=[]).push(resolve));return snapshot;},
 update:async(patch,opts)=>{if(table==='equipment'&&state.holdMachineDecision)await new Promise(resolve=>state.releaseMachineDecision=resolve);if(table==='equipment'&&state.failMachineDecision)throw Error('Machine decision failed. Retry.');const hit=state.tables[table].filter(row=>matches(row,opts));hit.forEach(row=>Object.assign(row,patch));state.writes.push({table,patch,opts});window.emit();return structuredClone(hit);},
 insert:async patch=>{const row={id:'inserted-'+state.writes.length,...patch};state.writes.push({table,patch});(state.tables[table]??=[]).push(row);window.emit();return[row];},delete:async(opts)=>{if(state.failDeleteTable===table)throw Error('Mock delete failed.');const hit=(state.tables[table]||[]).filter(row=>matches(row,opts));state.tables[table]=(state.tables[table]||[]).filter(row=>!matches(row,opts));state.writes.push({table,deleted:hit});window.emit();return hit;}
});
db.rpc=async(name,args)=>{state.calls.push({name,args});if(name==='update_technician_request'){
 const row=state.tables.technician_requests.find(r=>r.id===args.p_request_id);if(args.p_action!=='assign')throw Error('Use real SQL integration tests for tracking transitions');Object.assign(row,{status:'assigned',technician_name:args.p_data.name,tracking_version:(row.tracking_version||0)+1});state.writes.push({table:'technician_requests',patch:{status:'assigned'}});window.emit();return structuredClone(row);
 }if(name==='machine_vendor_usernames')return[];if(name==='finish_vendor_review'){
 if(state.holdDecision)await new Promise(resolve=>state.releaseDecision=resolve);
 if(state.failDecision)throw Error('Review could not be saved. Please retry.');
 const owner=state.tables.profiles.find(p=>p.id===args.p_owner&&p.status==='pending');const attempt=state.tables.vendor_review_attempts.find(p=>p.owner_id===args.p_owner);
 if(!owner||attempt?.id!==args.p_attempt)throw Error('Review evidence changed. Open verification checks again.');
 owner.status=args.p_approve?'approved':'rejected';window.emit();return{};
}return{};};
db.callFn=async(name,args)=>{state.calls.push({name,args});if(name==='doc-url'&&state.holdDocUrl)await new Promise(resolve=>state.releaseDocUrl=resolve);if(name==='doc-url'&&state.failDocUrl)throw Error('Document link temporarily unavailable.');return name==='doc-url'?{url:/photo-.*\.png$|machine\.png$/.test(args.path)?'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#eaf1fb"/></svg>'):'https://admin.fixture.invalid/sample.pdf'}:{};};
db.url=async()=> 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#eaf1fb"/><text x="60" y="100" fill="#192c4d">Sample photo</text></svg>');
db.upload=async(bucket,path,file,options)=>{state.calls.push({name:'upload',bucket,path,size:file.size,type:file.type,options});if(state.holdUpload)await new Promise(resolve=>state.releaseUpload=resolve);if(state.failUpload)throw Error('Upload failed. Retry.');return path;};
db.auth={};
db.auth.staffLogin=async(email,password)=>{state.calls.push({name:'staffLogin',email,password});if(state.holdLogin)await new Promise(resolve=>state.releaseLogin=resolve);if(state.failLogin)throw Error('Invalid credentials');};
db.auth.sendOtp=async mobile=>{state.calls.push({name:'sendOtp',mobile});};
db.auth.verifyOtp=async(mobile,code,options)=>{state.calls.push({name:'verifyOtp',mobile,code,options});if(code!=='ABC123')throw Error('Invalid code');};
db.auth.createPasswordRecovery=async()=>({sendCode:async email=>{state.calls.push({name:'resetSend',email});},verifyEmailCode:async(email,code)=>{state.calls.push({name:'resetEmail',email,code});if(code!=='012345')throw Error('Invalid email code');},verifyAuthenticatorCode:async code=>{state.calls.push({name:'resetMfa',code});if(code!=='654321')throw Error('Invalid authenticator code');},updatePassword:async password=>{state.calls.push({name:'resetPassword',password});},close:async()=>{state.calls.push({name:'resetClose'});}});
db.auth.signOut=async()=>{state.calls.push({name:'signOut'});};
const role=mode==='kyc'?'kyc':mode==='moderator'?'moderator':mode==='admin'?'admin':mode==='vendor'?'vendor':'super_admin';
createRoot(document.getElementById('root')).render(<AuthContext.Provider value={{session:mode==='signed-out'?null:{user:{id:'staff'}},profile:{id:'staff',role,status:'approved'},loading:false,mfa:{aal2:mode!=='mfa'},isStaff:role!=='vendor',isSuperAdmin:role==='super_admin',refresh:()=>{}}}><MemoryRouter initialEntries={['/admin'+(mode==='notification'?'?tab=owners&notification_ref=owner-1&notification=sample':mode==='parking-notification'?'?tab=parking&notification_ref=request-parking0&notification=sample-parking&notification_kind=admin_parking':mode==='staff'?'?tab=users':mode==='settings'?'?tab=settings':'')]}><Admin/></MemoryRouter></AuthContext.Provider>);startTranslator();
`},bundle:true,write:false,jsx:'automatic',format:'iife',logOverride:{'duplicate-object-key':'silent'},define:{'import.meta.env':JSON.stringify({VITE_SUPABASE_URL:'https://fixture.invalid',VITE_SUPABASE_ANON_KEY:'fixture'}),'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||(process.platform==='win32'?'msedge':undefined),headless:true});
const checks=[];
try{
 const page=await browser.newPage();page.setDefaultTimeout(10000);const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('net::ERR_FAILED'))errors.push(message.text());});page.on('dialog',async d=>{dialogs.push(d.message());await d.accept();});
 await page.context().route('**/*',r=>{const url=new URL(r.request().url());if(r.request().isNavigationRequest())return r.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});const path='public'+url.pathname;if(fs.existsSync(path)&&fs.statSync(path).isFile())return r.fulfill({path});return r.abort();});
 const open=async(mode='normal',width=1440)=>{await page.setViewportSize({width,height:900});await page.goto('https://admin.fixture.invalid/?case='+mode);await page.addStyleTag({content:fs.readFileSync('src/styles.css','utf8')});await page.addScriptTag({content:bundle.outputFiles[0].text});await page.evaluate(()=>document.fonts.ready);};
 const row=id=>page.locator('.owner-table-row[data-notification-ref="owner-'+id+'"]');
 const review=async(id=0)=>{await row(id).getByRole('button',{name:/^Review /}).click();await page.locator('.owner-review-card').waitFor();await page.waitForFunction(id=>fixture.selects.some(q=>q.table==='kyc_documents'&&q.opts.eq?.owner_id==='owner-'+id),id);};
 const back=async()=>{await page.getByRole('button',{name:'Owner approvals',exact:true}).click();await page.locator('.owner-approval-table').waitFor();};
 const queue=label=>page.locator('.admin-request-tile').filter({hasText:label});
 const openQueue=async label=>{if(await page.locator('.tech-back').count()&&!(await queue(label).isVisible()))await page.locator('.tech-back').click();await queue(label).click();};




 const filterShots=fs.mkdtempSync(path.join(os.tmpdir(),'rigr-admin-filters-'));
 const expandFilters=async()=>{const button=page.getByRole('button',{name:/^Filters/});if(await button.getAttribute('aria-expanded')!=='true')await button.click();};
 const clearFilters=async()=>{const button=page.getByRole('button',{name:'Clear filters',exact:true});if(await button.count())await button.first().click();};
 const checkFilterLayout=async name=>{
  for(const width of [320,417,768,1440])for(const language of ['en','hi']){
   await page.setViewportSize({width,height:900});await page.evaluate(language=>window.lang(language),language);await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' filters '+width+' '+language);
   if(width===417&&language==='en'){await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:filterShots+'/'+name+'.png',fullPage:true});}
  }
  await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' filters 200 percent '+JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,14).map(el=>({tag:el.tagName,class:el.className,x:el.getBoundingClientRect().x,width:el.getBoundingClientRect().width,text:el.textContent.slice(0,60)})))));await page.evaluate(()=>document.documentElement.style.fontSize='');
 };
 await open();await row(0).waitFor();await expandFilters();
 await page.getByRole('combobox',{name:'City',exact:true}).selectOption('Delhi');assert.equal(await page.locator('.owner-table-body > [role=row]').count(),2);
 await page.getByRole('combobox',{name:'Business type',exact:true}).selectOption('company');await page.getByText('No matching owners',{exact:true}).waitFor();
 await clearFilters();await row(0).waitFor();await checkFilterLayout('owners');
 await page.getByRole('combobox',{name:'Date range',exact:true}).selectOption('undated');await page.getByText('No matching owners',{exact:true}).waitFor();await clearFilters();
 await openQueue('Machine Requests');await page.locator('.machine-request-row').first().waitFor();await page.evaluate(()=>{fixture.tables.equipment[1].city='Jaipur';fixture.tables.equipment[1].type='Crane';window.emit();});await expandFilters();
 await page.getByRole('combobox',{name:'City',exact:true}).selectOption('Jaipur');await page.waitForFunction(()=>document.querySelectorAll('.machine-request-row').length===1);
 await page.getByRole('combobox',{name:'Machine type',exact:true}).selectOption('Crane');assert.equal(await page.locator('.machine-request-row').count(),1);await checkFilterLayout('machines');await clearFilters();
 await openQueue('Technician Requests');await page.locator('article[data-notification-ref="request-tech0"]').waitFor();
 await page.evaluate(()=>{Object.assign(fixture.tables.technician_requests[0],{urgency:'breakdown'});Object.assign(fixture.tables.technician_requests[1],{city:'Jaipur',urgency:'planned'});fixture.tables.technician_requests[2].status='assigned';fixture.tables.technician_requests.push({...fixture.tables.technician_requests[0],id:'old-tech',city:'Jaipur',status:'declined'});window.emit();});await expandFilters();
 assert.equal(await page.locator('article[data-notification-ref="request-tech0"]').getByRole('button',{name:'Open request',exact:true}).count(),1);
 await page.getByRole('searchbox',{name:'Search technician requests'}).fill('request-tech1');await page.waitForFunction(()=>document.querySelectorAll('article.admin-service-card').length===1);
 await page.getByRole('combobox',{name:'City',exact:true}).selectOption('Jaipur');await clearFilters();
 await page.locator('article[data-notification-ref="request-tech0"]').getByRole('button',{name:'Open request',exact:true}).waitFor();
 await page.getByRole('combobox',{name:'Urgency',exact:true}).selectOption('breakdown');await page.waitForFunction(()=>document.querySelectorAll('article.admin-service-card').length===1);await clearFilters();await checkFilterLayout('technician');
 await page.getByRole('group',{name:'Request status'}).getByRole('button',{name:/^History/}).click();await page.locator('article[data-notification-ref="old-tech"]').waitFor();assert.equal(await page.getByRole('button',{name:'Assign',exact:true}).count(),0);
 await openQueue('Operator Requests');await page.locator('article[data-notification-ref="request-op0"]').waitFor();await page.evaluate(()=>{fixture.tables.operator_requests[0].shift='Day';Object.assign(fixture.tables.operator_requests[1],{shift:'Night',city:'Jaipur'});window.emit();});await expandFilters();
 await page.getByRole('combobox',{name:'Shift',exact:true}).selectOption('Night');await page.waitForFunction(()=>document.querySelectorAll('article.admin-service-card').length===1);
 await page.getByRole('searchbox',{name:'Search operator requests'}).fill('Sharma');assert.equal(await page.locator('article.admin-service-card').count(),1);await checkFilterLayout('operator');await clearFilters();
 await openQueue('Parking Requests');await page.locator('article[data-notification-ref="request-parking0"]').waitFor();await page.evaluate(()=>{fixture.tables.parking_locations.push({id:'west',name:'West yard',city:'Jaipur',active:true,slots:4});fixture.tables.parking_requests[1].location_id='west';window.emit();});await expandFilters();
 await page.locator('article[data-notification-ref="request-parking0"]').getByRole('textbox',{name:/Note to owner/}).fill('Saved while filtering');
 await page.getByRole('searchbox',{name:'Search parking requests'}).fill('West yard');await page.waitForFunction(()=>document.querySelectorAll('article.admin-service-card').length===1);
 await page.getByRole('combobox',{name:'City',exact:true}).selectOption('Jaipur');await page.getByRole('combobox',{name:'Parking location',exact:true}).selectOption('West yard');await checkFilterLayout('parking');await clearFilters();
 assert.equal(await page.locator('article[data-notification-ref="request-parking0"]').getByRole('textbox',{name:/Note to owner/}).inputValue(),'Saved while filtering');
 await page.evaluate(()=>{fixture.tables.parking_requests[1].status='declined';window.emit();});await page.getByRole('group',{name:'Parking request status'}).getByRole('button',{name:/^Declined/}).click();await page.locator('article[data-notification-ref="request-parking1"]').waitFor();assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).count(),0);
 await openQueue('Flagged Chat');await page.evaluate(()=>{fixture.tables.reports=Array.from({length:36},(_,index)=>({id:'report-'+index,author_id:'owner-0',reporter_id:'owner-1',room_id:index===35?'delhi-ncr':'general',message_body:index===35?'Distinct older issue':'Other report '+index,reason:'Spam',created_at:index===35?'2026-01-01':'2026-12-28'}));window.emit();});
 await page.getByRole('searchbox',{name:'Search flagged chat'}).fill('Distinct older issue');await page.getByText('Distinct older issue',{exact:true}).waitFor();assert.equal(await page.locator('.admin-moderation-card').count(),1);await expandFilters();
 await page.getByRole('combobox',{name:'Community',exact:true}).selectOption('Delhi NCR');assert.equal(await page.locator('.admin-moderation-card').count(),1);await checkFilterLayout('chat');await clearFilters();
 assert.equal(await page.locator('.admin-moderation-card').count(),36,'Search includes moderation records past the old 30-row cap');
 await page.getByRole('combobox',{name:'Sort records',exact:true}).selectOption('oldest');assert.match(await page.locator('.admin-moderation-card').first().textContent(),/Distinct older issue/);await clearFilters();
 assert.equal(await page.evaluate(()=>fixture.writes.length),0,'Search, filters and sorting do not write data');
 checks.push('Every queue supports scoped search and expandable date/field filters with reset, counts and sorting; history stays read-only, request cards remain accessible after filtering, older moderation records are searchable, and all six panels reflow in English/Hindi and enlarged text');
 if(process.env.RIGR_QUEUE_FILTERS_ONLY){assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks,screenshots:filterShots},null,2));} else {
 const iconShots=fs.mkdtempSync(path.join(os.tmpdir(),'rigr-admin-3d-'));
 await open();await row(0).waitFor();
 const headerBefore=await page.locator('.admin-topbar').innerHTML();
 const navigationBefore=await page.locator('.tabbar').innerHTML();
 assert.equal(await page.locator('.admin-request-tile .admin-queue-icon').count(),6);
 await page.waitForFunction(()=>[...document.querySelectorAll('.admin-queue-icon')].every(image=>image.complete&&image.naturalWidth===128));
 for(const width of [320,360,390,417,768,1024,1440]) for(const language of ['en','hi']){
  await page.setViewportSize({width,height:900});await page.evaluate(language=>window.lang(language),language);await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'3D icon grid '+width+' '+language);
  const images=page.locator('.admin-queue-icon');assert.equal(await images.count(),6);
  assert.equal(await images.evaluateAll(images=>images.every(image=>image.alt===''&&image.getAttribute('aria-hidden')==='true')),true);
  const layout=()=>page.locator('.admin-request-tile').evaluateAll(tiles=>tiles.map(tile=>{const box=tile.getBoundingClientRect();return [box.x,box.y,box.width,box.height];}));
  const before=await layout();
  await page.evaluate(()=>{window.iconArtwork=[...document.querySelectorAll('.admin-request-icon')].map(slot=>slot.innerHTML);document.querySelectorAll('.admin-request-icon').forEach(slot=>slot.innerHTML='<svg width="16" height="16" aria-hidden="true"></svg>');});
  assert.deepEqual(await layout(),before,'Replacing artwork preserves card geometry '+width+' '+language);
  await page.evaluate(()=>document.querySelectorAll('.admin-request-icon').forEach((slot,index)=>slot.innerHTML=window.iconArtwork[index]));
  if([417,1440].includes(width)&&language==='en')await page.screenshot({path:iconShots+'/queues-'+width+'.png',fullPage:true});
 }
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='200%');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'3D icons at 200 percent text');await page.evaluate(()=>document.documentElement.style.fontSize='');
 for(const label of ['Machine Requests','Technician Requests','Operator Requests','Parking Requests','Flagged Chat','Owner Approvals']){await openQueue(label);assert.equal(await queue(label).getAttribute('aria-pressed'),'true');}
 assert.equal(await page.locator('.admin-topbar').innerHTML(),headerBefore,'Header artwork unchanged');assert.equal(await page.locator('.tabbar').innerHTML(),navigationBefore,'Navigation icons unchanged');
 await page.route('**/icons/admin-queues/chat.webp',route=>route.abort());await open();await openQueue('Flagged Chat');assert.equal(await queue('Flagged Chat').getAttribute('aria-pressed'),'true');await page.unroute('**/icons/admin-queues/chat.webp');
 checks.push('All six 3D images load, preserve card geometry, remain decorative and retain queue navigation, header and tab icons across seven desktop/mobile widths, English/Hindi, 200 percent text and failed-image loading');
 if(process.env.RIGR_QUEUE_ICONS_ONLY){assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks,screenshots:iconShots},null,2));} else {
 const phoneShots=fs.mkdtempSync(path.join(os.tmpdir(),'rigr-phone-display-'));
 await open('staff',417);await page.locator('.staff-mobile-list').waitFor();
 await page.evaluate(()=>{fixture.tables.profiles[0].mobile='919266687051';fixture.tables.profiles[0].contact_mobile='919266687051';window.emit();});
 await page.locator('.staff-mobile-row').filter({hasText:'Sharma Equipments'}).getByText('+91 92666 87051',{exact:true}).waitFor();
 for(const width of [320,417,1440]){
  await page.setViewportSize({width,height:900});
  const search=page.getByPlaceholder('Search name, mobile, email, GST…');
  await search.fill('+91 92666 87051');
  if(width<768){assert.equal(await page.locator('.staff-mobile-row').count(),1);await page.locator('.staff-mobile-row').click();}
  else {assert.equal(await page.locator('.staff-table tbody tr').count(),1);await page.locator('.staff-table tbody tr').getByRole('button',{name:'View',exact:true}).click();}
  await page.locator('.staff-detail-panel').getByText('+91 92666 87051',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Phone details '+width);
  await page.screenshot({path:phoneShots+'/staff-'+width+'.png',fullPage:true});
  if(width<768)await page.getByRole('button',{name:'Back to staff list',exact:true}).click();
  await search.clear();
 }
 await open();await row(0).waitFor();await page.evaluate(()=>{fixture.tables.profiles[0].mobile='919266687051';window.emit();});
 await page.getByRole('searchbox',{name:'Search owners'}).fill('+91 92666 87051');await row(0).waitFor();assert.equal(await page.locator('.owner-table-body > [role=row]').count(),1);
 await review(0);await page.getByText('+91 92666 87051',{exact:true}).waitFor();
 await openQueue('Parking Requests');await page.getByText('Sharma Equipments (+91 92666 87051)',{exact:false}).first().waitFor();
 await openQueue('Technician Requests');await page.getByText('Sharma Equipments (+91 92666 87051)',{exact:false}).first().waitFor();
 await openQueue('Operator Requests');await page.getByText('Sharma Equipments (+91 92666 87051)',{exact:false}).first().waitFor();
 assert.equal(await page.evaluate(()=>fixture.writes.length),0,'Phone display and search do not rewrite saved data');
 checks.push('Staff mobile/desktop lists and details, owner reviews, and parking/operator/technician cards share grouped phone display; raw and formatted search work without data changes');
 if(process.env.RIGR_PHONE_DISPLAY_ONLY){assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks,screenshots:phoneShots},null,2));} else {
 const statusShots=fs.mkdtempSync(path.join(os.tmpdir(),'rigr-owner-status-'));
 await open();await row(0).waitFor();
 await page.evaluate(()=>{
  Object.assign(fixture.tables.profiles[1],{status:'approved',role:'vendor',reviewed_at:'2026-12-27T12:00:00Z'});
  Object.assign(fixture.tables.profiles[2],{status:'rejected',reviewed_at:'2026-12-28T08:00:00Z',reject_reason:'Replace the unreadable applicant identity document and upload the complete business address proof.'});
  Object.assign(fixture.tables.profiles[3],{status:'approved',role:'vendor',reviewed_at:null,city:'',business_type:null});
  fixture.tables.profiles[4].status='draft';
  fixture.tables.profiles.push({...fixture.tables.profiles[0],id:'staff-account',role:'admin',status:'approved'});window.emit();
 });
 const ownerFilters=page.getByRole('group',{name:'Owner status',exact:true});
 const filter=status=>ownerFilters.getByRole('button',{name:new RegExp('^'+status)});
 await page.waitForFunction(()=>document.querySelector('.owner-status-filters .is-pending').textContent.replace(/\s/g,'')==='Pending4');
 assert.equal(await filter('Pending').getAttribute('aria-pressed'),'true');
 assert.match(await filter('Approved').innerText(),/2$/);assert.match(await filter('Rejected').innerText(),/1$/);
 assert.equal(await page.locator('.owner-table-body > [role=row]').count(),4);
 await page.getByRole('searchbox',{name:'Search owners'}).fill('north');await page.getByText('No matching owners',{exact:true}).waitFor();
 await filter('Approved').click();await row(1).waitFor();assert.equal(await page.locator('.owner-table-body > [role=row]').count(),1);assert.match(await filter('Approved').innerText(),/2$/);
 await row(1).getByText('Approved on',{exact:true}).waitFor();assert.equal(await row(1).locator('time').getAttribute('datetime'),'2026-12-27T12:00:00.000Z');
 await row(1).getByRole('button',{name:/^View details/}).click();await page.locator('.owner-review-card').waitFor();
 assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Send back',exact:true}).count(),0);
 await page.getByRole('button',{name:'Open PAN',exact:true}).waitFor();await back();
 assert.equal(await filter('Approved').getAttribute('aria-pressed'),'true');assert.equal(await page.getByRole('searchbox').inputValue(),'north');
 assert.equal(await page.evaluate(()=>document.activeElement.textContent.includes('View details')),true);
 await page.getByRole('searchbox').clear();await row(3).getByText('Approval date not recorded',{exact:true}).waitFor();await row(3).getByText('Business type not provided',{exact:true}).waitFor();assert.match(await row(3).textContent(),/City not provided/);assert.equal(await row(3).locator('time').count(),0);
 for(const width of [320,417,768,1440])for(const language of ['en','hi']){
  await page.setViewportSize({width,height:900});await page.evaluate(language=>window.lang(language),language);await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Approved history width '+width+' '+language);
  await page.screenshot({path:statusShots+'/approved-'+width+'-'+language+'.png',fullPage:true});
  if(width===320){await page.evaluate(()=>document.documentElement.style.fontSize='200%');await page.evaluate(()=>document.fonts.ready);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Owner filters with 200 percent text '+language);
   await page.evaluate(()=>document.documentElement.style.fontSize='');}
 }
 await page.evaluate(()=>window.lang('en'));await filter('Rejected').click();await row(2).getByText('Rejection reason',{exact:true}).waitFor();
 assert.match(await row(2).textContent(),/Replace the unreadable applicant identity document/);
 assert.equal(await row(2).locator('time').getAttribute('datetime'),'2026-12-28T08:00:00.000Z');
 for(const width of [320,417,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Rejected history '+width);
  await page.screenshot({path:statusShots+'/rejected-'+width+'.png',fullPage:true});
 }
 await row(2).getByRole('button',{name:/^View details/}).click();await page.locator('.owner-review-card .owner-rejection-reason').waitFor();
 assert.equal(await page.locator('.owner-review-decision').count(),0);
 await page.evaluate(()=>{fixture.tables.profiles[2].reviewed_at='invalid';fixture.tables.profiles[2].reject_reason='';window.emit();});
 await page.getByText('Rejection date not recorded',{exact:true}).waitFor();await page.getByText('Rejection reason not recorded',{exact:true}).waitFor();await back();
 assert.equal(await filter('Rejected').getAttribute('aria-pressed'),'true');
 await page.evaluate(()=>{fixture.tables.profiles[2].status='pending';window.emit();});
 await page.getByText('No rejected owners',{exact:true}).waitFor();assert.match(await filter('Rejected').innerText(),/0$/);assert.match(await filter('Pending').innerText(),/5$/);
 assert.equal(await page.evaluate(()=>fixture.writes.length),0,'History browsing never changes approval state');
 for(const role of ['kyc','admin']){
  await open(role,417);await page.getByRole('group',{name:'Owner status'}).waitFor();
  assert.equal(await page.locator('.owner-status-filters .btn').count(),3,role);
 }
 await open('moderator',417);assert.equal(await page.getByRole('group',{name:'Owner status'}).count(),0);
 await open('vendor',417);assert.equal(await page.getByRole('group',{name:'Owner status'}).count(),0);
 checks.push('Owner history filters have accurate search-independent counts, exclude staff/drafts, show approval dates and rejection reasons, preserve search/focus, refresh after status changes, and enforce read-only decisions and role access at mobile/desktop English/Hindi sizes');
 if(process.env.RIGR_OWNER_FILTERS_ONLY){assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks,screenshots:statusShots},null,2));process.exitCode=0;} else {
 await open();await row(0).waitFor();await page.waitForFunction(()=>document.querySelector('.admin-pending-badge').textContent.includes('24'));
 assert.equal(await page.locator('.admin-request-tile').count(),6);assert.equal(await page.locator('.owner-review-card').count(),0);assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).count(),0);
 assert.equal(await row(0).getByText('Pending review',{exact:true}).count(),1);assert.equal(await row(2).getByText('Document missing',{exact:true}).count(),1);
 assert.equal(await page.locator('main').getByText('AABPS1234F',{exact:true}).count(),0);
 await page.getByRole('searchbox',{name:'Search owners'}).fill('northLINE');assert.equal(await page.locator('.owner-table-body > [role=row]').count(),1);
 await review(1);assert.equal(await page.locator('.owner-review-card').count(),1);await back();assert.equal(await page.getByRole('searchbox').inputValue(),'northLINE');assert.equal(await page.evaluate(()=>document.activeElement.textContent.includes('Review')),true);
 await page.getByRole('searchbox').fill('nothing-matches');await page.getByText('No matching owners',{exact:true}).waitFor();await page.getByRole('button',{name:'Clear search',exact:true}).click();assert.equal(await page.locator('.owner-table-body > [role=row]').count(),8);
 checks.push('Compact overview, accurate missing-document status, private details behind Review, search, Back and focus restoration');
 await review(0);await page.getByRole('button',{name:'Approve',exact:true}).click();assert.match(dialogs.at(-1),/Open verification checks/i);assert.equal(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='finish_vendor_review').length),0);
 await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Approve',exact:true}).click();await page.getByRole('dialog',{name:'Verify originals'}).getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='finish_vendor_review').length),0);
 await page.evaluate(()=>fixture.holdDecision=true);await page.getByRole('button',{name:'Approve',exact:true}).click();await page.getByRole('dialog',{name:'Verify originals'}).getByRole('button',{name:'Approve vendor',exact:true}).click();
 await page.waitForFunction(()=>fixture.calls.some(c=>c.name==='finish_vendor_review'));assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Owner approvals',exact:true}).isDisabled(),true);
 assert.equal(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='finish_vendor_review').length),1);await page.evaluate(()=>{fixture.holdDecision=false;fixture.releaseDecision();});await page.getByText('Owner approved.',{exact:true}).waitFor();await row(0).waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>fixture.calls.find(c=>c.name==='finish_vendor_review').args),{p_owner:'owner-0',p_attempt:'attempt-0',p_approve:true,p_note:'Original documents and required links verified by staff.'});
 checks.push('Modern approval still requires verification evidence and original-document confirmation; Cancel and duplicate-submit protection work');
 await review(4);assert.equal(await page.getByRole('button',{name:'Send back',exact:true}).isDisabled(),true);await page.getByRole('textbox',{name:'Review note',exact:true}).fill('Upload the complete original address proof.');
 await page.getByRole('button',{name:'Send back',exact:true}).click();assert.match(dialogs.at(-1),/Open verification checks/i);
 await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();await page.getByRole('button',{name:'Send back',exact:true}).click();await page.getByText('Owner sent back for correction.',{exact:true}).waitFor();await row(4).waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>fixture.calls.find(c=>c.args?.p_owner==='owner-4').args.p_note),'Upload the complete original address proof.');
 checks.push('Send back requires a nonempty reason and existing verification gate; the exact reason reaches the existing review RPC');
 await open();await review(2);assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);await back();await review(5);assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);await back();await review(6);assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);await back();
 await review(1);await page.getByRole('button',{name:'Approve',exact:true}).click();await page.getByText('Owner approved.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.writes.find(w=>w.table==='profiles').patch.status),'approved');
 checks.push('Missing proof, invalid GST and invalid PAN still block approval; the existing staff-created/legacy approval path is preserved');
 await open('docs-error');await row(0).waitFor();await page.getByText('Document status is unavailable. Open Review to check this owner.',{exact:false}).waitFor();assert.equal(await page.getByText('Document missing',{exact:true}).count(),0);
 await review(0);await page.getByRole('button',{name:'Verification checks',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isEnabled(),true);await back();
 await page.evaluate(()=>fixture.failOverviewDocs=false);await page.getByRole('button',{name:'Retry documents',exact:true}).click();await row(2).getByText('Document missing',{exact:true}).waitFor();
 await page.evaluate(()=>fixture.failSelectedDocs=true);await review(0);await page.getByText('Could not load owner documents.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);await page.evaluate(()=>fixture.failSelectedDocs=false);await page.getByRole('button',{name:'Retry',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.owner-review-card [role=alert]'));
 checks.push('Overview and per-owner document failures show actionable retries without false missing-document or approval states');
 await open('truncated');await row(0).getByText('Check documents',{exact:true}).waitFor();assert.equal(await page.getByText('Document missing',{exact:true}).count(),0);await review(0);assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isEnabled(),true);
 await open('loading');await row(0).getByText('Loading documents…',{exact:true}).waitFor();assert.equal(await page.getByText('Document missing',{exact:true}).count(),0);await page.evaluate(()=>{fixture.holdDocuments=false;fixture.documentWaiters.forEach(resolve=>resolve());});await row(2).getByText('Document missing',{exact:true}).waitFor();
 await open('owner-error');await page.getByText('Could not load owner applications.',{exact:false}).waitFor();await page.getByText('Counts unavailable',{exact:true}).waitFor();assert.equal(await page.getByText('No owners awaiting review',{exact:true}).count(),0);
 await page.evaluate(()=>fixture.failOwners=false);await page.getByRole('button',{name:'Retry',exact:true}).click();await row(0).waitFor();await page.getByRole('button',{name:'Retry counts',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.admin-pending-badge').textContent.includes('24'));
 await open('empty');await page.getByText('No owners awaiting review',{exact:true}).waitFor();assert.match(await page.locator('.admin-pending-badge').innerText(),/0/);
 checks.push('Loading, genuine empty queues and failed owner/count requests remain distinct; retries restore real counts');
 for(const [role,tiles,canAdd,staffLink] of [['kyc',1,false,false],['moderator',1,false,false],['admin',6,true,false],['normal',6,true,true]]){
  await open(role);await page.locator('.admin-request-tile').first().waitFor();assert.equal(await page.locator('.admin-request-tile').count(),tiles,role);assert.equal(await page.getByRole('button',{name:/New Registration/i}).count(),canAdd?1:0,role);assert.equal(await page.getByRole('link',{name:'Staff',exact:true}).count(),staffLink?1:0,role);
  if(role==='kyc')assert.equal(await page.evaluate(()=>fixture.selects.some(q=>q.table==='equipment')),false);
 }
 for(const mode of ['mfa','signed-out']){await open(mode);assert.equal(await page.locator('.admin-request-tile').count(),0);assert.equal(await page.evaluate(()=>fixture.selects.some(q=>q.table==='profiles')),false);}
 await open('vendor');assert.equal(await page.locator('.owner-approval-table').count(),0);assert.equal(await page.locator('.admin-request-tile').count(),0);
 checks.push('Super admin/admin/KYC/moderator/vendor views retain their queue, registration and staff-navigation permissions');
 await open('notification');await page.locator('.owner-review-card').waitFor();assert.match(await page.locator('.owner-review-identity').innerText(),/Northline/);
 await open();await page.getByRole('button',{name:/New Registration/i}).click();await page.getByRole('dialog',{name:/New Registration/i}).waitFor();await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
 for(const label of ['Machine Requests','Technician Requests','Operator Requests','Parking Requests','Flagged Chat','Owner Approvals']){await openQueue(label);await page.waitForFunction(label=>[...document.querySelectorAll('.admin-request-tile')].some(n=>n.getAttribute('aria-pressed')==='true'&&n.textContent.toLowerCase().includes(label.toLowerCase())),label);}
 checks.push('Notification deep links open the correct review; registration dialog and all six existing queue views still open');
 await open();await openQueue('Machine Requests');await page.locator('article[data-notification-ref="machine-0"]').getByRole('button',{name:/^Review /}).click();const machine=page.locator('article[data-notification-ref="machine-0"]');await machine.getByRole('button',{name:'Set live',exact:true}).click();await page.waitForFunction(()=>fixture.tables.equipment[0].status==='live');
 await page.getByRole('button',{name:'Machine requests',exact:true}).click();await page.locator('article[data-notification-ref="machine-1"]').getByRole('button',{name:/^Review /}).click();const correction=page.locator('article[data-notification-ref="machine-1"]');await correction.getByRole('button',{name:'Send back',exact:true}).click();assert.equal(await page.evaluate(()=>fixture.tables.equipment[1].status),'pending');await correction.getByRole('textbox',{name:'Reason',exact:true}).fill('Replace the unreadable proof.');await correction.getByRole('button',{name:'Send back',exact:true}).click();await page.waitForFunction(()=>fixture.tables.equipment[1].status==='rejected');
 await openQueue('Technician Requests');const tech=page.locator('article[data-notification-ref="request-tech0"]');await tech.getByRole('button',{name:'Open request',exact:true}).click();await tech.getByRole('textbox',{name:/Technician name/}).fill('Sample Technician');await tech.getByRole('button',{name:'Assign technician',exact:true}).click();await page.waitForFunction(()=>fixture.tables.technician_requests[0].status==='assigned');
 await openQueue('Operator Requests');await page.locator('article[data-notification-ref="request-op0"]').getByRole('button',{name:'Operator provided',exact:true}).click();await page.waitForFunction(()=>fixture.tables.operator_requests[0].status==='provided');
 await openQueue('Parking Requests');await page.locator('article[data-notification-ref="request-parking0"]').getByRole('button',{name:'Approve',exact:true}).click();await page.waitForFunction(()=>fixture.tables.parking_requests[0].status==='approved');
 checks.push('Existing machine approval/correction, technician assignment through the tracking RPC, operator fulfilment and parking approval retain their actions');
 await open('staff');await page.locator('.admin-staff-panel').waitFor();assert.equal(await page.locator('.admin-request-grid').count(),0);await open('settings');await page.getByRole('heading',{name:/Parking/i}).first().waitFor();
 await open();await review(0);const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'Open PAN',exact:true}).click();const popup=await popupPromise;await popup.waitForURL('**/sample.pdf');await popup.close();assert.deepEqual(await page.evaluate(()=>fixture.calls.find(c=>c.name==='doc-url').args),{bucket:'owner-docs',path:'owner-0/pan.pdf'});
 checks.push('Staff/settings routes and the server-authorized original-document preview remain available');await back();

 await review(0);await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();await page.evaluate(()=>fixture.failDecision=true);await page.getByRole('button',{name:'Approve',exact:true}).click();await page.getByRole('dialog',{name:'Verify originals'}).getByRole('button',{name:'Approve vendor',exact:true}).click();await page.waitForFunction(()=>fixture.calls.some(c=>c.name==='finish_vendor_review'));await page.waitForFunction(()=>document.querySelector('.owner-review-decision button')?.disabled===false);
 assert.match(dialogs.at(-1),/could not be saved/i);assert.equal(await page.evaluate(()=>fixture.tables.profiles[0].status),'pending');assert.equal(await page.getByText('Owner approved.',{exact:true}).count(),0);
 checks.push('A rejected decision request keeps the owner pending and never displays a success message');

 await open();await review(0);await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Check document type',{exact:true}).waitFor();
 const documentRow=kind=>page.locator('[data-review-document="'+kind+'"]');
 assert.equal(await documentRow('address').getByRole('button',{expanded:true}).count(),1);
 assert.equal(await page.locator('.owner-technical-details pre').isVisible(),false);
 await documentRow('pan').locator('.owner-document-toggle').click();await documentRow('pan').getByText('Additional Sample Applicant',{exact:true}).waitFor();
 await documentRow('cheque').locator('.owner-document-toggle').click();await documentRow('cheque').getByText('HDFC0000341',{exact:true}).waitFor();await documentRow('cheque').getByText('3456',{exact:true}).waitFor();
 assert.equal((await page.locator('.owner-review-card').textContent()).includes('1234567890123456'),false,'Full account numbers stay out of the rendered and technical content');
 await page.locator('.owner-technical-details > summary').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.owner-technical-details pre').isVisible(),true);
 const metadata=JSON.parse(await page.locator('.owner-technical-details pre').textContent());assert.equal(metadata.documents[0].model,'gpt-5.4-mini:upright-pages-v1:registration-v3');assert.equal(metadata.documents[0].cache_hit,true);assert.deepEqual(metadata.documents.find(d=>d.kind==='address').checks.issues,['document_type_mismatch']);
 await page.keyboard.press('Enter');assert.equal(await page.locator('.owner-technical-details pre').isVisible(),false);
 await documentRow('pan').locator('.owner-document-toggle').click();assert.equal(await documentRow('pan').locator('.owner-document-toggle').getAttribute('aria-expanded'),'false');
 const originalPopup=page.waitForEvent('popup');await documentRow('pan').getByRole('button',{name:'Open PAN',exact:true}).click();const openedOriginal=await originalPopup;await openedOriginal.waitForURL('**/sample.pdf');await openedOriginal.close();assert.equal(await documentRow('pan').locator('.owner-document-toggle').getAttribute('aria-expanded'),'false');
 checks.push('Document warnings auto-expand; PAN second reading, IFSC, masked account ending, technical metadata and separate original-file controls are preserved');

 await open();await page.evaluate(()=>{const row=fixture.tables.kyc_document_extractions.find(r=>r.document_id==='owner-0-address');row.checks.issues=['uncertain_extraction','ifsc_missing_or_invalid','unfamiliar_future_flag'];row.extracted.uncertain_fields=['holder_name'];Object.assign(fixture.tables.vendor_review_attempts[0].verification_report,{reasonCodes:['PAN_NAME_CONFLICT'],previous_issue:'Previous correction details',current_issue:'Current review details',comparisons:{bank_title:'mismatch'}});});await review(0);await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Check uncertain text',{exact:true}).waitFor();await page.getByText('Check IFSC reading',{exact:true}).waitFor();await page.getByText('unfamiliar future flag',{exact:true}).waitFor();await page.getByText('Previous correction details',{exact:true}).waitFor();await page.getByText('Current review details',{exact:true}).waitFor();
 checks.push('Known and future warning codes, registration comparisons and previous/current correction context remain readable without asserting document authenticity');

 for(const field of ['failExtraction','failAttempts','failSecondRead']){
  await open();await page.evaluate(field=>fixture[field]=true,field);await review(0);await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.locator('.owner-checks-error').waitFor();
  assert.equal(await documentRow('pan').getByText('Checks unavailable',{exact:true}).count(),1);assert.equal(await documentRow('pan').getByText('Not uploaded',{exact:true}).count(),0);
  if(field!=='failExtraction'){await page.getByRole('button',{name:'Approve',exact:true}).click();assert.match(dialogs.at(-1),field==='failAttempts'?/retry checks before deciding/i:/retry checks before approving/i);}
  assert.equal(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='finish_vendor_review').length),0);
  await page.evaluate(field=>fixture[field]=false,field);await page.getByRole('button',{name:'Retry checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();assert.equal(await page.locator('.owner-checks-error').count(),0);
 }
 await open('normal',390);await review(0);
 await page.getByLabel('Review note').fill('Replace the PAN card.');
 await page.getByRole('button',{name:'Send back',exact:true}).click();
 assert.match(dialogs.at(-1),/open verification checks/i);
 await page.evaluate(()=>fixture.failSecondRead=true);
 await page.getByRole('button',{name:'Verification checks',exact:true}).click();
 await page.getByText('The additional PAN reading is unavailable. Retry checks before approving.',{exact:true}).waitFor();
 await page.getByText('Non-GST application',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('Review note').inputValue(),'Replace the PAN card.');
 await page.getByRole('button',{name:'Send back',exact:true}).click();
 await page.getByText('Owner sent back for correction.',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='finish_vendor_review').map(c=>c.args)),[
  {p_owner:'owner-0',p_attempt:'attempt-0',p_approve:false,p_note:'Replace the PAN card.'}
 ]);
 checks.push('On mobile, Send back preserves the note and uses the saved attempt when the additional PAN reading is unavailable');
 checks.push('Extraction, attempt and secondary PAN-service outages show retryable check failures; failed evidence loads do not silently authorize modern approvals');

 await open();await review(0);await page.evaluate(()=>fixture.holdExtraction=true);await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.waitForFunction(()=>fixture.extractionWaiters?.length>0);
 await page.evaluate(()=>{fixture.tables.kyc_documents.find(d=>d.id==='owner-0-address').path='owner-0/replaced-address.pdf';window.emit();});await page.getByRole('button',{name:'Verification checks',exact:true}).waitFor();
 await page.evaluate(()=>{fixture.holdExtraction=false;fixture.extractionWaiters.forEach(resolve=>resolve());});await page.waitForTimeout(50);assert.equal(await page.locator('.owner-registration-checks').count(),0);await page.getByRole('button',{name:'Approve',exact:true}).click();assert.match(dialogs.at(-1),/Open verification checks/i);
 await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();assert.equal(await documentRow('address').getByText('Not extracted or file replaced',{exact:true}).count(),1);
 await page.evaluate(()=>{const extraction=fixture.tables.kyc_document_extractions.find(d=>d.document_id==='owner-0-address');extraction.source_path='owner-0/replaced-address.pdf';extraction.extracted.holder_name='Replacement Holder';fixture.tables.vendor_review_attempts[0].id='attempt-replacement';});await page.getByRole('button',{name:'Refresh checks',exact:true}).click();await documentRow('address').getByText('Replacement Holder',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Approve',exact:true}).click();await page.getByRole('dialog',{name:'Verify originals'}).getByRole('button',{name:'Approve vendor',exact:true}).click();await page.getByText('Owner approved.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.find(c=>c.name==='finish_vendor_review').args.p_attempt),'attempt-replacement');
 await open();await review(0);await page.evaluate(()=>fixture.holdExtraction=true);await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.waitForFunction(()=>fixture.extractionWaiters?.length>0);await back();await review(1);await page.evaluate(()=>{fixture.holdExtraction=false;fixture.extractionWaiters.forEach(resolve=>resolve());});await page.waitForTimeout(50);assert.equal(await page.locator('.owner-registration-checks').count(),0);assert.equal(await page.evaluate(()=>fixture.writes.filter(w=>w.table==='audit_log'&&w.patch.action==='view_verification_checks').length),0);
 checks.push('A replaced file or abandoned review discards late extraction responses and prior attempt state; refresh submits only the current review attempt');

 await open();await review(0);await page.evaluate(()=>fixture.failDocUrl=true);await documentRow('pan').getByRole('button',{name:'Open PAN',exact:true}).click();await page.getByRole('dialog',{name:'Uploaded document'}).getByText('Document link temporarily unavailable.',{exact:true}).waitFor();await page.getByRole('dialog',{name:'Uploaded document'}).getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.evaluate(()=>fixture.tables.profiles[0].status),'pending');
 await back();await review(2);assert.equal(await documentRow('address').getByRole('button',{name:/^Open /}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);
 checks.push('Document-link failures remain visible, missing originals cannot open and missing required proofs still block approval');

 await open();await openQueue('Machine Requests');const machineRow=id=>page.locator('.machine-request-row[data-notification-ref="machine-'+id+'"]');
 await machineRow(0).waitFor();assert.equal(await page.getByRole('button',{name:'Set live',exact:true}).count(),0);
 await page.getByRole('searchbox',{name:'Search machines'}).fill('no machine');await page.getByText('No matching machines.',{exact:true}).waitFor();await page.getByRole('searchbox',{name:'Search machines'}).fill('Delhi');
 await machineRow(0).getByRole('button',{name:/^Review /}).click();await page.getByText('No photos uploaded.',{exact:true}).waitFor();await page.getByText('No ownership documents uploaded.',{exact:true}).waitFor();
 await page.locator('.machine-review-upload summary').click();await page.evaluate(()=>fixture.holdUpload=true);
 const pdf=Buffer.from('%PDF-1.4 sample ownership file for browser fixture');
 await page.locator('.adm-mc-files input[type=file]').nth(1).setInputFiles({name:'ownership.pdf',mimeType:'application/pdf',buffer:pdf});await page.waitForFunction(()=>fixture.calls.some(c=>c.name==='upload'));
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Machine Requests'&&button.disabled||button.textContent.trim()==='Machine requests'&&button.disabled));assert.equal(await page.getByRole('button',{name:'Machine requests',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Set live',exact:true}).isDisabled(),true);
 await page.evaluate(()=>{fixture.holdUpload=false;fixture.releaseUpload();});await page.getByRole('button',{name:'Open Registration certificate',exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.find(c=>c.name==='upload').size),pdf.length);
 await page.getByRole('button',{name:'Open Registration certificate',exact:true}).click();await page.getByRole('dialog',{name:'Registration certificate',exact:true}).locator('iframe').waitFor();await page.getByRole('dialog',{name:'Registration certificate',exact:true}).getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.evaluate(()=>fixture.calls.find(c=>c.name==='doc-url').args.bucket),'machine-photos');
 await page.evaluate(()=>fixture.failUpload=true);await page.locator('.adm-mc-files input[type=file]').nth(2).setInputFiles({name:'insurance.pdf',mimeType:'application/pdf',buffer:pdf});await page.waitForFunction(()=>fixture.calls.filter(c=>c.name==='upload').length===2);await page.waitForTimeout(100);assert.match(dialogs.at(-1),/Upload Failed/i);assert.equal(await page.getByRole('button',{name:'Open Insurance',exact:true}).count(),0);
 await page.evaluate(()=>fixture.failUpload=false);await page.locator('.adm-mc-files input[type=file]').nth(2).setInputFiles({name:'insurance.pdf',mimeType:'application/pdf',buffer:pdf});await page.getByRole('button',{name:'Open Insurance',exact:true}).waitFor();
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64');await page.locator('.adm-mc-files input[type=file]').first().setInputFiles({name:'machine.png',mimeType:'image/png',buffer:png});await page.getByRole('button',{name:'Open photo',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixture.tables.equipment[0].status),'pending');
 await page.evaluate(()=>{fixture.tables.equipment_proofs.push({id:'pending-rc',equipment_id:'machine-0',kind:'rc_pending',path:'replacement.pdf'});window.emit();});await page.getByText('RC update pending',{exact:false}).waitFor();await page.locator('.machine-review-section').getByRole('button',{name:'Approve',exact:true}).click();await page.waitForFunction(()=>fixture.tables.equipment_proofs.find(p=>p.id==='pending-rc')?.kind==='rc');
 await page.evaluate(()=>{fixture.tables.equipment_proofs.push({id:'pending-insurance',equipment_id:'machine-0',kind:'insurance_pending',path:'replacement-insurance.pdf'});window.emit();});await page.getByText('INSURANCE update pending',{exact:false}).waitFor();await page.locator('.machine-review-section').getByRole('button',{name:'Reject',exact:true}).click();await page.waitForFunction(()=>!fixture.tables.equipment_proofs.some(p=>p.id==='pending-insurance'));
 await page.evaluate(()=>fixture.failMachineDecision=true);await page.getByRole('button',{name:'Set live',exact:true}).click();await page.getByText('Machine decision failed. Retry.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.tables.equipment[0].status),'pending');
 await page.evaluate(()=>{fixture.failMachineDecision=false;fixture.holdMachineDecision=true;});await page.getByRole('button',{name:'Set live',exact:true}).click();await page.waitForFunction(()=>!!fixture.releaseMachineDecision);assert.equal(await page.getByRole('button',{name:'Set live',exact:true}).isDisabled(),true);await page.evaluate(()=>{fixture.holdMachineDecision=false;fixture.releaseMachineDecision();});await page.waitForFunction(()=>fixture.tables.equipment[0].status==='live');await page.getByRole('button',{name:'Machine requests',exact:true}).click();assert.equal(await page.getByRole('searchbox',{name:'Search machines'}).inputValue(),'Delhi');const statusFilters=page.getByRole('group',{name:'Machine status'});
 const pendingFilter=statusFilters.getByRole('button',{name:/^Pending/});
 const liveFilter=statusFilters.getByRole('button',{name:/^Live/});
 assert.equal(await pendingFilter.getAttribute('aria-pressed'),'true');
 await machineRow(0).waitFor({state:'hidden'});
 await liveFilter.press('Enter');await machineRow(0).waitFor();
 assert.match(await liveFilter.innerText(),/1$/);
 const machineSearch=page.getByRole('searchbox',{name:'Search machines'});
 await machineSearch.fill('no matching machine');
 await page.getByText('No matching machines.',{exact:true}).waitFor();
 assert.match(await liveFilter.innerText(),/1$/);
 await machineSearch.clear();await machineRow(0).waitFor();
 await page.evaluate(()=>{
  Object.assign(fixture.tables.equipment[1],{status:'rejected',reject_reason:'Replace the unreadable proof.'});
  fixture.tables.equipment[2].status='draft';
  for(let index=10; index<31; index++) fixture.tables.equipment.push({...fixture.tables.equipment[0],id:'machine-'+index,make_model:'Live sample '+index});
  window.emit();
 });
 await statusFilters.getByRole('button',{name:/^Rejected/}).click();
 await machineRow(1).getByText('Replace the unreadable proof.',{exact:true}).waitFor();
 await statusFilters.getByRole('button',{name:/^Draft/}).click();
 await machineRow(2).waitFor();
 await statusFilters.getByRole('button',{name:/^Live/}).click();
 await machineRow(30).waitFor();
 await machineRow(0).getByRole('button',{name:/^Review /}).click();
 await page.getByRole('button',{name:'Machine requests',exact:true}).click();
 assert.equal(await liveFilter.getAttribute('aria-pressed'),'true');
 checks.push('Machine list/search and review preserve originals, photo/PDF uploads, upload retry and pending-only state; busy uploads block leaving/deciding, replacement documents approve/reject, failed decisions stay pending and duplicate actions are disabled');
 const snapshotDirectory=process.env.RIGR_SCREENSHOT_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'rigr-admin-dashboard-'));fs.mkdirSync(snapshotDirectory,{recursive:true});
 await open();await row(0).getByText('Pending review',{exact:true}).waitFor();
 for(const width of [390,1440]){await page.setViewportSize({width,height:900});await page.screenshot({path:snapshotDirectory+'/design-'+width+'.png',fullPage:true});}
 await open();await row(0).waitFor();await page.evaluate(()=>{fixture.tables.profiles[0].business_name='A very long business name for equipment and construction services that must wrap safely';window.emit();});await page.waitForTimeout(250);
 const out=snapshotDirectory;fs.mkdirSync(out,{recursive:true});
 for(const width of [320,360,375,390,414,768,1024,1280,1440])for(const language of ['en','hi']){
  await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),language);await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,language+' '+width);
  assert.equal(await page.locator('.owner-table-row [role=cell]').evaluateAll(cells=>cells.some(cell=>cell.getBoundingClientRect().width>innerWidth)),false,language+' cells '+width);
  const ratios=await page.locator('.owner-new-registration,.owner-review-action,.owner-status').evaluateAll(elements=>{
   const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
   return elements.map(el=>{const foreground=getComputedStyle(el).color.match(/[\d.]+/g).map(Number).slice(0,3);let parent=el,bg;while(parent){const parts=getComputedStyle(parent).backgroundColor.match(/[\d.]+/g).map(Number);if(parts.length===3||parts[3]===1){bg=parts.slice(0,3);break;}parent=parent.parentElement;}bg??=[255,255,255];const a=luminance(foreground),b=luminance(bg);return(Math.max(a,b)+.05)/(Math.min(a,b)+.05);});
  });assert.ok(ratios.every(ratio=>ratio>=4.5),language+' text contrast '+width+' '+ratios.join(','));

  if([390,1440].includes(width)&&language==='en')await page.screenshot({path:out+'/overview-'+width+'.png',fullPage:true});
 }
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:390,height:900});await review(0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:out+'/review-mobile.png',fullPage:true});

 await page.getByRole('button',{name:'Verification checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();
 for(const width of [320,360,375,390,414,768,1024,1280,1440])for(const language of ['en','hi']){
  await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),language);await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Detailed review '+language+' '+width);
  for(const selector of ['.owner-review-decision','.owner-documents-panel']){const element=page.locator(selector);if(await element.count()){const box=await element.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1,selector+' '+width);}}
  const columns=await page.locator('.owner-review-layout').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);assert.equal(columns,width>=1100?2:1,'Review columns '+width);
  if(language==='en'&&[390,1440].includes(width))await page.screenshot({path:out+'/owner-review-'+width+'.png',fullPage:true});
 }
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Detailed review 200 percent text reflows');await page.evaluate(()=>document.documentElement.style.fontSize='');
 checks.push('Expanded owner review tested in English/Hindi at nine mobile/tablet/desktop widths, with 200 percent text reflow');
 await back();await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='200%');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'200 percent text reflows');
 assert.equal(await page.locator('.admin-request-label').evaluateAll(nodes=>nodes.some(node=>node.scrollWidth>node.clientWidth+1)),false,'Queue labels stay readable at 200 percent');
 await page.evaluate(()=>document.documentElement.style.fontSize='');await review(0);
 for(const width of [320,390]){await page.setViewportSize({width,height:541});await page.getByRole('button',{name:'Send back',exact:true}).scrollIntoViewIfNeeded();await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));const action=await page.getByRole('button',{name:'Send back',exact:true}).boundingBox(),bar=await page.locator('.tabbar').boundingBox();assert.ok(action.y+action.height<bar.y,'Review actions stay above the fixed navigation');}
 checks.push('Keyboard focus, normal-text contrast and bottom navigation clearance checked');
 checks.push('English/Hindi overview tested at 320/360/375/390/414/768/1024/1280/1440px with long names; mobile detailed review remains usable');

 await open();await openQueue('Machine Requests');const addMachineAction=page.getByRole('button',{name:'+ Add machine',exact:true});assert.equal(await addMachineAction.evaluate(el=>el.classList.contains('primary')),true);await addMachineAction.click();await page.getByRole('dialog',{name:'Add machine for an owner'}).waitFor();await page.getByRole('dialog',{name:'Add machine for an owner'}).getByRole('button',{name:'Close',exact:true}).click();
 await page.evaluate(()=>{fixture.tables.equipment[0].make_model='Long machine name for construction and equipment rental services (2026)';fixture.tables.equipment[0].review_note='Please check the replacement ownership documents.';fixture.tables.equipment[0].reg_number='HR55AB1234';fixture.tables.equipment[0].serial_number='SERIAL-2026-1234567890';fixture.tables.equipment_photos=[0,1,2].map(i=>({id:'photo-'+i,equipment_id:'machine-0',path:'photo-'+i+'.png'}));fixture.tables.equipment_proofs=[{id:'rc',equipment_id:'machine-0',kind:'rc',path:'rc.pdf'}];window.emit();});
 await page.waitForTimeout(750);
 for(const width of [320,360,390,414,768,1024,1280,1440])for(const lang of ['en','hi']){
  await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),lang);await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Machine list '+lang+' '+width);
 }
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:390,height:900});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:out+'/machine-list-mobile.png',fullPage:true});
 await page.locator('.machine-request-row[data-notification-ref="machine-0"] button').click();await page.locator('.machine-review-photos img').first().waitFor();
 for(const width of [320,360,390,414,768,1024,1280,1440])for(const lang of ['en','hi']){
  await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),lang);await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Machine review '+lang+' '+width);assert.equal(await page.locator('.machine-review-layout').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width>=1100?2:1);
  if(lang==='en'&&[390,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:out+'/machine-detail-'+width+'.png',fullPage:true});}
 }
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:320,height:541});await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Machine review text resize');await page.evaluate(()=>document.documentElement.style.fontSize='');await page.getByRole('button',{name:'Send back',exact:true}).scrollIntoViewIfNeeded();await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));const machineAction=await page.getByRole('button',{name:'Send back',exact:true}).boundingBox(),machineNav=await page.locator('.tabbar').boundingBox();assert.ok(machineAction.y+machineAction.height<machineNav.y,'Machine decisions clear navigation');
 for(const [table,copy] of [['equipment_photos','Could not load photos.'],['equipment_proofs','Could not load ownership documents.']]){await page.evaluate(table=>{fixture.failMachineTable=table;window.emit();},table);await page.getByText(copy,{exact:false}).waitFor();await page.evaluate(()=>fixture.failMachineTable='');await page.getByText(copy,{exact:false}).getByRole('button',{name:'Retry',exact:true}).click();await page.getByText(copy,{exact:false}).waitFor({state:'detached'});}

 await page.setViewportSize({width:390,height:700});await page.getByRole('button',{name:'Open photo',exact:true}).first().click();const gallery=page.getByRole('dialog',{name:'Machine photos',exact:true});await gallery.getByRole('img',{name:'Machine photo 1',exact:true}).waitFor();assert.equal(await gallery.getByText('1 / 3',{exact:true}).count(),1);
 await gallery.getByRole('button',{name:'Next photo',exact:true}).click();await gallery.getByRole('img',{name:'Machine photo 2',exact:true}).waitFor();await gallery.press('ArrowRight');await gallery.getByRole('img',{name:'Machine photo 3',exact:true}).waitFor();await gallery.press('ArrowLeft');await gallery.getByRole('img',{name:'Machine photo 2',exact:true}).waitFor();
 await gallery.locator('.machine-media-stage').evaluate(el=>{el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[new Touch({identifier:1,target:el,clientX:250,clientY:150})]}));el.dispatchEvent(new TouchEvent('touchend',{bubbles:true,changedTouches:[new Touch({identifier:1,target:el,clientX:90,clientY:155})]}));});await gallery.getByRole('img',{name:'Machine photo 3',exact:true}).waitFor();
 assert.equal(await gallery.locator('img').evaluate(el=>getComputedStyle(el).objectFit),'contain');for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:700});const box=await gallery.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.height<=700,'Media fits '+width);}
 await gallery.screenshot({path:out+'/photo-modal.png'});await gallery.press('Escape');await gallery.waitFor({state:'detached'});assert.equal(await page.getByRole('button',{name:'Open photo',exact:true}).first().evaluate(el=>document.activeElement===el),true);
 await page.evaluate(()=>fixture.failDocUrl=true);await page.getByRole('button',{name:'Open Registration certificate',exact:true}).click();const docPreview=page.getByRole('dialog',{name:'Registration certificate',exact:true});await docPreview.getByRole('alert').waitFor();await page.evaluate(()=>fixture.failDocUrl=false);await docPreview.getByRole('button',{name:'Retry',exact:true}).click();await docPreview.locator('iframe').waitFor();await docPreview.screenshot({path:out+'/document-modal.png'});assert.equal(await docPreview.getByRole('link',{name:'Open original',exact:true}).getAttribute('href'),'https://admin.fixture.invalid/sample.pdf');await docPreview.getByRole('button',{name:'Close',exact:true}).click();
 checks.push('Photo modal supports next/previous buttons, keyboard arrows, swipe, full-image fit, Escape and focus restoration; document modal embeds originals with authorized-link retry and fallback across mobile/desktop widths');
 checks.push('Machine create dialog, list and detail tested at eight widths in English/Hindi; long content, two-column desktop, 200 percent text, navigation clearance and photo/proof service retries passed');

 await open('signed-out',390);await page.getByRole('heading',{name:'Welcome Back, Admin',exact:true}).waitFor();assert.equal(await page.locator('.auth-page > header.topbar .brand img').getAttribute('src'),'/rigr-logo-white.svg');assert.equal(await page.locator('.admin-signin .staff-signin-tabs svg').count(),2);assert.equal(await page.locator('.admin-signin-security svg').count(),1);
 for(const width of [320,360,390,412,768,1024,1440])for(const language of ['en','hi']){await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),language);await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Admin sign-in '+language+' '+width);assert.equal(await page.locator('.staff-signin-tabs button').evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().height>=44)),true);if(language==='en'&&[390,1440].includes(width))await page.screenshot({path:out+'/admin-login-'+width+'.png',fullPage:true});}
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:390,height:700});await page.getByLabel('Work email',{exact:true}).fill('admin@example.com');await page.getByLabel('Password',{exact:true}).fill('Example-pass-123');await page.getByRole('button',{name:'Show password',exact:true}).click();assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'text');await page.getByRole('button',{name:'Hide password',exact:true}).click();assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'password');
 await page.evaluate(()=>fixture.failLogin=true);await page.getByRole('button',{name:'Sign In to Console',exact:true}).click();await page.getByRole('alert').filter({hasText:/Email or password is not correct/i}).waitFor();
 await page.evaluate(()=>{fixture.failLogin=false;fixture.holdLogin=true;});await page.getByRole('button',{name:'Sign In to Console',exact:true}).click();await page.waitForFunction(()=>!!fixture.releaseLogin);assert.equal(await page.getByRole('button',{name:'Email & Pass',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Mobile & OTP',exact:true}).isDisabled(),true);await page.evaluate(()=>{fixture.holdLogin=false;fixture.releaseLogin();});await page.getByRole('button',{name:'Sign In to Console',exact:true}).waitFor();assert.deepEqual(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='staffLogin').at(-1)),{name:'staffLogin',email:'admin@example.com',password:'Example-pass-123'});
 await page.getByRole('button',{name:'Mobile & OTP',exact:true}).click();await page.getByLabel('Mobile number',{exact:true}).fill('123');await page.getByRole('button',{name:'Send code',exact:true}).click();await page.getByRole('alert').filter({hasText:/valid 10-digit/i}).waitFor();await page.getByLabel('Mobile number',{exact:true}).fill('9876543210');await page.getByRole('button',{name:'Send code',exact:true}).click();await page.getByRole('alert').filter({hasText:/Not authorised/i}).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='sendOtp').length),0);
 await page.evaluate(()=>fixture.tables.profiles.push({id:'admin-fixture',role:'admin',mobile:'919876543210'}));await page.getByRole('button',{name:'Send code',exact:true}).click();await page.getByLabel('6-character WhatsApp code',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Resend code',exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('Mobile number',{exact:true}).isDisabled(),true);await page.getByLabel('6-character WhatsApp code',{exact:true}).fill('ZZZ999');await page.getByRole('alert').filter({hasText:/Invalid code/i}).waitFor();await page.getByLabel('6-character WhatsApp code',{exact:true}).fill('abc123');await page.waitForFunction(()=>fixture.calls.some(c=>c.name==='verifyOtp'&&c.code==='ABC123'));assert.equal(await page.evaluate(()=>fixture.calls.find(c=>c.name==='sendOtp').mobile),'919876543210');
 await page.getByRole('button',{name:'Email & Pass',exact:true}).click();assert.equal(await page.getByLabel('Work email',{exact:true}).inputValue(),'admin@example.com');await page.getByRole('button',{name:'Forgot password?',exact:true}).click();await page.getByRole('heading',{name:'Reset admin password',exact:true}).waitFor();assert.equal(await page.getByLabel('Registered email',{exact:true}).inputValue(),'admin@example.com');await page.getByRole('button',{name:'Send',exact:true}).click();await page.getByRole('status').filter({hasText:/check your inbox/i}).waitFor();await page.getByLabel('Enter the OTP sent to your Gmail',{exact:true}).fill('999999');await page.getByRole('button',{name:'Submit',exact:true}).click();await page.getByRole('alert').filter({hasText:/Invalid email code/i}).waitFor();await page.getByLabel('Enter the OTP sent to your Gmail',{exact:true}).fill('012345');await page.getByRole('button',{name:'Submit',exact:true}).click();await page.getByLabel('Authenticator app code',{exact:true}).fill('111111');await page.getByRole('button',{name:'Verify authenticator code',exact:true}).click();await page.getByRole('alert').filter({hasText:/Invalid authenticator/i}).waitFor();await page.getByLabel('Authenticator app code',{exact:true}).fill('654321');await page.getByRole('button',{name:'Verify authenticator code',exact:true}).click();await page.getByLabel('New password',{exact:true}).fill('New-password-123');await page.getByLabel('Confirm new password',{exact:true}).fill('Different-pass-123');await page.getByRole('button',{name:'Save new password',exact:true}).click();await page.getByRole('alert').filter({hasText:/Passwords do not match/i}).waitFor();await page.getByLabel('Confirm new password',{exact:true}).fill('New-password-123');await page.getByRole('button',{name:'Save new password',exact:true}).click();await page.getByRole('status').filter({hasText:/Password updated/i}).waitFor();assert.equal(await page.getByLabel('Work email',{exact:true}).inputValue(),'admin@example.com');assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'');assert.equal(await page.evaluate(()=>fixture.calls.find(c=>c.name==='resetPassword').password),'New-password-123');
 await page.getByRole('button',{name:'Forgot password?',exact:true}).click();await page.getByRole('button',{name:'Back to admin login',exact:true}).click();await page.getByRole('heading',{name:'Welcome Back, Admin',exact:true}).waitFor();assert.equal(await page.getByRole('link',{name:'Vendor Login',exact:true}).getAttribute('href'),'/login');
 await page.setViewportSize({width:320,height:700});await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Sign-in 200 percent text');await page.evaluate(()=>document.documentElement.style.fontSize='');
 checks.push('Admin login retains header and accessible icons; English/Hindi at seven widths and 200 percent text, password visibility, failed/successful/busy email login, mobile validation/authorization, OTP verification/cooldown, full recovery with error/retry and return-to-login passed');
 await open('normal',390);
 await page.evaluate(()=>{
  fixture.tables.equipment_photos.push(
    {id:'linked-1',equipment_id:'machine-0',path:'owner-0/machine-0/photo-one.png'},
    {id:'linked-2',equipment_id:'machine-0',path:'owner-0/machine-0/photo-two.png'},
    {id:'other-1',equipment_id:'machine-1',path:'owner-0/machine-1/photo-other.png'}
  );
  fixture.tables.technician_requests[0].details='Hydraulic pressure drops when lifting.';
  Object.assign(fixture.tables.operator_requests[0],{notes:'Experienced operator needed for the morning shift.',skill:'Excavator',operator_count:2,start_date:'2027-01-14',shift:'Day',duration:'2 days',language:'Hindi'});
  fixture.tables.messages=[{id:'reported-message',author_id:'owner-0',body:'Sample reported message',created_at:'2027-01-10T09:00:00Z'}];
  fixture.tables.reports=[{id:'report-1',message_id:'reported-message',reporter_id:'owner-1',reason:'Contact details',created_at:'2027-01-10T14:00:00Z'}];
  fixture.tables.moderation_events=[{id:'blocked-1',author_id:'owner-0',category:'contact',masked_text:'Private text',verdict:'block',created_at:'2027-01-10T13:00:00Z'}];
  window.emit();
 });
 for(const [label,id] of [['Technician Requests','request-tech0'],['Operator Requests','request-op0'],['Parking Requests','request-parking0']]){
  await openQueue(label);
  const card=page.locator('article[data-notification-ref="'+id+'"]');
  if(label==='Technician Requests'){await card.getByRole('button',{name:'Open request',exact:true}).click();await page.locator('.tech-detail-main > details > summary').filter({hasText:/^Machine photos$/i}).click();}
  await card.getByRole('region',{name:'Machine photos',exact:true}).scrollIntoViewIfNeeded();
  assert.equal(await card.getByRole('button',{name:'Machine photos',exact:true}).count(),0);
  const first=card.getByRole('button',{name:'Open photo 1',exact:true});
  await first.locator('img').waitFor();
  await page.waitForFunction(id=>Array.from(document.querySelectorAll('article')).find(node=>node.dataset.notificationRef===id)?.querySelector('button[data-photo-path] img')?.naturalWidth>0,id);
  const thumbnailSource=await first.locator('img').evaluate(img=>img.currentSrc);
  if(label==='Technician Requests')await page.evaluate(()=>fixture.holdDocUrl=true);
  await first.click();
  const modal=page.getByRole('dialog',{name:'Machine photos'});
  if(label==='Technician Requests'){
   await page.waitForFunction(()=>typeof fixture.releaseDocUrl==='function');
   assert.equal(await modal.getByRole('img',{name:'Machine photo 1',exact:true}).count(),0,'No image before the secure link completes');
   await page.evaluate(()=>{fixture.holdDocUrl=false;fixture.releaseDocUrl();fixture.releaseDocUrl=null;});
  }
  const firstImage=modal.getByRole('img',{name:'Machine photo 1',exact:true});
  await firstImage.waitFor();
  assert.equal(await firstImage.evaluate(img=>img.currentSrc),thumbnailSource,'The authorized viewer reuses the already loaded machine image');
  if(label==='Technician Requests')await page.evaluate(()=>fixture.holdDocUrl=true);
  await modal.locator('.machine-media-stage').evaluate(el=>{
   el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[new Touch({identifier:1,target:el,clientX:250,clientY:120})]}));
   el.dispatchEvent(new TouchEvent('touchend',{bubbles:true,changedTouches:[new Touch({identifier:1,target:el,clientX:90,clientY:125})]}));
  });
  if(label==='Technician Requests'){
   await page.waitForFunction(()=>typeof fixture.releaseDocUrl==='function');
   assert.equal(await modal.getByRole('img',{name:'Machine photo 2',exact:true}).count(),0);
   assert.equal(await modal.locator('img[aria-hidden="true"]').isVisible(),true,'Previous photo stays on screen during authorization');
   await page.evaluate(()=>{fixture.holdDocUrl=false;fixture.releaseDocUrl();fixture.releaseDocUrl=null;});
  }
  await modal.getByRole('img',{name:'Machine photo 2',exact:true}).waitFor();
  assert.match(await modal.locator('.machine-media-controls').innerText(),/2\s*\/\s*2/);
  await modal.getByRole('button',{name:'Previous photo',exact:true}).click();
  await modal.getByRole('img',{name:'Machine photo 1',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await first.evaluate(element=>element===document.activeElement),true);
 }
 assert.equal(await page.evaluate(()=>fixture.calls.filter(call=>call.name==='doc-url').every(call=>call.args.bucket==='machine-photos'&&call.args.path.includes('/machine-0/'))),true);
 await openQueue('Parking Requests');
 const pendingParking=page.locator('article[data-notification-ref="request-parking0"]');
 await pendingParking.getByRole('textbox',{name:/note to owner/i}).fill('Use the north gate.');
 await pendingParking.getByRole('button',{name:'Approve',exact:true}).click();
 await page.waitForFunction(()=>fixture.tables.parking_requests[0].status==='approved');
 assert.equal(await page.evaluate(()=>fixture.tables.parking_requests[0].admin_note),'Use the north gate.');
 await page.getByRole('group',{name:'Parking request status'}).getByRole('button',{name:/^Assigned/}).click();
 await pendingParking.getByText('Assigned on',{exact:true}).waitFor();
 assert.equal(await pendingParking.getByRole('button',{name:'Approve',exact:true}).count(),0);
 await page.getByRole('button',{name:/add parking location/i}).click();
 await page.getByRole('dialog',{name:'Add free parking location',exact:true}).waitFor();
 await page.getByRole('dialog',{name:'Add free parking location',exact:true}).getByRole('button',{name:'Close',exact:true}).click();
 await openQueue('Flagged Chat');
 await page.getByText('Sample reported message',{exact:true}).waitFor();
 await page.evaluate(()=>fixture.failDeleteTable='messages');
 await page.getByRole('button',{name:'Delete message',exact:true}).click();
 await page.getByRole('dialog',{name:'Delete message?',exact:true}).getByRole('button',{name:'Delete message',exact:true}).click();
 await page.getByRole('alert').getByText('Mock delete failed.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixture.tables.reports.length),1);
 await page.getByRole('button',{name:/^Blocked\b/i}).click();
 await page.getByText('******* ****',{exact:true}).waitFor();
 await page.getByRole('button',{name:/^Reported\b/i}).click();
 await page.getByRole('button',{name:'Dismiss report',exact:true}).click();
 await page.getByText('No reports.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixture.tables.messages.length),1);
 await page.evaluate(()=>{fixture.tables.reports.push({id:'report-2',message_id:'reported-message',reporter_id:'owner-1',reason:'Contact details',created_at:'2027-01-10T14:00:00Z'});window.emit();});
 await page.getByText('Sample reported message',{exact:true}).waitFor();
 for(const label of ['Technician Requests','Operator Requests','Parking Requests','Flagged Chat']){
  await openQueue(label);
  await page.locator('.admin-service-queue').waitFor();
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:850});
   for(const lang of ['en','hi']){
    await page.evaluate(language=>window.lang(language),lang);
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,label+' '+lang+' '+width);
    if(lang==='en'&&[390,1440].includes(width))await page.screenshot({path:out+'/'+label.toLowerCase().replaceAll(' ','-')+'-'+width+'.png',fullPage:true});
   }
  }
  await page.evaluate(()=>window.lang('en'));
 }
 checks.push('All four admin queues reflow in English and Hindi at four mobile/tablet/desktop widths; service galleries are scoped, swipeable, and restore focus, parking preserves notes, and failed moderation deletions retain the report');

 await open('normal',390);
 await page.evaluate(()=>{
  const documents=fixture.tables.kyc_documents.filter(item=>item.owner_id==='owner-0');
  for(const kind of ['pan','address']){
   const document=documents.find(item=>item.kind===kind);
   document.path='owner-0/photo-'+kind+'.png';document.original_name=kind+'.png';
  }
  window.emit();
 });
 await review(0);
 await page.getByRole('button',{name:'Open PAN',exact:true}).click();
 const ownerGallery=page.getByRole('dialog',{name:'Uploaded document images',exact:true});
 await ownerGallery.getByRole('img',{name:'PAN 1',exact:true}).waitFor();
 await ownerGallery.getByRole('button',{name:'Next photo',exact:true}).click();
 await ownerGallery.getByRole('img',{name:'Address proof 2',exact:true}).waitFor();
 await ownerGallery.getByRole('button',{name:'Close',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>fixture.calls.filter(call=>call.name==='doc-url').map(call=>call.args)),[
  {bucket:'owner-docs',path:'owner-0/photo-pan.png'},{bucket:'owner-docs',path:'owner-0/photo-address.png'}
 ]);
 checks.push('Owner document images reuse the authorized gallery and stay within the selected owner');
 await open('moderator',390);
 await page.evaluate(()=>{fixture.tables.messages=[{id:'other-message',author_id:'owner-0',body:'Reported content'}];fixture.tables.reports=[{id:'locked-report',message_id:'other-message',reporter_id:'owner-1'}];window.emit();});
 await page.getByText('Reported content',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Dismiss report',exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Delete message',exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:/machine photos/i}).count(),0);
 checks.push('Flagged Chat moderators retain read access without admin report actions or private photo affordances');

 await open('parking-notification',390);
 await page.locator('article[data-notification-ref="request-parking0"].notification-highlight').waitFor();
 assert.equal(await page.locator('article[data-notification-ref="request-parking1"].notification-highlight').count(),0);
 checks.push('Staff parking notification opens the Parking queue and highlights only the referenced request');

 // Integration with main's applicant identity and background-draft safeguards.
 for(const id of [1,2,3]) for(const gst of [false,true]){
  await open();
  await page.evaluate(({id,gst})=>{const owner=fixture.tables.profiles[id];owner.gstin='';
   fixture.tables.kyc_documents=fixture.tables.kyc_documents.filter(d=>!(d.owner_id===owner.id&&['personal_id','gst'].includes(d.kind)));
   for(const kind of ['address',...(gst?['gst']:[])])if(!fixture.tables.kyc_documents.some(d=>d.owner_id===owner.id&&d.kind===kind))fixture.tables.kyc_documents.push({id:owner.id+'-'+kind,owner_id:owner.id,kind,path:owner.id+'/'+kind+'.pdf'});
   window.emit();
  },{id,gst});
  await row(id).getByText('Document missing',{exact:true}).waitFor();await review(id);
  await page.locator('[data-review-document="personal_id"]').getByText('Not uploaded',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Approve',exact:true}).isDisabled(),true);
  await page.evaluate(id=>{fixture.tables.kyc_documents.push({id:'restored-id',owner_id:'owner-'+id,kind:'personal_id',path:'owner-'+id+'/applicant.pdf'});window.emit();},id);
  await page.waitForFunction(()=>!document.querySelector('.owner-review-decision button')?.disabled);
 }
 checks.push('Partnership, LLP and company reviews require the applicant identity file in GST and non-GST flows, and refresh approval eligibility after it is restored');
 await open();await page.evaluate(()=>{
  fixture.tables.equipment_photos=[{id:'unsubmitted-photo',equipment_id:'machine-0',path:'private-draft.png',is_draft:true}];
  fixture.tables.equipment_proofs=[{id:'unsubmitted-proof',equipment_id:'machine-0',kind:'rc',path:'private-draft.pdf',is_draft:true}];window.emit();
 });await openQueue('Machine Requests');await machineRow(0).getByRole('button',{name:/^Review /}).click();
 await page.getByText('No photos uploaded.',{exact:true}).waitFor();await page.getByText('No ownership documents uploaded.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>fixture.calls.some(c=>c.name==='doc-url'&&c.args.path.includes('private-draft'))),false);
 checks.push('Vendor background-draft photos and proofs stay out of admin review until explicitly submitted');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks,dialogsHandled:dialogs.length,screenshots:out},null,2));
}
}
}
}
}finally{await browser.close();}
