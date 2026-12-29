import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
const bundle = await build({stdin:{loader:'js',resolveDir:process.cwd(),contents:`
import { sb, supa } from './src/lib/supa.js';
window.checkRemoval = async mode => {
 const requests = []; let refreshes = 0;
 sb.auth.refreshSession = async () => {
  refreshes++;
  if(mode === 'offline') return {error:{status:503}};
  if(mode === 'expired') return {error:{status:400,code:'refresh_token_not_found'}};
  return {data:{session:{access_token:'fresh-access-token'}}};
 };
 window.fetch = async (url, options) => { requests.push({url, method:options.method, headers:options.headers, body:options.body});
  return mode === 'denied' ? Response.json({error:'Only Super Admin can remove users.'},{status:403})
   : mode === 'service-failure' ? Response.json({error:'Verification unavailable'},{status:503}) : Response.json({ok:true});
 };
 let result,error;
 try { result = await supa.callFn('remove-user',{user_id:'fixture-target'}); } catch(cause) {error={status:cause.status,message:cause.message};}
 return {requests,refreshes,result,error};
};
`},bundle:true,write:false,format:'iife',define:{'import.meta.env':JSON.stringify({VITE_SUPABASE_URL:'https://session.fixture.invalid',VITE_SUPABASE_ANON_KEY:'fixture',VITE_API_BASE:'/api'}),'process.env.NODE_ENV':'"production"'}});
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||(process.platform==='win32'?'msedge':undefined),headless:true});
try {
 const page=await browser.newPage();await page.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html',body:'<div></div>'}):route.abort());
 await page.goto('https://app.fixture.invalid');await page.addScriptTag({content:bundle.outputFiles[0].text});
 for(const mode of ['success','expired','offline','denied','service-failure']) {
  const result=await page.evaluate(mode=>window.checkRemoval(mode),mode);
  assert.equal(result.refreshes,1,mode);
  assert.equal(result.requests.length,['expired','offline'].includes(mode)?0:1,mode+' never replays a destructive request');
  if(result.requests.length){assert.equal(result.requests[0].headers.Authorization,'Bearer fresh-access-token');assert.equal(JSON.parse(result.requests[0].body).user_id,'fixture-target');}
  if(mode==='success')assert.deepEqual(result.result,{ok:true});
  else assert.equal(result.error.status,{expired:401,offline:503,denied:403,'service-failure':503}[mode]);
 }
 console.log('Removal refreshes its session once, sends the fresh token, blocks expired/offline sessions and never retries deletion.');
} finally {await browser.close();}
