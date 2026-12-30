import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
    import {createRoot} from 'react-dom/client';
    import {MemoryRouter} from 'react-router-dom';
    import App from './src/App.jsx';
    import {AuthContext} from './src/lib/authContext.js';
    import {db} from './src/lib/db.js';
    import {setLang,startTranslator} from './src/lib/i18n.js';
    const vendor='00000000-0000-4000-8000-000000000002';
    const actor='00000000-0000-4000-8000-000000000001';
    const role=new URLSearchParams(location.search).get('role')||'admin';
    const owner={id:vendor,role:'vendor',status:'approved',business_name:'Sharma Earthmoving',business_type:'proprietor',
      representative_role:'principal',representative_name:'Sample Owner',mobile:'919876543210',contact_mobile:'919876543211',
      email:'vendor@example.test',city:'Pune',pan:'AAAPR5055K',gstin:'',alias_id:actor,service_area_scope:'states',
      service_area_states:['Maharashtra','Gujarat'],created_at:'2026-12-20',lang:'en',digest_opt_in:true};
    const machines=Array.from({length:25},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i+10).padStart(12,'0'),
      owner_id:vendor,type:'Excavator',make_model:'Excavator '+(i+1),year:2024,capacity:20,capacity_unit:'ton',
      city:i%2?'Ahmedabad':'Pune',state:i%2?'Gujarat':'Maharashtra',status:i%3?'live':'draft',monthly_rate:55000,
      available:true,disabled_by_admin:i===1,photo:'machine.jpg'}));
    const thread={id:'thread',author_id:vendor,room_id:'delhi-ncr',title:'Hydraulic pressure issue',body:'Need support with my excavator.',status:'ok',created_at:'2026-12-20'};
    const messages=[{id:'message',thread_id:'thread',author_id:vendor,body:'Machine loses pressure after an hour.',status:'ok',created_at:'2026-12-20',helpful_count:0}];
    window.fixture={calls:[],machineFailure:false};window.lang=setLang;
    db.subscribe=()=>()=>{};
    db.from=table=>({update:async()=>[],insert:async()=>[],delete:async()=>[],select:async(opts={})=>{
      if(table==='authors')return[{id:vendor,alias:'EarthMover',is_staff:false},{id:actor,alias:'RigrAdmin',is_staff:true}];
      if(table.endsWith('_threads'))return[thread];
      if(table.endsWith('_messages'))return messages;
      if(table==='vendor_identity_declarations')return[];
      if(table==='alias_pool')return[{id:actor,alias:'EarthMover'}];
      return[];
    }});
    db.url=async()=> 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#dae3ed"/><path d="M120 220h180v-40h-90v-50l60-70 100 130" fill="none" stroke="#b68827" stroke-width="25"/></svg>');
    db.callFn=async(name,args)=>{
      fixture.calls.push({name,args});
      if(name!=='admin-vendor-profile')return{};
      if(args.section==='contact')return{recorded:true};
      if(args.section==='profile')return{owner,alias:'EarthMover',documents:[{id:'pan',owner_id:vendor,kind:'pan',path:'owner/pan.pdf',original_name:'Business PAN.pdf'}]};
      if(args.section==='machine')return{machine:machines.find(m=>m.id===args.machineId),photos:[],proofs:[]};
      if(fixture.machineFailure)throw Error('Machine inventory is temporarily unavailable.');
      const filtered=machines.filter(m=>(!args.filters.state||m.state===args.filters.state)&&(!args.filters.status||m.status===args.filters.status));
      return{machines:filtered.slice(args.page*12,args.page*12+12),page:args.page,total:25,matched:filtered.length,
        states:['Gujarat','Maharashtra'],cities:['Ahmedabad','Pune'],types:['Excavator']};
    };
    createRoot(document.getElementById('root')).render(<AuthContext.Provider value={{
      session:{user:{id:actor}},profile:{id:actor,role,status:'approved',alias_id:actor},loading:false,isStaff:true,
      isAdmin:role==='admin'||role==='super_admin',isSuperAdmin:role==='super_admin',mfa:{aal2:true},refresh:async()=>{}
    }}><MemoryRouter initialEntries={[new URLSearchParams(location.search).get('path')||'/app/community/delhi-ncr/t/thread']}><App/></MemoryRouter></AuthContext.Provider>);
    startTranslator();
  ` },
  bundle: true, write: false, format: 'iife', jsx: 'automatic',
  define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'https://fixture.invalid', VITE_SUPABASE_ANON_KEY: 'fixture' }), 'process.env.NODE_ENV': '"production"' },
  logOverride: { 'duplicate-object-key': 'silent' },
});
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const screenshots = fs.mkdtempSync(path.join(os.tmpdir(), 'rigr-community-vendor-'));
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    if (route.request().isNavigationRequest()) return route.fulfill({
      contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
    });
    const asset = new URL(route.request().url()).pathname;
    if (/^\/(?:rigr-logo-(?:white|navy)\.svg|fonts\/[a-z0-9.-]+\.woff2)$/.test(asset) && fs.existsSync('public' + asset)) {
      return route.fulfill({ body: fs.readFileSync('public' + asset), contentType: asset.endsWith('.svg') ? 'image/svg+xml' : 'font/woff2' });
    }
    return route.abort();
  });
  const open = async (role = 'admin', direct = false) => {
    await page.goto('https://profile.fixture.invalid/?' + new URLSearchParams({ role, ...(direct ? { path: '/admin/vendors/00000000-0000-4000-8000-000000000002' } : {}) }));
    await page.addStyleTag({ path: 'src/styles.css' });
    await page.addStyleTag({ path: 'src/components/admin/VendorProfile.css' });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    if (direct) await page.getByRole('heading', { name: 'Sharma Earthmoving', exact: true }).waitFor();
    else try { await page.getByText('Machine loses pressure after an hour.', { exact: true }).waitFor({timeout:8000}); } catch(error) { console.log(JSON.stringify({body:await page.locator('body').innerText(),errors}));throw error; }
  };
  await open();
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Draft reply preserved');
  await page.getByRole('link', { name: /View vendor profile/ }).first().click();
  const dialog = page.locator('dialog.vendor-profile-dialog');
  await dialog.getByRole('heading', { name: 'Sharma Earthmoving', exact: true }).waitFor();
  assert.equal(await dialog.getByRole('link', { name: 'Call', exact: true }).getAttribute('href'), 'tel:+919876543211');
  assert.match(await dialog.getByRole('link', { name: 'WhatsApp', exact: true }).getAttribute('href'), /^https:\/\/wa.me\/919876543211\?text=/);
  await dialog.getByRole('combobox', { name: 'Contact number', exact: true }).selectOption('919876543210');
  assert.equal(await dialog.getByRole('link', { name: 'Call', exact: true }).getAttribute('href'), 'tel:+919876543210');
  await dialog.getByRole('combobox', { name: 'Contact number', exact: true }).selectOption('919876543211');
  for (const width of [320, 390, 768, 1440]) for (const language of ['en', 'hi']) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(value => lang(value), language);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth), true, width + ' ' + language);
    if (language === 'en') await page.screenshot({ path: path.join(screenshots, 'overview-' + width + '.png') });
  }
  await page.evaluate(() => lang('en'));
  await dialog.getByRole('button', { name: 'Machines', exact: true }).click();
  await dialog.locator('.vendor-machine-card').first().waitFor();
  assert.equal(await dialog.locator('.vendor-machine-card').count(), 12);
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Excavator 13', exact: true }).waitFor();
  await dialog.getByText('Filters', { exact: true }).click();
  await dialog.getByRole('combobox', { name: 'State or union territory', exact: true }).selectOption('Gujarat');
  await dialog.getByRole('heading', { name: 'Excavator 2', exact: true }).waitFor();
  assert.equal(await dialog.getByRole('heading', { name: 'Excavator 1', exact: true }).count(), 0);
  await page.screenshot({ path: path.join(screenshots, 'machines-desktop.png') });
  await dialog.getByRole('heading', { name: 'Excavator 2', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Machine photos', exact: true }).waitFor();
  await dialog.getByRole('button', { name: /Back to machines/ }).click();
  await dialog.getByRole('button', { name: 'Documents', exact: true }).click();
  await dialog.getByRole('button', { name: 'Business PAN.pdf', exact: true }).waitFor();
  await dialog.getByRole('button', { name: /Back to conversation/ }).click();
  assert.equal(await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue(), 'Draft reply preserved');
  await page.getByRole('link', { name: /View vendor profile/ }).first().click();
  await dialog.getByRole('heading', { name: 'Sharma Earthmoving', exact: true }).waitFor();
  await page.evaluate(() => { fixture.machineFailure = true; });
  await dialog.getByRole('button', { name: 'Machines', exact: true }).click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await dialog.getByRole('link', { name: 'Call', exact: true }).isVisible(), true);
  await page.keyboard.press('Escape');
  await open('vendor');
  assert.equal(await page.getByRole('link', { name: /View vendor profile/ }).count(), 0);
  assert.equal(await page.evaluate(() => fixture.calls.some(call => call.name === 'admin-vendor-profile')), false);
  await open('super_admin', true);
  assert.equal(await page.locator('.vendor-profile-dialog').count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Call', exact: true }).getAttribute('href'), 'tel:+919876543211');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, screenshots, coverage: ['Actual Community author-to-profile route', 'Call and WhatsApp numbers', 'Draft retained on return', 'Inventory pagination and state filters', 'Scoped machine details and registration uploads', 'Partial failure retains contacts', 'English/Hindi at four widths', 'Vendors see no private profile links'] }));
} finally { await browser.close(); }
