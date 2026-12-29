import assert from 'node:assert/strict';
import {build} from 'esbuild';import {chromium} from 'playwright-core';
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
 import {sb,supa} from './src/lib/supa.js';
 window.ready=sb.auth.getSession();
 window.checkDatabase=async()=>{
  await window.ready;let rows=[{id:'one',value:{name:'original'}}];const calls=[];
  window.fetch=async(input,init={})=>{const url=new URL(input);calls.push({method:init.method||'GET',path:url.pathname,query:url.search});await new Promise(resolve=>setTimeout(resolve,10));
   if(init.method==='HEAD')return new Response(null,{status:200,headers:{'content-range':'0-0/1001'}});
   if(init.method==='PATCH')return Response.json([{id:'one'}]);
   if(init.method==='DELETE')return Response.json([{id:'one'}]);
   if(init.method==='POST')return Response.json([{id:'inserted'}]);
   return Response.json(rows);
  };
  const results=await Promise.all(Array.from({length:8},()=>supa.from('equipment').select({eq:{owner_id:'fixture'}})));
  const sharedCalls=calls.length;results[0][0].value.name='changed';const isolated=results[1][0].value.name==='original';
  const count=await supa.from('equipment').count({eq:{status:'pending'}});
  const saved=await supa.from('equipment').update({status:'live'},{eq:{id:'one'},returning:'id'});
  rows=[{id:'new'}];const fresh=await supa.from('equipment').select({eq:{owner_id:'fixture'}});
  const inserted=await supa.from('equipment').insert({id:'inserted'});const removed=await supa.from('equipment').delete({eq:{id:'one'},returning:'id'});
  return{calls,sharedCalls,isolated,count,saved,fresh,inserted,removed};
 };
`},bundle:true,write:false,format:'iife',define:{'import.meta.env':JSON.stringify({VITE_SUPABASE_URL:'https://database.fixture.invalid',VITE_SUPABASE_ANON_KEY:'fixture'}),'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||(process.platform==='win32'?'msedge':undefined),headless:true});
try{const page=await browser.newPage();await page.route('**/*',route=>route.request().isNavigationRequest()?route.fulfill({contentType:'text/html',body:'<div></div>'}):route.abort());await page.goto('https://app.fixture.invalid');await page.addScriptTag({content:bundle.outputFiles[0].text});const result=await page.evaluate(()=>window.checkDatabase());
 assert.equal(result.sharedCalls,1);assert.equal(result.isolated,true);assert.equal(result.count,1001);assert.ok(result.calls.some(call=>call.method==='HEAD'));
 assert.match(result.calls.find(call=>call.method==='PATCH').query,/select=id/);assert.deepEqual(result.fresh,[{id:'new'}]);assert.deepEqual(result.saved,[{id:'one'}]);assert.deepEqual(result.inserted,[{id:'inserted'}]);assert.deepEqual(result.removed,[{id:'one'}]);
 console.log('Real database adapter coalesces 8 reads to 1, uses HEAD counts, returns confirmed mutations and performs fresh reads after writes.');
}finally{await browser.close();}
