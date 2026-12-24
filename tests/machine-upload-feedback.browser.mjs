// Real React components and image preparation; isolated database/network failure
// fixtures. No live account, document bucket or external service is contacted.
// Run: node tests/machine-upload-feedback.browser.mjs (Edge on Windows).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const bundle = await build({
  stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
    import { createRoot } from 'react-dom/client';
    import { MemoryRouter, Routes, Route } from 'react-router-dom';
    import { AuthContext } from './src/lib/authContext.js';
    import { db } from './src/lib/db.js';
    import { EquipmentForm } from './src/pages/Equipment.jsx';
    import { startTranslator, setLang } from './src/lib/i18n.js';
    const mode = location.hash.slice(1), admin = mode.startsWith('staff');
    const state = window.fixture = {
      machine: { id:'fixture', owner_id:'owner', status:mode.includes('live')?'live':mode==='pending'?'pending':'draft', added_by_admin:admin,
        make_model:'JCB (2026)', type:'Excavator', year:2026, city:'Delhi', monthly_rate:120000,
        reg_number:'HR55AB1234', serial_number:'JCB2026A1234', insurance_expiry:'2099-12-31' },
      photos: Array.from({length:2},(_,i)=>({id:'photo'+i,path:'photo'+i+'.jpg',locked:mode.includes('live')&&i===0})),
      proofs:[{id:'approved-rc',kind:'rc',path:'approved.pdf',original_name:'approved.pdf'}],
      uploads:[], equipmentCreates:0, failUploads:0, failProofInsert:0, failPhotoDelete:0, failProofDelete:0,
      failRefreshAfterInsert:false, failRefresh:0, sequence:0, photoDeletes:0,
    };
    window.lang = setLang;
    db.subscribe = () => () => {}; db.url = async () => ''; db.callFn = async () => ({}); db.removeFiles = async () => {};
    db.upload = async (_bucket,path,file) => {
      state.uploads.push({path,name:file.name,size:file.size});
      await new Promise(r=>setTimeout(r,25));
      if (state.failUploads > 0) { state.failUploads--; throw new Error('Network interrupted. Please retry.'); }
      return path;
    };
    db.from = table => ({
      select: async () => {
        if(table==='equipment_proofs'&&state.failRefresh>0){state.failRefresh--;throw new Error('Refresh failed.');}
        return table==='equipment'?(mode==='staff-new'&&state.equipmentCreates===0?[]:[state.machine]):table==='equipment_photos'?state.photos:table==='equipment_proofs'?state.proofs:[];
      },
      insert: async patch => {
        if(table==='equipment_proofs'&&state.failProofInsert>0){state.failProofInsert--;throw new Error('Document could not be saved.');}
        const row={id:'saved-'+ ++state.sequence,...patch};
        if(table==='equipment')state.equipmentCreates++;
        if(table==='equipment_proofs'){
          state.proofs.push(row);
          if(state.failRefreshAfterInsert){state.failRefreshAfterInsert=false;state.failRefresh=1;}
        }
        if(table==='equipment_photos'){
          state.photos.push(row);
          if(!admin&&state.machine.status==='live')state.machine={...state.machine,status:'pending'};
        }
        return [row];
      },
      delete: async opts => {
        if(table==='equipment_photos'){
          state.photoDeletes++;
          if(state.failPhotoDelete>0){state.failPhotoDelete--;throw new Error('Could not remove this photo.');}
          const removed=state.photos.filter(p=>p.id===opts.eq.id);
          state.photos=state.photos.filter(p=>p.id!==opts.eq.id); return removed;
        }
        if(table==='equipment_proofs'){
          if(state.failProofDelete>0){state.failProofDelete--;throw new Error('Could not remove this document.');}
          const matches=p=>p.kind===opts.eq.kind&&(!opts.neq||p.id!==opts.neq.id);
          const removed=state.proofs.filter(matches);state.proofs=state.proofs.filter(p=>!matches(p));return removed;
        }
        return [];
      },
      update: async patch => {state.machine={...state.machine,...patch};return[state.machine];},
    });
    createRoot(document.getElementById('root')).render(
      <AuthContext.Provider value={{profile:{id:admin?'staff':'owner',role:admin?'admin':'vendor',status:'approved'},isAdmin:admin,mfa:null}}>
        <MemoryRouter initialEntries={['/app/equipment/'+(mode==='staff-new'?'new':'fixture')]}><main className="wrap nobar"><Routes>
          <Route path="/app/equipment/:id" element={<EquipmentForm {...(mode==='staff-new'?{
            onCancel:()=>{},onAdded:()=>{window.finished=true;},renderOwnerPicker:(value,set)=><button type="button" onClick={()=>set('owner')}>Choose fixture owner</button>
          }:{})}/>}/>
          <Route path="/app/equipment" element={<h1>Equipment list</h1>}/>
        </Routes></main></MemoryRouter>
      </AuthContext.Provider>);
    startTranslator();
  ` }, bundle: true, write: false, jsx: 'automatic', format: 'iife',
  logOverride: { 'duplicate-object-key': 'silent' },
  define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'https://fixture.invalid', VITE_SUPABASE_ANON_KEY: 'fixture' }), 'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined), headless: true });
const pdf = { name: 'replacement RC.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nfixture') };
const png = await sharp({ create: { width: 900, height: 650, channels: 3, background: '#d28530' } }).png().toBuffer();
const image = name => ({ name, mimeType: 'image/png', buffer: png });
const checks = [];
try {
  const page = await browser.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>' });
    const path = 'public' + new URL(route.request().url()).pathname;
    if (path.startsWith('public/fonts/') && fs.existsSync(path)) return route.fulfill({ path });
    return route.abort();
  });
  const open = async (mode = 'draft', width = 390) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('https://upload.fixture.invalid/?case=' + Math.random() + '#' + mode);
    await page.addStyleTag({ content: fs.readFileSync('src/styles.css', 'utf8') });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('#eq-form').waitFor(); await page.evaluate(() => window.lang('en')); await page.evaluate(() => document.fonts.ready);
  };
  const doc = (kind = 'rc') => page.locator('[data-document-kind="' + kind + '"]');
  const selectProof = (kind = 'rc', file = pdf) => doc(kind).locator('input[type=file]').setInputFiles(file);
  const photos = () => page.locator('#machine-photos');
  const selectPhotos = files => photos().locator('input[type=file]').setInputFiles(files);
  const saveFiles = async () => {
    await page.locator('.machine-save-draft').click();
    await page.locator('.sheet').getByRole('button', { name: /^(Save changes|Save & send for review)$/ }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
  };
  const upload = async (kind = 'rc', file = pdf) => { await selectProof(kind, file); await saveFiles(); };
  const uploadPhotos = async files => { await selectPhotos(files); await saveFiles(); };
  const noGlobalUploadFeedback = async () => {
    assert.equal(await page.locator('#eq-form > .alert-ok,#eq-form > .field-error').count(), 0);
  };
  await open('live'); await selectProof(); await selectPhotos(image('selected.png'));
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => fixture.uploads.length), 0);
  assert.equal(await page.evaluate(() => fixture.machine.status), 'live');
  assert.equal(await doc().locator('.ownership-document-status').innerText(), 'Ready to upload');
  assert.equal(await page.locator('.upload-feedback.is-pending,.upload-feedback.is-success').count(), 0);
  await page.locator('.machine-save-draft').click();
  await page.locator('.sheet').getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await page.evaluate(() => fixture.uploads.length), 0);
  await photos().getByRole('button', { name: 'Remove', exact: true }).click();
  await doc().getByRole('button', { name: 'Cancel replacement for Registration certificate (RC)' }).click();
  assert.equal(await page.evaluate(() => fixture.uploads.length), 0);
  assert.equal(await page.evaluate(() => fixture.proofs[0].id), 'approved-rc');
  checks.push('Selecting files, cancelling the save confirmation and removing selections make zero upload requests or review changes');

  await open(); await selectProof(); await selectPhotos(image('submit.png'));
  assert.equal(await page.locator('.machine-send-review').isEnabled(), true);
  await page.locator('.machine-send-review').click();
  await page.locator('.sheet').getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await page.evaluate(() => fixture.uploads.length), 0);
  await page.locator('.machine-send-review').click();
  await page.locator('.sheet').getByRole('button', { name: 'Send for review', exact: true }).click();
  await page.waitForFunction(() => fixture.machine.status === 'pending');
  assert.equal(await page.evaluate(() => fixture.uploads.length), 2);
  await doc().locator('.upload-feedback.is-pending').waitFor();
  await photos().locator('.upload-feedback.is-pending').waitFor();
  checks.push('Selected files count toward readiness; only confirmed Send for review uploads them and submits the draft');

  await open(); await selectProof(); await selectPhotos(image('retry-submit.png'));
  await page.evaluate(() => fixture.failUploads = 1);
  await page.locator('.machine-send-review').click();
  await page.locator('.sheet').getByRole('button', { name: 'Send for review', exact: true }).click();
  await doc().locator('.upload-feedback.is-error').waitFor();
  assert.equal(await page.evaluate(() => fixture.machine.status), 'draft');
  assert.equal(await photos().getByText('Ready to upload', { exact: true }).count(), 1);
  await page.locator('.machine-send-review').click();
  await page.locator('.sheet').getByRole('button', { name: 'Send for review', exact: true }).click();
  await page.waitForFunction(() => fixture.machine.status === 'pending');
  assert.equal(await page.evaluate(() => fixture.uploads.length), 3);
  checks.push('A failed file blocks initial review submission; retrying Send for review uploads remaining files and then submits');
  for (const [mode, tone] of [['draft', 'success'], ['live', 'pending'], ['pending', 'pending'], ['staff-live', 'success']]) {
    await open(mode); await upload(); await doc().locator('.upload-feedback.is-' + tone).waitFor();
    await noGlobalUploadFeedback();
    if (mode === 'draft') {
      assert.equal(await page.evaluate(() => fixture.machine.status), 'draft');
      assert.equal(await page.evaluate(() => fixture.proofs.some(p => p.kind.endsWith('_pending'))), false);
    }
    if (mode === 'live') {
      const saved = await page.evaluate(() => fixture);
      assert.equal(saved.machine.status, 'live');
      assert.ok(saved.proofs.some(p => p.id === 'approved-rc'));
      assert.ok(saved.proofs.some(p => p.kind === 'rc_pending'));
    }
  }
  checks.push('Draft/staff uploads are green; live/pending vendor documents are amber; approved live proof is retained');

  for (const failure of ['failUploads', 'failProofInsert']) {
    await open('live'); await page.evaluate(key => fixture[key] = 1, failure); await upload();
    await doc().locator('.upload-feedback.is-error').waitFor();
    assert.match(await doc().locator('.upload-feedback').innerText(), /replacement RC.pdf/);
    await noGlobalUploadFeedback(); await doc().getByRole('button', { name: 'Retry', exact: true }).evaluate(button => { button.click(); button.click(); });
    await doc().locator('.upload-feedback.is-pending').waitFor();
    assert.equal(await page.evaluate(() => fixture.uploads.length), 2);
    assert.equal(await page.evaluate(() => fixture.proofs.filter(p => p.kind === 'rc_pending').length), 1);
  }
  checks.push('Upload and record-save failures keep the document and Retry uploads it without losing approved proof');

  await open('live'); await page.evaluate(() => fixture.failRefreshAfterInsert = true); await upload();
  await doc().locator('.upload-feedback.is-error').waitFor();
  await doc().getByRole('button', { name: 'Retry', exact: true }).click();
  await doc().locator('.upload-feedback.is-error').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => fixture.uploads.length), 1);
  checks.push('A refresh failure retries only the refresh, never reuploads an already saved document');

  await page.evaluate(() => fixture.failProofDelete = 1);
  await doc().getByRole('button', { name: 'Remove pending Registration certificate (RC)' }).click();
  await doc().locator('.upload-feedback.is-error').waitFor();
  await doc().getByRole('button', { name: 'Retry', exact: true }).click();
  await doc().locator('.upload-feedback.is-success').waitFor();
  assert.equal(await page.evaluate(() => fixture.proofs.some(p => p.kind === 'rc_pending')), false);
  assert.equal(await page.evaluate(() => fixture.proofs.some(p => p.id === 'approved-rc')), true);
  checks.push('Document removal failures retry locally and retain the approved document');

  await open(); await selectProof('insurance', { name: 'wrong.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid') });
  await doc('insurance').locator('.upload-feedback.is-error').waitFor();
  assert.equal(await page.evaluate(() => fixture.uploads.length), 0); await noGlobalUploadFeedback();
  checks.push('Invalid documents are rejected beside their filename without making an upload request');

  for (const [mode, tone] of [['draft', 'success'], ['live', 'pending'], ['pending', 'pending'], ['staff-live', 'success']]) {
    await open(mode); await uploadPhotos(image('machine.png'));
    await photos().locator('.upload-feedback.is-' + tone).waitFor();
    assert.equal(await photos().locator('.photo').count(), 3); await noGlobalUploadFeedback();
  }
  checks.push('Actual image preparation uploads photos with section-local green/amber feedback for the correct role/status');

  await open('live'); await page.evaluate(() => fixture.failUploads = 1);
  await uploadPhotos([image('first.png'), image('second.png')]);
  await photos().locator('.machine-photo-upload-error').waitFor();
  await photos().locator('.upload-feedback.is-pending').waitFor();
  await photos().getByRole('button', { name: 'Retry', exact: true }).click();
  await photos().locator('.machine-photo-upload-error').waitFor({ state: 'detached' });
  await page.waitForFunction(() => fixture.photos.length === 4);
  assert.equal(await page.evaluate(() => fixture.uploads.length), 3); await noGlobalUploadFeedback();
  checks.push('Partial photo failure preserves successful uploads; Retry sends only the failed photo');

  await open('live'); await page.evaluate(() => fixture.failPhotoDelete = 1);
  await photos().getByRole('button', { name: 'Remove photo', exact: true }).click();
  await photos().locator('.upload-feedback.is-error').waitFor();
  assert.equal(await photos().locator('.photo').count(), 2);
  await photos().getByRole('button', { name: 'Retry', exact: true }).click();
  await photos().locator('.upload-feedback.is-error').waitFor({ state: 'detached' });
  assert.equal(await photos().locator('.photo').count(), 1);
  assert.equal(await page.evaluate(() => fixture.photoDeletes), 2);
  assert.equal(await page.evaluate(() => fixture.photos[0].locked), true);
  checks.push('Failed photo deletion restores the thumbnail and retries locally; approved photos remain protected');

  await open();
  await photos().locator('input[type=file]').setInputFiles(Array.from({ length: 7 }, (_, index) => image('excess-' + index + '.png')));
  await photos().locator('.upload-feedback.is-error').waitFor();
  assert.equal(await page.evaluate(() => fixture.uploads.length), 0); await noGlobalUploadFeedback();
  await uploadPhotos(image('allowed.png'));
  await photos().locator('.upload-feedback.is-success').waitFor();
  assert.equal(await photos().locator('.upload-feedback.is-error').count(), 0);
  checks.push('The eight-photo limit reports inside Photos and clears after a valid selection');

  await open('live'); await page.evaluate(() => fixture.failUploads = 1); await upload();
  await doc().locator('.upload-feedback.is-error').waitFor();
  await selectPhotos(image('machine.png'));
  assert.equal(await doc().locator('.upload-feedback.is-error').count(), 1);
  await doc().getByRole('button', { name: 'Retry', exact: true }).click();
  await doc().locator('.upload-feedback.is-pending').waitFor();
  await saveFiles(); await photos().locator('.upload-feedback.is-pending').waitFor();
  await page.evaluate(() => fixture.failUploads = 1);
  await uploadPhotos(image('very-long-machine-photo-name-for-retry-on-mobile.png'));
  await photos().locator('.machine-photo-upload-error').waitFor();
  await page.evaluate(() => fixture.failUploads = 1);
  await upload('insurance', { ...pdf, name: 'Insurance-business-name_very-long-file-name-for-narrow-mobile-screens.pdf' });
  await doc('insurance').locator('.upload-feedback.is-error').waitFor();
  for (const width of [320, 390, 768, 1280]) for (const language of ['en', 'hi']) {
    await page.setViewportSize({ width, height: 800 }); await page.evaluate(lang => window.lang(lang), language);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, language + ' ' + width);
    assert.equal(await page.locator('.upload-feedback button').evaluateAll(nodes => nodes.some(n => n.scrollWidth > n.clientWidth + 2)), false);
    if (process.env.RIGR_SCREENSHOT_DIR && width === 390) {
      fs.mkdirSync(process.env.RIGR_SCREENSHOT_DIR, { recursive: true });
      await page.locator('.ownership-proof').screenshot({ path: process.env.RIGR_SCREENSHOT_DIR + '/ownership-feedback-' + language + '.png' });
      await photos().screenshot({ path: process.env.RIGR_SCREENSHOT_DIR + '/photo-feedback-' + language + '.png' });
    }
  }
  assert.match(await doc().locator('.upload-feedback').innerText(), /समीक्षा/);
  checks.push('Photo and document feedback stay independent; English/Hindi layouts fit 320/390/768/1280px');

  for (const failure of ['failUploads', 'failProofInsert']) {
    await open('staff-new');
    await page.getByRole('button', { name: 'Choose fixture owner' }).click();
    await page.locator('#ci').selectOption('Delhi'); await page.locator('#rt').fill('120000');
    await page.locator('#rg').fill('HR55AB1234'); await page.locator('#sn').fill('JCB2026A1234');
    await page.locator('#ie').fill('2099-12-31');
    await page.getByLabel('Add photos', { exact: true }).setInputFiles([image('one.png'), image('two.png'), image('three.png')]);
    await selectProof(); await page.evaluate(key => fixture[key] = 1, failure);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.locator('.upload-feedback.is-error').waitFor(); await noGlobalUploadFeedback();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.waitForFunction(() => window.finished === true);
    assert.equal(await page.evaluate(() => fixture.equipmentCreates), 1);
    assert.equal(await page.evaluate(() => fixture.uploads.length), 5);
  }
  checks.push('Staff-create file failures retry beside the failed file, reuse the saved draft and skip successfully uploaded photos/documents');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, checks }, null, 2));
} finally { await browser.close(); }
