import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const result=await build({stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client';import Review from './src/components/RegistrationReview.jsx';import {startTranslator,setLang} from './src/lib/i18n.js';
const gst=new URLSearchParams(location.search).get('case')==='gst';
const values={business_name:'Sharma solutions',business_type:'proprietor',representative_name:'Abhishek Ratti',representative_role:'principal',pan:'AAAPR7690Q',gstin:gst?'03AAAPR7690Q1Z5':'',email:''};
const documents=['pan','cheque',gst?'gst':'address'].map(kind=>({kind,path:kind+'.pdf'}));
createRoot(document.getElementById('root')).render(<main className="reg-page wrap"><Review values={values} username="ShamsherRalph" documents={documents} hasGst={gst} canSubmit busy={false} submitLabel="Submit application" onEdit={()=>{}} onDocuments={()=>{}} onBack={()=>{}} onSubmit={()=>{}}/></main>);window.lang=setLang;startTranslator();
`},bundle:true,write:false,jsx:'automatic',format:'iife',logOverride:{'duplicate-object-key':'silent'},define:{'import.meta.env':JSON.stringify({VITE_SUPABASE_URL:'https://fixture.invalid',VITE_SUPABASE_ANON_KEY:'fixture'}),'process.env.NODE_ENV':'"production"'}});
const out=process.env.RIGR_SCREENSHOT_DIR||fs.mkdtempSync(path.join(os.tmpdir(),'rigr-final-review-'));fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});
  const asset=new URL(route.request().url()).pathname;
  if(/^\/(?:icons\/industrial\/[a-z-]+\.webp|fonts\/[a-z0-9-]+\.woff2)$/.test(asset)&&fs.existsSync('public'+asset))return route.fulfill({body:fs.readFileSync('public'+asset),contentType:asset.endsWith('.webp')?'image/webp':'font/woff2'});
  return route.abort();
 });
 for(const mode of ['gst','non-gst']) {
  await page.goto('https://review.fixture.invalid/?case='+mode);await page.addStyleTag({content:fs.readFileSync('src/styles.css','utf8')});await page.addScriptTag({content:result.outputFiles[0].text});await page.evaluate(()=>window.lang('en'));
  assert.equal(await page.locator('.registration-review-uploaded').count(),3);
  assert.equal(await page.getByText(mode==='gst'?/^GST certificate$/i:/^Address proof$/i).count(),1);
  assert.equal((await page.locator('.registration-review-values').innerText()).includes('AAAPR7690Q'),false);
  for(const width of [320,400,504,768,1440])for(const lang of ['en','hi']) {
   await page.setViewportSize({width,height:900});await page.evaluate(lang=>window.lang(lang),lang);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,mode+' '+lang+' '+width);
   if(lang==='en'&&[400,768].includes(width))await page.screenshot({path:out+'/'+mode+'-'+width+'.png',fullPage:true});
  }
  await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'200 percent '+mode);await page.evaluate(()=>document.documentElement.style.fontSize='');
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,screenshots:out}));
}finally{await browser.close();}
