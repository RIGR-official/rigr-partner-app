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
const docs=profiles.flatMap((owner,i)=>['pan','cheque',...(i===2?[]:['address']),...(i===5?['gst']:[])].map(kind=>({id:owner.id+'-'+kind,owner_id:owner.id,kind,path:owner.id+'/'+kind+'.pdf'})));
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
 select:async(opts={})=>{state.selects.push({table,opts});if(table==='profiles'&&state.failOwners)throw Error('Owner service unavailable');
 if(table==='kyc_documents'){if(state.holdDocuments)await new Promise(resolve=>{(state.documentWaiters??=[]).push(resolve);});if(opts.eq?.owner_id?state.failSelectedDocs:state.failOverviewDocs)throw Error('Document service unavailable');}
 let rows=(state.tables[table]||[]).filter(row=>matches(row,opts));if(opts.limit)rows=rows.slice(0,opts.limit);
 if(table==='kyc_document_extractions'&&state.failExtraction)throw Error('Extraction unavailable');
 if(table==='vendor_review_attempts'&&state.failAttempts)throw Error('Attempt service unavailable');
 if(table==='vendor_pan_reads'&&state.failSecondRead)throw Error('Second reading unavailable');
 const snapshot=structuredClone(rows);if(table==='kyc_document_extractions'&&state.holdExtraction)await new Promise(resolve=>(state.extractionWaiters??=[]).push(resolve));return snapshot;},
 update:async(patch,opts)=>{const hit=state.tables[table].filter(row=>matches(row,opts));hit.forEach(row=>Object.assign(row,patch));state.writes.push({table,patch,opts});window.emit();return structuredClone(hit);},
 insert:async patch=>{state.writes.push({table,patch});return[{id:'inserted',...patch}];},delete:async()=>[]
});
db.rpc=async(name,args)=>{state.calls.push({name,args});if(name==='finish_vendor_review'){
 if(state.holdDecision)await new Promise(resolve=>state.releaseDecision=resolve);
 if(state.failDecision)throw Error('Review could not be saved. Please retry.');
 const owner=state.tables.profiles.find(p=>p.id===args.p_owner&&p.status==='pending');const attempt=state.tables.vendor_review_attempts.find(p=>p.owner_id===args.p_owner);
 if(!owner||attempt?.id!==args.p_attempt)throw Error('Review evidence changed. Open verification checks again.');
 owner.status=args.p_approve?'approved':'rejected';window.emit();return{};
}return{};};
db.callFn=async(name,args)=>{state.calls.push({name,args});if(name==='doc-url'&&state.failDocUrl)throw Error('Document link temporarily unavailable.');return name==='doc-url'?{url:'https://admin.fixture.invalid/sample.pdf'}:{};};
db.auth.signOut=async()=>{state.calls.push({name:'signOut'});};
const role=mode==='kyc'?'kyc':mode==='moderator'?'moderator':mode==='admin'?'admin':mode==='vendor'?'vendor':'super_admin';
createRoot(document.getElementById('root')).render(<AuthContext.Provider value={{session:mode==='signed-out'?null:{user:{id:'staff'}},profile:{id:'staff',role,status:'approved'},loading:false,mfa:{aal2:mode!=='mfa'},isStaff:role!=='vendor',isSuperAdmin:role==='super_admin',refresh:()=>{}}}><MemoryRouter initialEntries={['/admin'+(mode==='notification'?'?tab=owners&notification_ref=owner-1&notification=sample':mode==='staff'?'?tab=users':mode==='settings'?'?tab=settings':'')]}><Admin/></MemoryRouter></AuthContext.Provider>);startTranslator();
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
 await open('owner-error');await page.getByText('Could not load pending registrations.',{exact:false}).waitFor();await page.getByText('Counts unavailable',{exact:true}).waitFor();assert.equal(await page.getByText('No owners awaiting review',{exact:true}).count(),0);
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
 for(const label of ['Machine Requests','Technician Requests','Operator Requests','Parking Requests','Flagged Chat','Owner Approvals']){await queue(label).click();await page.waitForFunction(label=>[...document.querySelectorAll('.admin-request-tile')].some(n=>n.getAttribute('aria-pressed')==='true'&&n.textContent.toLowerCase().includes(label.toLowerCase())),label);}
 checks.push('Notification deep links open the correct review; registration dialog and all six existing queue views still open');
 await open();await queue('Machine Requests').click();const machine=page.locator('article[data-notification-ref="machine-0"]');await machine.getByRole('button',{name:'Set live',exact:true}).click();await page.waitForFunction(()=>fixture.tables.equipment[0].status==='live');
 const correction=page.locator('article[data-notification-ref="machine-1"]');await correction.getByRole('button',{name:'Send back',exact:true}).click();assert.equal(await page.evaluate(()=>fixture.tables.equipment[1].status),'pending');await correction.getByRole('textbox',{name:'Reason',exact:true}).fill('Replace the unreadable proof.');await correction.getByRole('button',{name:'Send back',exact:true}).click();await page.waitForFunction(()=>fixture.tables.equipment[1].status==='rejected');
 await queue('Technician Requests').click();const tech=page.locator('article[data-notification-ref="request-tech0"]');await tech.getByRole('textbox',{name:'Technician name',exact:true}).fill('Sample Technician');await tech.getByRole('button',{name:'Assign',exact:true}).click();await page.waitForFunction(()=>fixture.tables.technician_requests[0].status==='assigned');
 await queue('Operator Requests').click();await page.locator('article[data-notification-ref="request-op0"]').getByRole('button',{name:'Operator provided',exact:true}).click();await page.waitForFunction(()=>fixture.tables.operator_requests[0].status==='provided');
 await queue('Parking Requests').click();await page.locator('article[data-notification-ref="request-parking0"]').getByRole('button',{name:'Approve',exact:true}).click();await page.waitForFunction(()=>fixture.tables.parking_requests[0].status==='approved');
 checks.push('Existing machine approval/correction, technician assignment, operator fulfilment and parking approval still call their original actions');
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
  if(field!=='failExtraction'){await page.getByRole('button',{name:'Approve',exact:true}).click();assert.match(dialogs.at(-1),/Open verification checks/i);}
  assert.equal(await page.evaluate(()=>fixture.calls.filter(c=>c.name==='finish_vendor_review').length),0);
  await page.evaluate(field=>fixture[field]=false,field);await page.getByRole('button',{name:'Retry checks',exact:true}).click();await page.getByText('Non-GST application',{exact:true}).waitFor();assert.equal(await page.locator('.owner-checks-error').count(),0);
 }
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
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks,dialogsHandled:dialogs.length,screenshots:out},null,2));
}finally{await browser.close();}
