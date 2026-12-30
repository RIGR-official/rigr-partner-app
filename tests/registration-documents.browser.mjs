// Actual upload component with isolated storage/extraction fixtures, never production calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
const bundle=await build({stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
import {useState} from 'react';import {createRoot} from 'react-dom/client';import Documents from './src/components/RegistrationDocuments.jsx';import {createRegistrationDocumentUpload,requiredRegistrationDocuments,MAX_REGISTRATION_DOCUMENT_BYTES} from './shared/registrationDocuments.js';import {startTranslator,setLang} from './src/lib/i18n.js';
import {prepareRegistrationCameraPhoto} from './src/lib/registrationCameraPhoto.js';
import {combineGstCertificatePhotos} from './src/lib/gstCertificatePhotos.js';
import {validateGstCertificate} from './shared/gstCertificate.js';
const mode=new URLSearchParams(location.search).get('case');window.fixture={calls:[],fail:false,hold:false};window.lang=setLang;
function Fixture(){const [gst,setGst]=useState(mode!=='non-gst');const [docs,setDocs]=useState([]);const [checks,setChecks]=useState({});const [busy,setBusy]=useState({});const [error,setError]=useState('');window.setReading=(path,text)=>setChecks(c=>({...c,[path]:text}));
const upload=async(kind,files,fromCamera,{combineGstPhotos}={})=>{setBusy(c=>({...c,[kind]:true}));try{const file=combineGstPhotos?await combineGstCertificatePhotos(files,MAX_REGISTRATION_DOCUMENT_BYTES):fromCamera?await prepareRegistrationCameraPhoto(files[0],MAX_REGISTRATION_DOCUMENT_BYTES):files[0];if(mode==='company'&&kind==='gst')await validateGstCertificate(file);const data=await createRegistrationDocumentUpload('owner',kind,file);fixture.calls.push({kind,path:data.path,type:data.contentType,name:file.name,size:file.size,pages:mode==='company'&&kind==='gst'?(await (await import('pdf-lib')).PDFDocument.load(await file.arrayBuffer())).getPageCount():null});if(fixture.hold)await new Promise(resolve=>fixture.release=resolve);if(fixture.fail)throw Error('Storage unavailable. Retry upload.');setDocs(c=>[...c.filter(d=>d.kind!==kind),{id:kind,kind,path:data.path,original_name:file.name}]);setChecks(c=>({...c,[data.path]:'Ready for verification'}));return true;}catch(e){setError(e.message);}finally{setBusy(c=>({...c,[kind]:false}));}};
return <main className="wrap reg-page"><section className="reg-card stack"><h1>Business Documents</h1>{error&&<p role="alert">{error}</p>}<Documents businessType={mode==='company'?'company':'proprietor'} hasGst={gst} onToggleGst={()=>{if(mode==='locked'){setError('Clear GSTIN before continuing without GST.');return;}if(docs.some(d=>d.kind==='gst')){setError('Remove the uploaded GST certificate first.');return;}setGst(v=>!v);}} onError={setError} savedDocuments={docs} onChoose={upload} onRemoveGst={()=>{setDocs(c=>c.filter(d=>d.kind!=='gst'));setGst(false);}} checks={checks} uploading={busy} maximumBytes={MAX_REGISTRATION_DOCUMENT_BYTES}/><button disabled={!requiredRegistrationDocuments(gst).every(kind=>docs.some(d=>d.kind===kind))||Object.values(busy).some(Boolean)}>Next Page</button></section></main>;
}createRoot(document.getElementById('root')).render(<Fixture/>);startTranslator();
`},bundle:true,write:false,jsx:'automatic',format:'iife',logOverride:{'duplicate-object-key':'silent'},define:{'import.meta.env':JSON.stringify({VITE_SUPABASE_URL:'https://fixture.invalid',VITE_SUPABASE_ANON_KEY:'fixture'}),'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({channel:process.env.RIGR_BROWSER||'msedge',headless:true});const out=process.env.RIGR_SCREENSHOT_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'rigr-documents-'));fs.mkdirSync(out,{recursive:true});
try{const page=await browser.newPage({viewport:{width:400,height:900}});page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'}):route.abort());const open=async(mode='gst')=>{await page.goto('https://docs.fixture.invalid/?case='+mode);await page.addStyleTag({content:fs.readFileSync('src/styles.css','utf8')});await page.addScriptTag({content:bundle.outputFiles[0].text});};const file=name=>({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 fixture')});const upload=(label,name='proof.pdf')=>page.getByLabel(label,{exact:true}).setInputFiles(file(name));
await open();const optional=page.locator('.registration-optional-proof');assert.equal(await optional.locator('.registration-disclosure-arrow').count(),1);await optional.locator('summary').press('Enter');assert.equal(await optional.evaluate(el=>el.open),true);assert.notEqual(await optional.locator('svg.registration-disclosure-arrow').evaluate(el=>getComputedStyle(el).transform),'none');await optional.locator('summary').press('Space');assert.equal(await optional.evaluate(el=>el.open),false);assert.equal(await page.getByLabel('Upload GST registration certificate',{exact:true}).count(),1);assert.equal(await page.getByLabel('Upload Business address proof',{exact:true}).isVisible(),false);await upload('Upload PAN card copy','PAN ... हिंदी # @ %.pdf');await page.getByText('1 of 3 required files uploaded',{exact:true}).waitFor();await upload('Upload GST registration certificate');await page.getByText('2 of 3 required files uploaded',{exact:true}).waitFor();await page.evaluate(()=>fixture.hold=true);await upload('Upload Cancelled cheque or bank proof');await page.waitForFunction(()=>!!fixture.release);assert.equal(await page.getByRole('button',{name:'Next Page',exact:true}).isDisabled(),true);await page.evaluate(()=>{fixture.hold=false;fixture.release();});await page.getByText('3 of 3 required files uploaded',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Next Page',exact:true}).isEnabled(),true);
await page.getByRole('button',{name:'No',exact:true}).click();await page.getByRole('alert').filter({hasText:/Remove the uploaded/i}).waitFor();assert.equal(await page.getByRole('button',{name:'Yes',exact:true}).getAttribute('aria-pressed'),'true');await page.getByRole('button',{name:'Remove GST certificate',exact:true}).click();await page.getByText('2 of 3 required files uploaded',{exact:true}).waitFor();assert.equal(await page.getByLabel('Upload GST registration certificate',{exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Next Page',exact:true}).isDisabled(),true);
assert.equal(await page.getByLabel('Upload Business address proof',{exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('Document type',{exact:true}).locator('option[value=other]').isDisabled(),true);
for(const type of ['electricity_bill','rent_agreement','msme_certificate']){await page.getByLabel('Document type',{exact:true}).selectOption(type);await upload(type==='electricity_bill'?'Upload Business address proof':'Replace Business address proof',type+'.pdf');await page.getByText(type+'.pdf',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Next Page',exact:true}).isEnabled(),true);}
await page.evaluate(()=>fixture.fail=true);await upload('Replace Business address proof','failed.pdf');await page.getByRole('alert').filter({hasText:/Storage unavailable/i}).waitFor();assert.equal(await page.getByText('msme_certificate.pdf',{exact:true}).count(),1);assert.equal(await page.getByText('failed.pdf',{exact:true}).count(),0);await page.evaluate(()=>fixture.fail=false);await upload('Replace Business address proof','retry.pdf');await page.getByText('retry.pdf',{exact:true}).waitFor();await page.evaluate(()=>{const last=fixture.calls.at(-1);setReading(last.path,'Document reading timed out. Please retry.');});await page.locator('.registration-reading-state.needs-attention').filter({hasText:/timed out/}).waitFor();
await page.locator('.registration-file-rules').filter({hasText:'Up to 5 MB each'}).waitFor();
const maxSizePdf=Buffer.alloc(5*1024*1024);maxSizePdf.write('%PDF-1.7');await page.getByLabel('Replace PAN card copy',{exact:true}).setInputFiles({name:'limit.pdf',mimeType:'application/pdf',buffer:maxSizePdf});await page.getByText('limit.pdf',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>fixture.calls.at(-1).size),5*1024*1024);const before=await page.evaluate(()=>fixture.calls.length);await page.getByLabel('Replace PAN card copy',{exact:true}).setInputFiles({name:'large.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(5242881)});await page.getByRole('alert').filter({hasText:/5 MB/}).first().waitFor();assert.equal(await page.evaluate(()=>fixture.calls.length),before);await page.getByLabel('Replace PAN card copy',{exact:true}).setInputFiles({name:'empty.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(0)});await page.getByRole('alert').filter({hasText:/1 byte/}).first().waitFor();assert.equal(await page.evaluate(()=>fixture.calls.length),before);await page.getByLabel('Replace PAN card copy',{exact:true}).setInputFiles({name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a pdf')});await page.getByRole('alert').filter({hasText:/Upload a PDF/}).waitFor();await upload('Replace PAN card copy','replacement.pdf');await page.getByText('replacement.pdf',{exact:true}).waitFor();
for(const width of [320,400,504,768,1440])for(const lang of ['en','hi']){await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),lang);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Document layout '+width+' '+lang);if(lang==='en'&&[400,768].includes(width))await page.screenshot({path:out+'/without-gst-'+width+'.png',fullPage:true});}await page.evaluate(()=>window.lang('en'));await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'200 percent documents');await page.evaluate(()=>document.documentElement.style.fontSize='');
await open('locked');await page.getByRole('button',{name:'No',exact:true}).click();await page.getByRole('alert').filter({hasText:/Clear GSTIN/}).waitFor();assert.equal(await page.getByRole('button',{name:'Yes',exact:true}).getAttribute('aria-pressed'),'true');await page.locator('.registration-optional-proof summary').click();await page.getByLabel('Document type',{exact:true}).selectOption('electricity_bill');await upload('Upload Business address proof','optional.pdf');await page.getByText('optional.pdf',{exact:true}).waitFor();await page.getByText('0 of 3 required files uploaded',{exact:true}).waitFor();await page.setViewportSize({width:400,height:900});await page.screenshot({path:out+'/with-gst-400.png',fullPage:true});assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,cases:['GST requirements and guarded toggle/removal','Non-GST address requirement and all three proof choices','Optional address does not count as required GST proof','Busy upload, replacement safety, retry, filenames and reading errors','Empty/oversized/fake document validation','English/Hindi at five widths plus 200% text'],screenshots:out},null,2));
const touch = await page.context().newCDPSession(page);
await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await open('non-gst');
const sources = page.getByRole('dialog', { name: 'Upload document' });
const chooseSource = async (document, source) => {
  await page.getByRole('button', { name: document, exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), sources.getByRole('button', { name: source }).click()]);
  return chooser;
};
const camera = await chooseSource('PAN card copy: Upload', 'Take photo');
assert.equal(await camera.element().getAttribute('capture'), 'environment');
assert.equal(camera.isMultiple(), false);
const jpeg = await sharp({ create: { width: 2200, height: 1600, channels: 3, background: '#dedede' } }).jpeg().toBuffer();
await camera.setFiles({ name: 'camera-pan.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([jpeg, Buffer.alloc(5 * 1024 * 1024)]) });
await page.getByText('camera-pan.jpg', { exact: true }).waitFor();
assert.ok(await page.evaluate(() => fixture.calls[0].kind === 'pan' && fixture.calls[0].type === 'image/jpeg' && fixture.calls[0].size <= 5 * 1024 * 1024));
const device = await chooseSource('Cancelled cheque or bank proof: Upload', 'Choose from device');
assert.equal(await device.element().getAttribute('capture'), null);
await device.setFiles(file('bank-proof.pdf'));
await page.getByText('bank-proof.pdf', { exact: true }).waitFor();
assert.equal(await page.evaluate(() => fixture.calls[1].kind), 'cheque');
assert.deepEqual(errors, []);
console.log('Mobile camera capture and PDF selection upload directly to the selected document row.');

assert.equal(await page.getByText('0 of 3 page photos added', { exact: true }).count(), 0);
await open('company');
const gstRow = page.locator('[data-document-kind="gst"]');
await gstRow.getByText('3 Pages Pdf or 3 photos of GST', { exact: true }).waitFor();
assert.equal(await gstRow.getByText('0 of 3 page photos added', { exact: true }).count(), 0);
const gstCamera = async action => chooseSource(`GST registration certificate: ${action}`, 'Take photo');
for (const number of [1, 2, 3]) {
  const capture = await gstCamera('Upload');
  await capture.setFiles({ name: `page-${number}.jpg`, mimeType: 'image/jpeg', buffer: jpeg });
  await gstRow.getByText(`${number} of 3 page photos added`, { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => fixture.calls.length), 0);
}
await gstRow.getByRole('button', { name: 'Remove page 2' }).click();
assert.equal(await gstRow.getByRole('button', { name: 'Upload 3 GST page photos' }).count(), 0);
const retake = await gstCamera('Upload');
await retake.setFiles({ name: 'page-2-retake.jpg', mimeType: 'image/jpeg', buffer: jpeg });
await gstRow.getByText('Page 2 · page-2-retake.jpg', { exact: true }).waitFor();
await gstRow.getByRole('button', { name: 'Upload 3 GST page photos' }).click();
await gstRow.getByText('GST-certificate.pdf', { exact: true }).waitFor();
assert.equal(await page.evaluate(() => fixture.calls[0].pages), 3);

const pdfFixture = async count => {
  const pdf = await PDFDocument.create();
  for (let pageNumber = 0; pageNumber < count; pageNumber++) pdf.addPage();
  return { name: `gst-${count}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
};
const shortPdf = await chooseSource('GST registration certificate: Replace', 'Choose from device');
await shortPdf.setFiles(await pdfFixture(2));
await page.getByRole('alert').filter({ hasText: /at least 3 pages/ }).waitFor();
assert.equal(await page.evaluate(() => fixture.calls.length), 1);
const completePdf = await chooseSource('GST registration certificate: Replace', 'Choose from device');
await completePdf.setFiles(await pdfFixture(4));
await gstRow.getByText('gst-4.pdf', { exact: true }).waitFor();
assert.equal(await page.evaluate(() => fixture.calls[1].pages), 4);
console.log('Company GST upload stages three photos in order, rejects a short PDF and accepts a longer PDF.');
}finally{await browser.close();}
