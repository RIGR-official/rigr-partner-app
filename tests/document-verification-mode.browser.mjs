import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const bundle=await build({stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
 import {createRoot} from 'react-dom/client';
 import DocumentVerificationMode from './src/components/DocumentVerificationMode.jsx';
 createRoot(document.getElementById('root')).render(<><DocumentVerificationMode/><main><h1>Vendor registration</h1><label>Business name<input required/></label><button>Next</button></main></>);
`},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 for(const width of [320,390,768,1440])for(const simulated of [true,false]){
 const page=await browser.newPage({viewport:{width,height:850}});
 await page.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html',body:'<div id="root"></div>'}):route.request().url().endsWith('/api/document-verification-mode')?route.fulfill({json:{simulated}}):route.abort());
 await page.goto('https://fixture.invalid/register');await page.addScriptTag({content:bundle.outputFiles[0].text});
 if(simulated){await page.getByRole('status').waitFor();assert.match(await page.getByRole('status').innerText(),/simulated/);assert.equal(await page.getByRole('status').evaluate(el=>el.scrollWidth<=el.clientWidth),true);}else{await page.getByRole('heading').waitFor();assert.equal(await page.getByRole('status').count(),0);}
 await page.getByLabel('Business name').fill('Synthetic QA Equipment');assert.equal(await page.getByLabel('Business name').inputValue(),'Synthetic QA Equipment');await page.close();
 }
 console.log('PASS: non-production indicator, real-mode hidden state, 320–1440px and form interaction');
}finally{await browser.close();}
