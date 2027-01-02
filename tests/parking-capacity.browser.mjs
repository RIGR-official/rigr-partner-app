// Isolated real queue UI; capacity failures use the same demo rules tested
// separately against PostgreSQL. No production data or external providers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
    import {createRoot} from 'react-dom/client';
    import {MemoryRouter} from 'react-router-dom';
    import ParkingQueue from './src/pages/admin/ParkingQueue.jsx';
    import {db} from './src/lib/db.js';
    import {startTranslator,setLang,t} from './src/lib/i18n.js';
    import {assertParkingRequestCapacity} from './shared/parkingCapacity.js';
    const state=window.fixture={
      tables:{parking_locations:[{id:'yard',name:'North Yard',address:'Delhi',slots:1,max_days:7,active:true},{id:'other',name:'West Yard',address:'Jaipur',slots:2,max_days:7,active:true},{id:'closed',name:'Closed Yard',slots:4,max_days:7,active:false}],
        parking_requests:[
          {id:'waiting',owner_id:'owner',location_id:'yard',from_date:'2090-01-01',to_date:'2090-01-03',status:'requested',created_at:'2027-01-01T09:00:00Z'},
          {id:'legacy',owner_id:'owner',location_id:null,state:'Haryana',pincode:'122001',from_date:'2090-01-01',to_date:'2090-01-03',status:'requested',created_at:'2027-01-01T08:00:00Z'},
          {id:'occupied',owner_id:'someone-else',location_id:'yard',from_date:'2090-01-02',to_date:'2090-01-02',status:'approved',created_at:'2027-01-01T07:00:00Z'}
        ],equipment:[]},attempts:[],writes:[],audits:[],notifications:[],reviewed:0,hold:false,failNetwork:false
    };
    const watchers=new Set();db.subscribe=(_tables,fn)=>{watchers.add(fn);return()=>watchers.delete(fn)};
    window.emit=()=>watchers.forEach(fn=>fn());window.lang=setLang;window.translate=t;
    db.from=table=>({select:async(opts={})=>{
      let rows=(state.tables[table]||[]).filter(row=>Object.entries(opts.eq||{}).every(([k,v])=>row[k]===v));
      if(opts.limit)rows=rows.slice(opts.offset||0,(opts.offset||0)+opts.limit);return structuredClone(rows);
    },update:async(patch,opts)=>{
      state.attempts.push({patch,opts});
      if(state.hold)await new Promise(resolve=>state.release=resolve);
      if(state.failNetwork)throw Error('Connection interrupted. Please try again.');
      const index=state.tables[table].findIndex(row=>Object.entries(opts.eq).every(([k,v])=>row[k]===v));
      if(index<0)return [];
      const previous=state.tables[table][index],next={...previous,...patch};
      assertParkingRequestCapacity(next,previous,state.tables.parking_locations,state.tables.parking_requests);
      state.tables[table][index]=next;state.writes.push(next);return [structuredClone(next)];
    }});
    const owners=new Map([['owner',{business_name:'Sample Owner',mobile:'919876543210'}]]);
    createRoot(document.getElementById('root')).render(<MemoryRouter><ParkingQueue me={{id:'staff',role:'admin'}} useOwners={()=>owners}
      who={(owners,id)=>owners.get(id)?.business_name||'Sample owner'} audit={async(...args)=>state.audits.push(args)}
      notify={(...args)=>state.notifications.push(args)} onReviewed={()=>state.reviewed++}
      ParkingLocationForm={()=>null} ParkingLocationList={()=>null} RequestMachinePhotos={()=>null}/></MemoryRouter>);
    startTranslator();
  ` },
  bundle: true, write: false, jsx: 'automatic', format: 'iife',
  define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'https://fixture.invalid', VITE_SUPABASE_ANON_KEY: 'fixture' }), 'process.env.NODE_ENV': '"production"' },
});

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main id="root" style="padding:12px"></main>' })
    : route.abort());
  const open = async () => {
    await page.goto('https://parking-capacity.fixture.invalid/');
    await page.addStyleTag({ content: fs.readFileSync('src/styles.css', 'utf8') });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('[data-notification-ref="waiting"]').waitFor();
  };
  const card = id => page.locator('article[data-notification-ref="' + id + '"]');
  await open();
  await card('waiting').getByRole('textbox').fill('Use the north gate.');
  await card('waiting').getByRole('button', { name: 'Approve', exact: true }).click();
  await card('waiting').getByRole('alert').filter({ hasText: 'Parking capacity is full' }).waitFor();
  assert.equal(await card('waiting').getByRole('textbox').inputValue(), 'Use the north gate.');
  assert.deepEqual(await page.evaluate(() => [fixture.writes.length, fixture.audits.length, fixture.notifications.length, fixture.reviewed]), [0, 0, 0, 0]);
  assert.equal(await page.evaluate(() => fixture.tables.parking_requests[0].status), 'requested');
  for (const lang of ['en', 'hi']) {
    await page.evaluate(lang => window.lang(lang), lang);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), lang + ' ' + width);
    }
  }
  assert.match(await card('waiting').getByRole('alert').innerText(), /चुनी गई/);
  await page.evaluate(() => { window.lang('en'); fixture.tables.parking_requests.find(row => row.id === 'occupied').status = 'cancelled'; fixture.hold = true; });
  await card('waiting').getByRole('button', { name: 'Approve', exact: true }).click();
  assert.equal(await card('waiting').getByRole('button', { name: 'Approve', exact: true }).isDisabled(), true);
  assert.equal(await card('waiting').getByRole('button', { name: 'Decline', exact: true }).isDisabled(), true);
  await page.evaluate(() => { fixture.hold = false; fixture.release(); });
  await page.waitForFunction(() => fixture.reviewed === 1);
  assert.equal(await card('waiting').count(), 0);
  assert.deepEqual(await page.evaluate(() => [fixture.tables.parking_requests[0].status, fixture.tables.parking_requests[0].admin_note, fixture.notifications.length, fixture.audits.length]), ['approved', 'Use the north gate.', 1, 1]);

  assert.equal(await card('legacy').getByRole('button', { name: 'Approve', exact: true }).isDisabled(), true);
  assert.equal(await card('legacy').getByRole('button', { name: 'Decline', exact: true }).isEnabled(), true);
  const yard = card('legacy').getByRole('combobox', { name: 'Assign parking yard', exact: true });
  assert.equal(await yard.locator('option[value="closed"]').count(), 0);
  await yard.selectOption('other');
  await card('legacy').getByRole('button', { name: 'Approve', exact: true }).click();
  await page.waitForFunction(() => fixture.reviewed === 2);
  assert.equal(await page.evaluate(() => fixture.tables.parking_requests.find(row => row.id === 'legacy').location_id), 'other');

  await open();
  await card('waiting').getByRole('textbox').fill('Keep my note.');
  await page.evaluate(() => { fixture.failNetwork = true; });
  await card('waiting').getByRole('button', { name: 'Approve', exact: true }).click();
  await card('waiting').getByRole('alert').filter({ hasText: 'Connection interrupted' }).waitFor();
  assert.equal(await card('waiting').getByRole('textbox').inputValue(), 'Keep my note.');
  assert.equal(await page.evaluate(() => fixture.notifications.length), 0);
  await page.evaluate(() => { fixture.failNetwork = false; });
  await card('waiting').getByRole('button', { name: 'Decline', exact: true }).click();
  await page.waitForFunction(() => fixture.reviewed === 1);
  assert.deepEqual(await page.evaluate(() => [fixture.tables.parking_requests[0].status, fixture.notifications[0][2]]), ['declined', 'request_parking_declined']);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, checks: [
    'Full-yard approval stays pending, retains notes, and emits no success audit or notification',
    'Retry after capacity release saves exactly once and reconciles the queue only after confirmation',
    'Legacy city requests require an active yard; closed yards are excluded and the selected yard is saved',
    'Network failure preserves the request and notes; staff can still decline',
    'Capacity errors and existing controls fit English/Hindi layouts at 320/390/768/1280px',
  ] }, null, 2));
} finally { await browser.close(); }
