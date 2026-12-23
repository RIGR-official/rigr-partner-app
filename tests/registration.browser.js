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
        mobile: '919876543210', business_type: entityType, business_name: 'Example Services',
        representative_name: 'Test Owner', representative_role: 'principal', pan: entityType === 'company' ? 'AAACR5055K' : entityType === 'proprietor' ? 'AAAPR5055K' : 'AAAFR5055K',
        alias_id: 'alias', rejection_source: 'ai', reviewed_at: '2026-12-21T12:00:00Z',
        reject_reason: 'The applicant name differs from the proprietor’s PAN name. The PAN holder name differs from the GST legal name.'
      };
      const docs = ['pan','gst','cheque', ...(entityType === 'proprietor' ? [] : ['authority'])].map(kind => ({ kind, id: kind, path: 'fixture/' + kind, owner_id: profile.id }));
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
      db.rpc = async (name, args) => { window.calls.push([name,args]); tables.profiles = []; };
      db.callFn = async (name, args) => {
        window.calls.push([name,args]);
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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }) : route.abort());
    const button = name => page.getByRole('button', { name, exact: true });
    for (const kind of ['legacy','retry','conflict','clean','staff','result-pending','result-rejected','result-approved','company','llp','partnership','bank-recovery','pan-failure','bank-limit','filenames']) {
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
      assert.equal(await page.getByText('Proof of signing authority', { exact: false }).count(), 0);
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
      await button('Next Page').click();
      await button('Continue').click();
      await page.getByText(/Test Owner · (Proprietor|Director|Designated partner|Partner)/).waitFor();
      await button(kind === 'legacy' ? 'Request staff review' : kind === 'retry' ? 'Retry verification' : 'Submit').click();
      if (['pan-failure','bank-limit'].includes(kind)) {
        await page.getByRole('alert').filter({ hasText: kind === 'pan-failure' ? 'Document reading timed out.' : 'Too many document checks.' }).waitFor();
        const calls = await page.evaluate(() => window.calls);
        assert.equal(calls.filter(([name,args]) => name === 'verify-kyc' && !args.prepare && !args.statusOnly).length,0);
        continue;
      }
      await page.getByText(kind === 'legacy' ? /submitted successfully/ : kind === 'conflict' ? /check the name on your PAN/ : 'Registration approved').waitFor();
      const calls = await page.evaluate(() => window.calls);
      assert.equal(calls.filter(([name]) => name === 'extract-kyc').length, kind === 'legacy' ? 0 : 3);
      if (kind === 'legacy') assert.deepEqual(calls.filter(([,args]) => !args?.statusOnly), [['verify-kyc', { requestNameReview: true }]]);
      assert.equal(await page.getByText(/Previous decision/).count(), 0);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
