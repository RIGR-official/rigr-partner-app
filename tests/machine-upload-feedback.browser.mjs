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
    import EquipmentList, { EquipmentForm } from './src/pages/Equipment.jsx';
    import { startTranslator, setLang } from './src/lib/i18n.js';
    const mode = location.hash.slice(1), admin = mode.startsWith('staff');
    const state = window.fixture = {
      machine: { id:'fixture', owner_id:'owner', status:mode.includes('live')?'live':mode==='pending'?'pending':'draft', added_by_admin:admin,
        make_model:'JCB (2026)', type:'Excavator', year:2026, city:'Delhi', monthly_rate:120000,
        reg_number:'HR55AB1234', serial_number:'JCB2026A1234', insurance_expiry:'2099-12-31' },
      photos: Array.from({length:2},(_,i)=>({id:'photo'+i,path:'photo'+i+'.jpg',locked:mode.includes('live')&&i===0})),
      proofs:[{id:'approved-rc',kind:'rc',path:'approved.pdf',original_name:'approved.pdf'}],
      uploads:[], equipmentCreates:0, failEquipmentInsert:0, failUploads:0, failProofInsert:0, failPhotoDelete:0, failProofDelete:0,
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
    state.submissions=0;
    db.rpc=async(name,args)=>{
      if(name!=='submit_machine_draft')throw Error('Unexpected RPC '+name);
      state.submissions++;
      state.photos.forEach(p=>p.is_draft=false);state.proofs.forEach(p=>p.is_draft=false);
      state.machine={...state.machine,status:args.approve?'live':'pending'};
      return state.machine;
    };
    db.from = table => ({
      select: async () => {
        if(table==='equipment_proofs'&&state.failRefresh>0){state.failRefresh--;throw new Error('Refresh failed.');}
        return table==='equipment'?(mode.endsWith('-new')&&state.equipmentCreates===0?[]:[state.machine]):table==='equipment_photos'?state.photos:table==='equipment_proofs'?state.proofs:[];
      },
      insert: async patch => {
        if(table==='equipment'&&state.failEquipmentInsert>0){state.failEquipmentInsert--;throw new Error('Could not save machine details.');}
        if(table==='equipment_proofs'&&state.failProofInsert>0){state.failProofInsert--;throw new Error('Document could not be saved.');}
        const row={id:'saved-'+ ++state.sequence,...patch};
        if(table==='equipment'){state.equipmentCreates++;state.machine=row;}
        if(table==='equipment_proofs'){
          state.proofs.push(row);
          if(state.failRefreshAfterInsert){state.failRefreshAfterInsert=false;state.failRefresh=1;}
        }
        if(table==='equipment_photos'){
          state.photos.push(row);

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
          const matches=p=>p.kind===opts.eq.kind&&(!('is_draft' in opts.eq)||p.is_draft===opts.eq.is_draft)&&(!opts.neq||p.id!==opts.neq.id);
          const removed=state.proofs.filter(matches);state.proofs=state.proofs.filter(p=>!matches(p));return removed;
        }
        return [];
      },
      update: async patch => {state.machine={...state.machine,...patch};return[state.machine];},
    });
    const root=createRoot(document.getElementById('root'));
    window.remount=()=>root.render(
      <AuthContext.Provider key={Math.random()} value={{profile:{id:admin?'staff':'owner',role:admin?'admin':'vendor',status:'approved'},isAdmin:admin,mfa:null}}>
        <MemoryRouter initialEntries={['/app/equipment/'+(mode.endsWith('-new')?'new':'fixture')]}><main className="wrap nobar"><Routes>
          <Route path="/app/equipment/:id" element={<EquipmentForm {...(mode==='staff-new'?{
            onCancel:()=>{},onAdded:()=>{window.finished=true;},renderOwnerPicker:(value,set,validation)=><button id="ao" type="button" {...validation} onClick={()=>set('owner')}>Choose fixture owner</button>
          }:{})}/>}/>
          <Route path="/app/equipment" element={<EquipmentList/>}/>
        </Routes></main></MemoryRouter>
      </AuthContext.Provider>);
    window.remount(); startTranslator();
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
  const selectPhotos = files => photos().locator('input[type=file]:not([capture])').setInputFiles(files);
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

  const settled = async () => {
    await page.waitForFunction(() => fixture.uploads.length > 0);
    await page.waitForFunction(() => !document.querySelector('.machine-photo-upload-error,.upload-feedback.is-error') &&
      !Array.from(document.querySelectorAll('[role=status]')).some(n => /Preparing|Uploading|Waiting to upload/.test(n.textContent)));
  };
  const send = async () => {
    await page.locator('.machine-send-review').click();
    await page.locator('.sheet').getByRole('button', {name:'Send for review',exact:true}).click();
    await page.waitForFunction(()=>fixture.submissions===1);
  };
  await open('live'); await selectProof(); await selectPhotos(image('selected.png')); await settled();
  assert.equal(await page.evaluate(()=>fixture.uploads.length),2);
  assert.equal(await page.evaluate(()=>fixture.machine.status),'live');
  assert.equal(await page.evaluate(()=>fixture.submissions),0);
  assert.equal(await page.evaluate(()=>fixture.proofs.find(p=>p.id==='approved-rc').path),'approved.pdf');
  assert.equal(await doc().locator('.ownership-document-status').innerText(),'Saved to draft');
  assert.equal(await doc().locator('.upload-feedback.is-pending').count(),0);
  await page.evaluate(()=>window.remount());
  await doc().getByText('Saved to draft',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>fixture.uploads.length),2);
  assert.equal(await photos().getByText('Saved to draft',{exact:true}).count(),1);
  await photos().getByRole('button',{name:'Remove photo',exact:true}).last().click();
  await page.waitForFunction(()=>fixture.photos.length===2);
  await doc().getByRole('button',{name:'Remove pending Registration certificate (RC)',exact:true}).click();
  await page.waitForFunction(()=>fixture.proofs.length===1);
  assert.equal(await page.evaluate(()=>fixture.machine.status),'live');
  checks.push('Photos/documents upload automatically as drafts; approved originals survive draft removal and no review starts');

  await open(); await selectPhotos(image('submit.png')); await selectProof(); await settled();
  await page.locator('.machine-send-review').click();
  await page.locator('.sheet').getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await page.evaluate(()=>fixture.submissions),0);
  assert.equal(await page.evaluate(()=>fixture.photos.filter(p=>p.is_draft).length),1);
  await send(); await page.waitForFunction(()=>fixture.machine.status==='pending');
  assert.equal(await page.evaluate(()=>fixture.photos.some(p=>p.is_draft)),false);
  assert.equal(await page.evaluate(()=>fixture.uploads.length),2);
  checks.push('Cancelling submission keeps saved drafts; confirmed Send for review submits without reuploading');

  await open('live'); await selectProof(); await settled();
  await saveFiles();
  assert.equal(await page.evaluate(()=>fixture.submissions),0);
  assert.equal(await page.evaluate(()=>fixture.machine.status),'live');
  checks.push('Save changes never submits draft files or takes a live machine into review');

  for (const failure of ['failUploads','failProofInsert']) {
    await open('live'); await page.evaluate(key=>fixture[key]=1,failure); await selectProof();
    await doc().locator('.upload-feedback.is-error').waitFor();
    assert.equal(await page.evaluate(()=>fixture.submissions),0);
    assert.equal(await page.evaluate(()=>fixture.proofs.some(p=>p.id==='approved-rc')),true);
    await noGlobalUploadFeedback();
    await doc().getByRole('button',{name:'Retry',exact:true}).click();
    await doc().locator('.upload-feedback.is-success').waitFor();
    assert.equal(await page.evaluate(()=>fixture.uploads.length),2);
    assert.equal(await page.evaluate(()=>fixture.proofs.filter(p=>p.is_draft).length),1);
  }
  checks.push('Storage/row-save failures stay beside the document, preserve approved proof and retry as drafts');

  await open(); await page.evaluate(()=>fixture.failUploads=1);
  await selectPhotos([image('failed.png'),image('ok.png')]);
  await photos().locator('.machine-photo-upload-error').waitFor();
  await page.waitForFunction(()=>fixture.photos.length===3);
  assert.equal(await page.locator('.machine-send-review').isDisabled(),true);
  await photos().getByRole('button',{name:'Retry',exact:true}).click();
  await page.waitForFunction(()=>fixture.photos.length===4);
  assert.equal(await page.evaluate(()=>fixture.uploads.length),3);
  assert.equal(await photos().locator('.machine-photo-upload-error').count(),0);
  checks.push('Partial photo failure blocks submission, keeps successes and retries only the failed photo');

  await page.evaluate(()=>fixture.failPhotoDelete=1);
  await photos().getByRole('button',{name:'Remove photo',exact:true}).last().click();
  await photos().locator('.upload-feedback.is-error').waitFor();
  assert.equal(await photos().locator('.photo').count(),4);
  await photos().getByRole('button',{name:'Retry',exact:true}).click();
  await page.waitForFunction(()=>fixture.photos.length===3);
  checks.push('Photo deletion rolls back the thumbnail on failure and succeeds on retry');

  await open('live');
  assert.equal(await photos().getByRole('button',{name:'Remove photo',exact:true}).count(),1);
  await selectProof('insurance',{...pdf,name:'empty.pdf',buffer:Buffer.alloc(0)});
  await doc('insurance').locator('.upload-feedback.is-error').waitFor();
  assert.equal(await page.evaluate(()=>fixture.uploads.length),0);
  await selectPhotos(Array.from({length:7},(_,i)=>image('excess'+i+'.png')));
  await photos().locator('.upload-feedback.is-error').waitFor();
  assert.equal(await page.evaluate(()=>fixture.uploads.length),0);
  checks.push('Approved photo stays locked; empty documents and the eight-photo limit are checked before upload');

  await open('live'); await selectProof('insurance',{...pdf,name:'Very-long-insurance-document-name-for-mobile-layout.pdf'}); await settled();
  await selectPhotos(image('layout.png')); await settled();
  assert.equal(await doc('insurance').getByText('Locked',{exact:true}).count(),0);
  assert.equal(await doc('insurance').getByRole('button',{name:'Remove Insurance copy (business name)',exact:true}).count(),1);
  for(const width of [320,390,768,1280]) for(const lang of ['en','hi']) {
    await page.setViewportSize({width,height:800});await page.evaluate(l=>window.lang(l),lang);await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,lang+' '+width);
    assert.equal(await page.locator('.ownership-option').evaluateAll(nodes=>nodes.some(n=>n.scrollWidth>n.clientWidth+1)),false);
  }
  checks.push('English/Hindi photo and ownership layouts fit 320/390/768/1280px');

  const pickDetail = async (id, name, query = name) => {
    await page.locator(id).click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('searchbox').fill(query);
    await picker.getByRole('option', { name, exact: true }).click();
    await picker.waitFor({ state: 'hidden' });
  };
  await open('vendor-new', 320);
  const saveDetails = () => page.getByRole('button', { name: 'Save & continue' }).click();
  const expectDetailError = async (id, text) => {
    const field = page.locator('#' + id);
    const message = page.locator('#' + id + '-error');
    await message.waitFor();
    assert.equal(await message.innerText(), text);
    assert.equal(await field.getAttribute('aria-describedby'), id + '-error');
    assert.equal(await page.evaluate(() => document.activeElement.id), id);
    const fieldBounds = await field.boundingBox();
    const messageBounds = await message.boundingBox();
    assert.ok(messageBounds.y >= fieldBounds.y + fieldBounds.height - 1);
    assert.equal(await message.evaluate(el => getComputedStyle(el).color), 'rgb(166, 44, 34)');
    assert.equal(await page.locator('#eq-form > .field-error').count(), 0);
  };
  await saveDetails();
  await expectDetailError('ci', 'Select the city.');
  await pickDetail('#mk', 'Other');
  await saveDetails();
  await expectDetailError('mk-other', 'Enter the brand name.');
  await page.locator('#mk-other').fill('Custom Brand');
  assert.equal(await page.locator('#mk-other-error').count(), 0);
  await pickDetail('#ty', 'Forklift', 'fork');
  assert.equal(await page.locator('#ty').innerText(), 'Forklift');
  await pickDetail('#yr', '2020');
  assert.equal(await page.locator('#yr').innerText(), '2020');
  await pickDetail('#ci', 'Other');
  await saveDetails();
  await expectDetailError('ci-other', 'Enter the city name.');
  await page.locator('#ci-other').fill('Custom City');
  await pickDetail('#ci', 'Other');
  assert.equal(await page.locator('#ci-other').inputValue(), 'Custom City');
  await page.locator('#ci').click();
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 300 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  const cityPicker = page.getByRole('dialog', { name: 'Select city' });
  await page.waitForFunction(() => document.querySelector('dialog[open]').getBoundingClientRect().bottom <= 300);
  const citySearch = cityPicker.getByRole('searchbox');
  assert.deepEqual(await citySearch.evaluate(input => {
    const field = getComputedStyle(input);
    return [field.borderTopWidth, field.boxShadow, field.backgroundColor, getComputedStyle(input.parentElement).borderTopWidth];
  }), ['0px', 'none', 'rgba(0, 0, 0, 0)', '1px']);
  await citySearch.fill('del');
  await citySearch.press('Enter');
  await cityPicker.getByRole('option', { name: 'Delhi', exact: true }).click();
  await page.evaluate(() => { delete visualViewport.height; });
  assert.equal(await page.locator('#ci').innerText(), 'Delhi');
  assert.equal(await page.locator('#ci-other').count(), 0);
  assert.equal(await page.evaluate(() => fixture.equipmentCreates), 0);
  checks.push('Add Machine pickers support search, custom entries and city selection above a simulated keyboard');
  await saveDetails();
  await expectDetailError('rt', 'Enter a positive rate.');
  await page.locator('#rt').fill('120000');
  await saveDetails();
  await expectDetailError('rg', 'Enter the registration number.');
  checks.push('Incomplete details show one red message under the field and move focus to it');

  const rentalNote = page.locator('.machine-rate-note');
  assert.equal(await rentalNote.innerText(), 'Diesel and transport excluded.');
  assert.equal(await rentalNote.evaluate(note => getComputedStyle(note).borderInlineStartWidth), '3px');
  await page.locator('#rg').fill('HR55AB1234');
  await page.locator('#sn').fill('JCB2026A1234');
  await page.locator('#ie').fill('2099-12-31');
  await page.evaluate(() => { fixture.failEquipmentInsert = 1; });
  await saveDetails();
  await page.locator('#eq-form > .field-error').waitFor();
  assert.equal(await page.locator('#ci').innerText(), 'Delhi');
  assert.equal(await page.evaluate(() => fixture.equipmentCreates), 0);
  await saveDetails();
  await photos().waitFor();
  await page.waitForFunction(() => document.querySelector('#machine-photos').getBoundingClientRect().top < innerHeight);
  assert.match(await page.locator('.machine-form-progress [aria-current="step"]').innerText(), /Photos/);
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.deepEqual(await page.evaluate(() => [fixture.equipmentCreates, fixture.machine.status, fixture.submissions]), [1, 'draft', 0]);
  checks.push('Save & continue saves a draft without confirmation, opens Photos, and keeps details available for retry on failure');

  await selectPhotos(image('review-photo.png'));
  await settled();
  await send();
  await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
  const reviewConfirmation = page.locator('.equipment-review-confirmation[role="status"]');
  await reviewConfirmation.waitFor();
  assert.equal(await reviewConfirmation.textContent(), 'Machine sent to RIGR for review.');
  await page.getByText('Pending Review', { exact: true }).waitFor();
  assert.equal(await page.locator('.toast').count(), 0);
  checks.push('Successful submission returns to Equipment with an inline confirmation and a Pending Review badge');

  await open('draft');
  const addPhotosButton = photos().getByRole('button', { name: 'Add photos', exact: true });
  const chooseFiles = async button => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    return chooser;
  };
  const desktopChooser = await chooseFiles(addPhotosButton);
  assert.equal(desktopChooser.isMultiple(), true);
  await desktopChooser.setFiles([]);
  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const sources = page.getByRole('dialog', { name: 'Add photos' });
  await addPhotosButton.click();
  await sources.waitFor();
  await page.keyboard.press('Escape');
  await sources.waitFor({ state: 'hidden' });
  assert.equal(await addPhotosButton.evaluate(button => document.activeElement === button), true);
  await addPhotosButton.click();
  const deviceChooser = await chooseFiles(sources.getByRole('button', { name: 'Choose from device' }));
  assert.equal(deviceChooser.isMultiple(), true);
  assert.equal(await deviceChooser.element().getAttribute('capture'), null);
  await deviceChooser.setFiles([image('library-one.png'), image('library-two.png')]);
  await page.waitForFunction(() => fixture.photos.filter(photo => /library-/.test(photo.original_name || '')).length === 2);
  await addPhotosButton.click();
  const cameraChooser = await chooseFiles(sources.getByRole('button', { name: 'Take photo' }));
  assert.equal(cameraChooser.isMultiple(), false);
  assert.equal(await cameraChooser.element().getAttribute('capture'), 'environment');
  await cameraChooser.setFiles(image('camera.png'));
  await page.waitForFunction(() => fixture.photos.some(photo => photo.original_name === 'camera.png' && photo.is_draft));
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await touch.detach();
  checks.push('Desktop opens files directly; touch devices offer multi-file selection or rear-camera capture and both upload as drafts');

  for(const failure of ['failUploads','failProofInsert']) {
    await open('staff-new');
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await expectDetailError('ao', 'Choose a customer.');
    await page.getByRole('button',{name:'Choose fixture owner'}).click();
    await pickDetail('#ci', 'Delhi');await page.locator('#rt').fill('120000');
    await page.locator('#rg').fill('HR55AB1234');await page.locator('#sn').fill('JCB2026A1234');await page.locator('#ie').fill('2099-12-31');
    await page.getByLabel('Choose from device',{exact:true}).setInputFiles([image('one.png'),image('two.png'),image('three.png')]);
    await selectProof();await page.evaluate(key=>fixture[key]=1,failure);
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.locator('.upload-feedback.is-error').waitFor();
    assert.equal(await page.evaluate(()=>fixture.submissions),0);
    await page.getByRole('button',{name:'Retry',exact:true}).click();
    await page.waitForFunction(()=>window.finished===true);
    assert.equal(await page.evaluate(()=>fixture.equipmentCreates),1);
    assert.equal(await page.evaluate(()=>fixture.submissions),1);
    assert.equal(await page.evaluate(()=>fixture.uploads.length),5);
  }
  checks.push('Staff creation preserves its explicit approval flow, reuses its saved draft after failures and skips successful uploads');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,checks},null,2));
} finally { await browser.close(); }
