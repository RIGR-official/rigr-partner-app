// Local browser smoke tests. Bundle the real React pages with an in-memory data layer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

test('A27–A32 applicant recovery, retry status, staff inspection, and normal approval', async () => {
  const bundle = await build({
    stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
      import { createRoot } from 'react-dom/client';
      import { MemoryRouter, Routes, Route } from 'react-router-dom';
      import { AuthContext } from './src/lib/authContext.js';
      import { db } from './src/lib/db.js';
      import Register from './src/pages/Register.jsx';
      import Submitted from './src/pages/RegistrationSubmitted.jsx';
      import { Owners } from './src/pages/admin/Queues.jsx';
      const kind = location.hash.slice(1);
      const rejected = kind === 'legacy';
      const entityType = ['company','llp','partnership'].includes(kind) ? kind : 'proprietor';
      const profile = {
        id: 'applicant', status: rejected ? 'rejected' : kind === 'staff' ? 'pending' : 'draft',
        mobile: '919876543210', business_type: entityType, service_area_scope: 'india', business_name: 'Example Services',
        representative_name: 'Test Owner', representative_role: 'principal', pan: entityType === 'company' ? 'AAACR5055K' : entityType === 'proprietor' ? 'AAAPR5055K' : 'AAAFR5055K',
        alias_id: 'alias', rejection_source: 'ai', reviewed_at: '2026-12-21T12:00:00Z',
        reject_reason: 'The applicant name differs from the proprietor’s PAN name. The PAN holder name differs from the GST legal name.'
      };
      const docs = ['pan',kind.startsWith('non-gst') ? 'address' : 'gst','cheque', ...(entityType === 'proprietor' ? [] : ['authority','personal_id'])].map(kind => ({ kind, id: kind, path: 'fixture/' + kind, owner_id: profile.id }));
      window.calls = [];
      window.uploads = [];
      const tables = {
        profiles: [profile], kyc_documents: docs, vendor_verification_retries: kind === 'retry' ? [{ attempts: 4 }] : [],
        vendor_review_attempts: [{ id: 'attempt', verification_report: {
          flow: 'gst', reasonCodes: ['PAN_NAME_CONFLICT'], comparisons: { applicant_pan: 'different_order' }
        } }]
      };
      db.subscribe = () => () => {};
      db.upload = async (bucket,path,file,options) => {
        window.uploads.push({ bucket,path,name:file.name,contentType:options.contentType });
        return path;
      };
      db.from = table => ({
        select: async options => (tables[table] || []).filter(row => !options?.eq?.kind || row.kind === options.eq.kind),
        update: async (patch,options) => {
          if(table === 'kyc_documents') {
            const row = tables[table].find(row => row.id === options.eq.id);
            Object.assign(row,patch);
            return [{...row}];
          }
          return [{ ...profile, ...patch }];
        },
        insert: async () => []
      });
      db.rpc = async (name, args) => { window.calls.push([name,args]); if(name==='accept_registration_identity_declaration')return true; tables.profiles = []; };
      db.callFn = async (name, args) => {
        window.calls.push([name,args]);
        if (name === 'verify-kyc' && args.statusOnly && window.correctionsResubmitted) return {status:'pending',reviewReasons:['Staff will review your corrected documents.']};
        if (name === 'verify-kyc' && args.statusOnly) return kind === 'result-rejected'
          ? { status: 'rejected', reason: 'Upload a readable bank proof.' }
          : kind === 'result-pending' ? { status: 'pending', reviewReasons: ['We could not confidently read every account-number digit. Our team will check the bank proof.'] }
          : { status: kind === 'legacy' || kind === 'conflict' ? 'pending' : 'approved',
              reviewReasons: ['Our team will check the name on your PAN against your other documents.'] };
        if (name === 'extract-kyc' && ((kind === 'pan-failure' && args.documentId === 'pan') ||
            (['bank-recovery','bank-limit'].includes(kind) && args.documentId === 'cheque'))) {
          throw Object.assign(new Error(kind === 'pan-failure' ? 'Document reading timed out.' :
            kind === 'bank-limit' ? 'Too many document checks. Please retry later.' : 'Document-reading service unavailable.'),
            { status: kind === 'bank-limit' ? 429 : 503 });
        }
        if (name === 'extract-kyc') return { status: 'processed' };
        if (name === 'verify-kyc' && !args.prepare) {
          if (kind.endsWith('-corrections')) {
            if (window.correctionIssued) {window.correctionsResubmitted=true;return{pending:true};}
            window.correctionIssued=true;
            return {rejected:true,reason:'The PAN on the uploaded card differs from the PAN entered. The '+(kind.startsWith('non-gst')?'address proof':'GST certificate')+' has covered or cut-off information. '+(kind.startsWith('non-gst')?'The address proof upload looks like a bank document. ':'The GSTIN on the certificate differs from the GSTIN entered. ')+'The applicant name differs from the proprietor’s PAN name.'};
          }
          if (kind === 'non-gst-submit-failure' && window.failSubmission !== false) throw Error('Verification temporarily unavailable. Try again.');
          if (window.holdReview) await new Promise(resolve => window.releaseReview = resolve);
          if (kind === 'conflict' || rejected) return { pending: true, nameReview: !rejected };
          return { approved: true };
        }
        return {};
      };
      const auth = { profile, session: { user: { id: profile.id } }, alias: 'testuser' };
      createRoot(document.getElementById('root')).render(
        <AuthContext.Provider value={auth}><MemoryRouter><Routes>
          <Route path="/" element={kind.startsWith('result-') ? <Submitted /> : kind === 'staff' ? <Owners me={{ id: 'staff' }} /> : <Register />} />
          <Route path="/registration-submitted" element={<Submitted />} />
        </Routes></MemoryRouter></AuthContext.Provider>);
    ` },
    logOverride: { 'duplicate-object-key': 'silent' }, write: false, bundle: true, jsx: 'automatic', format: 'iife', define: {
      'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'https://fixture.invalid', VITE_SUPABASE_ANON_KEY: 'fake' }),
      'process.env.NODE_ENV': '"production"',
    },
  });
  const browser = await chromium.launch({ channel: process.env.RIGR_BROWSER || 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }) : route.abort());
    const button = name => page.getByRole('button', { name, exact: true });
    for (const kind of ['legacy','retry','conflict','clean','non-gst','non-gst-submit-failure','gst-corrections','non-gst-corrections','staff','result-pending','result-rejected','result-approved','company','llp','partnership','bank-recovery','pan-failure','bank-limit','filenames']) {
      await page.goto('https://fixture.invalid/' + kind + '#' + kind);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      if (kind.startsWith('result-')) {
        const heading = kind === 'result-pending' ? 'Registration pending review'
          : kind === 'result-rejected' ? 'Registration needs changes' : 'Registration approved';
        await page.getByRole('heading', { name: heading, exact: true }).waitFor();
        if (kind === 'result-pending') {
          await page.getByText(/could not confidently read every account-number digit/).waitFor();
          assert.equal(await button('Login').count(), 0);
          await button('Check status').click();
        } else if (kind === 'result-rejected') {
          await page.getByText('Upload a readable bank proof.').waitFor();
          assert.equal(await button('Review application').count(), 1);
        }
        continue;
      }
      if (kind === 'staff') {
        await button('Verification checks').click();
        await page.getByText(/applicant pan · different order/).waitFor();
        await page.getByLabel('Reason', { exact: true }).fill('Check the original card');
        await button('Send back').click();
        await page.waitForFunction(() => window.calls.some(([name]) => name === 'finish_vendor_review'));
        assert.equal(await page.evaluate(() => window.calls[0][1].p_attempt), 'attempt');
        continue;
      }
      if (kind === 'legacy') await page.getByText(/Previous decision/).waitFor();
      if (kind === 'retry') await page.getByText('Automatic checks stopped').waitFor();
      await button('Next Page').click();
      if(['company','llp','partnership'].includes(kind)){await page.locator('#registration-identity-consent').focus();await page.keyboard.press('Space');}
      assert.equal(await page.getByText('Proof of signing authority', { exact: false }).count(), 0);
      assert.equal(await page.getByRole('button',{name:'Back',exact:true}).count(),1);assert.equal(await page.locator('.registration-back-nav').getByRole('button',{name:'Back',exact:true}).count(),1);assert.equal(await page.locator('.reg-card .back-btn').count(),0);

      if(kind === 'filenames') {
        for (const [index,name] of ['Cheque ... @ # %.pdf','खाता प्रमाण ✅.pdf','a'.repeat(600)+'.pdf'].entries()) {
          await page.getByLabel('Replace Cancelled cheque or bank proof',{exact:true}).setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.from('%PDF-1.7 fixture')});
          await page.waitForFunction(count => window.uploads.length === count || !!document.querySelector('[role="alert"]'),index+1);
          assert.deepEqual(await page.getByRole('alert').allTextContents(),[]);
          await page.getByText(name,{exact:true}).waitFor();
        }
        const uploads=await page.evaluate(()=>window.uploads);
        assert.equal(new Set(uploads.map(row=>row.path)).size,3);
        for(const row of uploads){
          assert.match(row.path,/^applicant\/cheque-[0-9a-f-]{36}[.]pdf$/);
          assert.equal(row.contentType,'application/pdf');
          assert.ok(row.path.length<300);
        }
        continue;
      }
      if(kind==='non-gst') {
        await page.getByLabel('Document type',{exact:true}).selectOption('rent_agreement');
        await page.reload();await page.addScriptTag({content:bundle.outputFiles[0].text});await button('Next Page').click();assert.equal(await page.getByLabel('Document type',{exact:true}).inputValue(),'rent_agreement');assert.equal(await page.getByLabel('Replace Business address proof',{exact:true}).isEnabled(),true);
        const reopened=await page.context().newPage();reopened.on('pageerror',error=>errors.push(error.message));await reopened.goto('https://fixture.invalid/non-gst#non-gst');await reopened.addScriptTag({content:bundle.outputFiles[0].text});await reopened.getByRole('button',{name:'Next Page',exact:true}).click();assert.equal(await reopened.getByLabel('Document type',{exact:true}).inputValue(),'rent_agreement');await reopened.close();
      }
      await button('Next Page').click();
      await button('Continue').click();
      await page.locator('.registration-review-values').getByText('Test Owner',{exact:true}).waitFor();
      if (['clean','non-gst'].includes(kind)) {
        await button('Edit details').click();await page.getByRole('heading',{name:'Business and account details',exact:true}).waitFor();await page.getByRole('textbox',{name:'Business name',exact:true}).fill('Edited Example Services');await page.locator('#local-reg-email').fill('contact@example.com');await page.locator('#local-reg-mobile').fill('9898989898');await button('Next Page').click();await button('Next Page').click();await button('Continue').click();await page.getByText('Edited Example Services',{exact:true}).waitFor();
        await button('Edit details').click();assert.equal(await page.locator('#local-reg-business').inputValue(),'Edited Example Services');assert.equal(await page.locator('#local-reg-email').inputValue(),'contact@example.com');assert.equal(await page.locator('#local-reg-mobile').inputValue(),'9898989898');assert.equal(await page.locator('#local-reg-pan').inputValue(),'AAAPR5055K');await button('Next Page').click();await button('Next Page').click();await button('Continue').click();assert.equal(await page.locator('.registration-review-actions .back-btn').count(),0);assert.equal(await page.locator('.registration-back-nav').getByRole('button',{name:'Back',exact:true}).count(),1);

        await button('Review documents').click();if(kind==='non-gst'){assert.equal(await page.getByLabel('Document type',{exact:true}).inputValue(),'rent_agreement');assert.equal(await page.getByLabel('Replace Business address proof',{exact:true}).isEnabled(),true);await page.getByLabel('Document type',{exact:true}).selectOption('electricity_bill');await button('Next Page').click();await button('Back').click();assert.equal(await page.getByLabel('Document type',{exact:true}).inputValue(),'electricity_bill');await page.getByLabel('Document type',{exact:true}).selectOption('msme_certificate');await button('Back').click();await button('Next Page').click();assert.equal(await page.getByLabel('Document type',{exact:true}).inputValue(),'msme_certificate');}assert.equal(await page.getByLabel('Replace PAN card copy',{exact:true}).count(),1);assert.equal(await page.getByLabel('Replace '+(kind==='non-gst'?'Business address proof':'GST registration certificate'),{exact:true}).count(),1);await button('Next Page').click();await button('Continue').click();await button('Back').click();await page.getByRole('heading',{name:'Choose your community username',exact:true}).waitFor();await button('Continue').click();assert.equal(await page.locator('.registration-review-uploaded').count(),3);
        await page.evaluate(()=>window.holdReview=true);
      }
      await button(kind === 'legacy' ? 'Request staff review' : kind === 'retry' ? 'Retry verification' : 'Submit application').click();
      if (['clean','non-gst'].includes(kind)) {await page.waitForFunction(()=>!!window.releaseReview);for(const name of ['Edit details','Review documents','Back'])assert.equal(await button(name).isDisabled(),true);assert.equal(await button('Checking application…').isDisabled(),true);await page.evaluate(()=>{window.holdReview=false;window.releaseReview();});}
      if (kind==='non-gst-submit-failure') {await page.getByRole('alert').filter({hasText:/Verification temporarily unavailable/}).waitFor();await page.getByRole('heading',{name:'Review and submit',exact:true}).waitFor();assert.equal(await button('Submit application').isEnabled(),true);await page.evaluate(()=>window.failSubmission=false);await button('Submit application').click();}

      if (kind.endsWith('-corrections')) {
        const summary=page.getByRole('region',{name:'Changes needed',exact:true});await summary.waitFor();await page.waitForFunction(()=>document.activeElement?.classList.contains('registration-corrections'));assert.equal(await summary.locator('li').count(),4);assert.equal(await summary.locator('.registration-corrections-note').count(),1);
        await summary.getByRole('button',{name:'Fix PAN',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.id==='local-reg-pan');assert.equal(await summary.isVisible(),true);
        await summary.getByRole('button',{name:'Fix name',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.id==='local-reg-representative-name');
        if(kind.startsWith('non-gst')) {
          await summary.getByRole('button',{name:'Replace proof',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.tagName==='SELECT');await page.getByLabel('Document type',{exact:true}).selectOption('rent_agreement');await page.getByLabel('Replace Business address proof',{exact:true}).setInputFiles({name:'corrected-rent.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 fixture')});await page.getByText('corrected-rent.pdf',{exact:true}).waitFor();
        }else{await summary.getByRole('button',{name:'Fix GSTIN',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.id==='local-reg-gstin');}
        await summary.getByRole('button',{name:'Upload clearer proof',exact:true}).click();await page.waitForFunction(expected=>document.activeElement?.closest('[data-document-kind]')?.getAttribute('data-document-kind')===expected,kind.startsWith('non-gst')?'address':'gst');
        await button('Next Page').click();await button('Continue').click();await button('Resubmit for review').click();await page.getByRole('heading',{name:'Registration pending review',exact:true}).waitFor();const calls=await page.evaluate(()=>window.calls);assert.equal(calls.filter(([name,args])=>name==='verify-kyc'&&!args.prepare&&!args.statusOnly).length,2);continue;
      }
      if (['pan-failure','bank-limit'].includes(kind)) {
        await page.getByRole('alert').filter({ hasText: kind === 'pan-failure' ? 'Document reading timed out.' : 'Too many document checks.' }).waitFor();
        const calls = await page.evaluate(() => window.calls);
        assert.equal(calls.filter(([name,args]) => name === 'verify-kyc' && !args.prepare && !args.statusOnly).length,0);
        continue;
      }
      await page.getByText(kind === 'legacy' ? /submitted successfully/ : kind === 'conflict' ? /check the name on your PAN/ : 'Registration approved').waitFor();
      const calls = await page.evaluate(() => window.calls);
      assert.equal(calls.filter(([name]) => name === 'extract-kyc').length, kind === 'legacy' ? 0 : ['company','llp','partnership'].includes(kind) ? 4 : 3);
      if (kind === 'legacy') assert.deepEqual(calls.filter(([,args]) => !args?.statusOnly), [['verify-kyc', { requestNameReview: true }]]);
      assert.equal(await page.getByText(/Previous decision/).count(), 0);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
