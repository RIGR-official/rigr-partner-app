// Real listing/components, native dialog and touch scrolling; isolated data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
const bundle=await build({stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {AuthContext} from './src/lib/authContext.js';
import EquipmentList from './src/pages/Equipment.jsx';
import {TabBar} from './src/components/ui.jsx';
import {db} from './src/lib/db.js';
import {startTranslator,setLang} from './src/lib/i18n.js';
const machines=[
{id:'a',make_model:'JCB (2026)',type:'Excavator',city:'Delhi',status:'live'},
{id:'b',make_model:'ACE (2025)',type:'Crane',city:'Gurugram',status:'pending'},
{id:'c',make_model:'CAT (2024)',type:'Forklift',city:'Jaipur',status:'draft'},
{id:'d',make_model:'SANY (2026)',type:'Piling Rig',city:'Customtown',status:'draft'}
].map((m,i)=>({...m,owner_id:'owner',year:2026,monthly_rate:100000+i*10000,available:true,created_at:'2026-12-2'+(5-i)}));
const photos=[...Array.from({length:3},(_,i)=>({id:'a'+i,equipment_id:'a',path:'a'+i+'.svg',created_at:'2026-12-2'+i})),{id:'draft',equipment_id:'a',path:'draft.svg',is_draft:true},{id:'b0',equipment_id:'b',path:'b0.svg'}];
window.fixture={machines,photos,urlRequests:[],selects:[]};window.lang=setLang;
const watchers=new Set();db.subscribe=(_t,cb)=>{watchers.add(cb);return()=>watchers.delete(cb);};window.refresh=()=>watchers.forEach(cb=>cb());
db.url=async(_bucket,path)=>{fixture.urlRequests.push(path);return 'https://listing.fixture.invalid/'+path;};
db.from=table=>({select:async(opts={})=>{fixture.selects.push({table,opts});const rows=table==='equipment'?fixture.machines:table==='equipment_photos'?fixture.photos:[];return rows.filter(r=>Object.entries(opts.eq||{}).every(([k,v])=>Array.isArray(v)?v.includes(r[k]):r[k]===v));}});
const root = createRoot(document.getElementById('root'));
root.render(<AuthContext.Provider value={{profile:{id:'owner',business_name:'Spintex India',status:'approved',role:'vendor'},isAdmin:false,mfa:null}}><MemoryRouter initialEntries={['/app/equipment']}><div className="shell"><main className="wrap"><Routes><Route path="/app/equipment" element={<EquipmentList/>}/><Route path="/app/equipment/:id" element={<h1>Machine details</h1>}/></Routes></main></div></MemoryRouter></AuthContext.Provider>);startTranslator();
window.showNavigation = () => root.render(<MemoryRouter initialEntries={['/app/equipment']}><TabBar /></MemoryRouter>);
`},bundle:true,write:false,jsx:'automatic',format:'iife',logOverride:{'duplicate-object-key':'silent'},define:{'import.meta.env':JSON.stringify({VITE_SUPABASE_URL:'https://fixture.invalid',VITE_SUPABASE_ANON_KEY:'fixture'}),'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
const checks=[];
try {
 const context=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
 const page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  if(r.request().isNavigationRequest())return r.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});
  const path='public'+url.pathname;if(path.startsWith('public/fonts/')&&fs.existsSync(path))return r.fulfill({path});
  if(url.pathname.endsWith('.svg')){const num=Number(url.pathname[2])||0;return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="'+['#b65c19','#396680','#648046'][num%3]+'"/><text x="400" y="250" fill="white" text-anchor="middle" font-size="60">Machine photo '+(num+1)+'</text></svg>'});}
  return r.abort();
 });
 const open=async()=>{await page.goto('https://listing.fixture.invalid/?'+Math.random());await page.addStyleTag({content:fs.readFileSync('src/styles.css','utf8')});await page.addScriptTag({content:bundle.outputFiles[0].text});await page.locator('.eq-card').first().waitFor();await page.evaluate(()=>document.fonts.ready);};
 const card=id=>page.locator('[data-notification-ref="'+id+'"]');
 const photoCount=()=>card('a').locator('.equipment-photo-count');
 await open();
 await page.getByLabel('Sort machines').selectOption('oldest');
 await page.waitForFunction(()=>fixture.selects.some(q=>q.table==='equipment'&&q.opts.order?.[0]==='created_at'&&q.opts.order[1]===true));
 assert.equal(await page.locator('.eq-card').first().getAttribute('data-notification-ref'),'d');
 await page.getByLabel('Sort machines').selectOption('latest');
 assert.equal(await page.locator('.eq-card').first().getAttribute('data-notification-ref'),'a');
 checks.push('Oldest sorts by creation date ascending and Latest restores newest-first order');
 await photoCount().getByText('1 / 3',{exact:true}).waitFor();
 assert.equal(await card('a').getByRole('button',{name:'Previous photo'}).isDisabled(),true);
 await card('a').getByRole('button',{name:'Next photo'}).click();await photoCount().getByText('2 / 3',{exact:true}).waitFor();
 await card('a').getByRole('button',{name:'Next photo'}).click();await photoCount().getByText('3 / 3',{exact:true}).waitFor();
 assert.equal(await card('a').getByRole('button',{name:'Next photo'}).isDisabled(),true);
 await card('a').getByRole('button',{name:'Previous photo'}).click();await photoCount().getByText('2 / 3',{exact:true}).waitFor();
 assert.equal(await page.locator('h1').innerText(),'Equipment');
 assert.equal(await page.evaluate(()=>fixture.urlRequests.includes('draft.svg')),false);
 assert.equal(await card('b').locator('.equipment-photo-arrow,.equipment-photo-count').count(),0);
 assert.equal(await card('c').locator('.ph-img').count(),1);
 checks.push('Independent carousels, boundary arrows, counts, zero/one photos and approved-file visibility');
 await card('a').locator('.equipment-photo-slide').nth(1).focus();await page.keyboard.press('ArrowLeft');await photoCount().getByText('1 / 3',{exact:true}).waitFor();
 await page.waitForFunction(()=>Math.abs(document.querySelector('[data-notification-ref="a"] .equipment-photo-track').scrollLeft)<1);
 const session=await context.newCDPSession(page);
 const swipe=async(direction)=>{
  const box=await card('a').locator('.equipment-photo-track').boundingBox();
  const start=box.x+box.width*(direction==='left'?.85:.15),end=box.x+box.width*(direction==='left'?.15:.85),y=box.y+box.height*.7;
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y}]});
  for(let i=1;i<=12;i++){await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start+(end-start)*i/12,y}]});await new Promise(r=>setTimeout(r,20));}
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 };
 await swipe('left');await photoCount().getByText('2 / 3',{exact:true}).waitFor();
 await page.waitForFunction(()=>{const track=document.querySelector('[data-notification-ref="a"] .equipment-photo-track');return Math.abs(track.scrollLeft-track.clientWidth)<1;});
 await swipe('right');await photoCount().getByText('1 / 3',{exact:true}).waitFor();
 assert.equal(await page.locator('h1').innerText(),'Equipment');
 checks.push('Native touch swipe left/right and keyboard arrows change photos without opening the machine');
 await page.locator('#equipment-machine-type').click();
 const dialog=()=>page.getByRole('dialog');
 await dialog().getByRole('searchbox',{name:'Search machines'}).fill('crAN');
 await dialog().getByRole('option',{name:'Crane',exact:true}).click();
 await dialog().waitFor({state:'hidden'});
 assert.equal(await page.locator('.eq-card').count(),1);assert.match(await page.locator('.eq-card').innerText(),/ACE/);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'equipment-machine-type');
 await page.locator('#equipment-machine-type').click();await dialog().getByRole('option',{name:'All machines',exact:true}).click();
 await page.locator('#equipment-city').click();
 const locationSearch=dialog().getByRole('searchbox',{name:'Search locations'});
 // The keyboard shrinks the visual viewport without changing the layout viewport.
 await page.evaluate(()=>{
  Object.defineProperties(visualViewport,{height:{configurable:true,value:320},offsetTop:{configurable:true,value:72}});
  visualViewport.dispatchEvent(new Event('resize'));
  visualViewport.dispatchEvent(new Event('scroll'));
 });
 await page.waitForFunction(()=>{
  const sheet=document.querySelector('dialog[open]').getBoundingClientRect();
  return sheet.top>=72&&sheet.bottom<=392;
 });
 assert.ok(await dialog().getByRole('listbox').evaluate(list=>list.clientHeight>=48&&list.scrollHeight>list.clientHeight));
 assert.ok((await locationSearch.boundingBox()).y>=72);
 await locationSearch.fill('customtown');
 const customTown=await dialog().getByRole('option',{name:'Customtown',exact:true}).boundingBox();
 assert.ok(customTown.y+customTown.height<=392);
 await dialog().getByRole('option',{name:'Customtown',exact:true}).click();
 await page.evaluate(()=>{delete visualViewport.height;delete visualViewport.offsetTop;});
 checks.push('Location search and scrollable results fit above a simulated phone keyboard');
 assert.equal(await page.locator('.eq-card').count(),1);assert.match(await page.locator('.eq-card').innerText(),/SANY/);
 await page.locator('#equipment-machine-type').click();await dialog().getByRole('searchbox',{name:'Search machines'}).fill('piling');
 await dialog().getByRole('option',{name:'Piling Rig',exact:true}).click();assert.equal(await page.locator('.eq-card').count(),1);
 checks.push('Searchable machine/location sheets filter together, include saved custom values and restore focus');
 await page.locator('#equipment-machine-type').click();await dialog().getByRole('searchbox').fill('nothing-matches-xyz');
 await dialog().getByRole('status').getByText('No matching machines.',{exact:true}).waitFor();
 await page.keyboard.press('Escape');await dialog().waitFor({state:'hidden'});assert.equal(await page.locator('#equipment-machine-type').innerText(),'Piling Rig');
 await page.locator('#equipment-city').click();await dialog().getByRole('option',{name:'All locations',exact:true}).click();
 await page.locator('#equipment-machine-type').click();await dialog().getByRole('searchbox').fill('forklift');await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 assert.match(await page.locator('.eq-card').innerText(),/CAT/);
 await page.locator('#equipment-machine-type').click();await dialog().getByRole('option',{name:'All machines',exact:true}).click();
 assert.equal(await page.locator('.eq-card').count(),4);
 checks.push('Empty results, Escape cancellation, All reset and keyboard option selection retain expected filters');
 await card('a').getByRole('button',{name:'Next photo'}).click();await photoCount().getByText('2 / 3',{exact:true}).waitFor();
 for(const width of [320,465,768,1280]) for(const language of ['en','hi']) {
  await page.setViewportSize({width,height:541});await page.evaluate(l=>window.lang(l),language);await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,language+' '+width);
  await photoCount().getByText('2 / 3',{exact:true}).waitFor();
  await page.locator('#equipment-machine-type').click();await dialog().waitFor();
  const bounds=await dialog().boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1);assert.ok(bounds.height<=541);
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.querySelector('dialog[open]').contains(document.activeElement)),true);
  await page.keyboard.press('Escape');await dialog().waitFor({state:'hidden'});
 }
 checks.push('English/Hindi layouts and native modal focus fit 320/465/768/1280px, including a short mobile viewport');
 await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:465,height:844});
 fs.mkdirSync('private-test-data',{recursive:true});await page.screenshot({path:'private-test-data/equipment-carousel-and-filters.png'});
 await page.locator('#equipment-machine-type').click();await dialog().getByRole('searchbox').fill('crane');await page.screenshot({path:'private-test-data/equipment-machine-picker.png'});
 await page.keyboard.press('Escape');await dialog().waitFor({state:'hidden'});
 await page.evaluate(()=>{fixture.photos=fixture.photos.filter(p=>p.id!=='a1');window.refresh();});
 await photoCount().getByText('2 / 2',{exact:true}).waitFor();
 await page.evaluate(()=>{fixture.photos=fixture.photos.filter(p=>p.id!=='a2');window.refresh();});
 await page.waitForFunction(()=>document.querySelector('[data-notification-ref="a"] .equipment-photo-count')===null);
 assert.equal(await card('a').locator('.equipment-photo-arrow').count(),0);
 checks.push('Realtime photo removal clamps the active slide safely; resizing preserves the current photo');
 assert.equal(await page.locator('.equipment-photo-enlarge').count(),0);
 await card('b').getByRole('button',{name:/Enlarge image/}).click();
 const imageDialog=page.getByRole('dialog',{name:'Image preview'});await imageDialog.waitFor();
 await imageDialog.getByRole('img',{name:'ACE (2025)',exact:true}).waitFor();
 await imageDialog.getByRole('button',{name:'Zoom in',exact:true}).click();assert.equal(await imageDialog.getByLabel('Zoom level',{exact:true}).innerText(),'125%');
 await page.keyboard.press('Escape');await imageDialog.waitFor({state:'hidden'});
 await card('b').getByText('ACE (2025)',{exact:true}).click();await page.getByRole('heading',{name:'Machine details'}).waitFor();
 checks.push('Photo tap opens the zoomable gallery without an overlay icon; card details still open the machine page');
 await page.evaluate(() => window.showNavigation());
 const addMachine = page.getByRole('link', { name: 'Add machine', exact: true });
 await addMachine.waitFor();
 for (const width of [390, 900, 1280]) {
  await page.setViewportSize({ width, height: 844 });
  const button = await addMachine.boundingBox();
  const icon = await addMachine.locator('svg').boundingBox();
  assert.ok(Math.abs((button.x + button.width / 2) - (icon.x + icon.width / 2)) < 1, `Centered horizontally at ${width}px`);
  assert.ok(Math.abs((button.y + button.height / 2) - (icon.y + icon.height / 2)) < 1, `Centered vertically at ${width}px`);
  assert.equal(await page.locator('.machine-add-dock-shape').isVisible(), width < 900);
 }
 checks.push('Add Machine plus is centered in desktop and mobile navigation');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,checks},null,2));
} finally {await browser.close();}
