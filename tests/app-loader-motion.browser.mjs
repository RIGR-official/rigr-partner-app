// Edge fallback for motion-capture on Windows. Uses the isolated loopback fixture.
import fs from 'node:fs';import path from 'node:path';import {chromium} from 'playwright-core';import sharp from 'sharp';
const base=path.resolve('.impeccable/review/motion');fs.mkdirSync(base,{recursive:true});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||(process.platform==='win32'?'msedge':undefined),headless:true});
try{for(const reducedMotion of ['no-preference','reduce']){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion});const page=await context.newPage();await page.goto('http://127.0.0.1:5198');await page.locator('.rigr-app-loader').waitFor({state:'detached'});
 for(const action of ['entrance','exit']){
  const dir=path.join(base,'loader-'+(reducedMotion==='reduce'?'reduced':'normal')+'-'+action);fs.mkdirSync(dir,{recursive:true});
  if(action==='exit'){await page.locator('#capture-start').click();await page.waitForTimeout(950);}
  await page.screenshot({path:path.join(dir,'before.png'),clip:{x:0,y:0,width:390,height:700}});
  await page.locator(action==='entrance'?'#capture-start':'#capture-finish').click();const start=Date.now(),frames=[];
  for(const time of action==='entrance'?[0,100,250,450,650,900,1300]:[0,75,150,225,300,400]){
   await page.waitForTimeout(Math.max(0,start+time-Date.now()));const file=path.join(dir,'frame-'+String(time).padStart(4,'0')+'.png');
   await page.screenshot({path:file,clip:{x:0,y:0,width:390,height:700}});
   frames.push({time:Date.now()-start,file,style:await page.locator('.rigr-app-loader').count()?await page.locator('.rigr-app-loader').evaluate(e=>({phase:e.className,opacity:getComputedStyle(e).opacity,draw:getComputedStyle(e.querySelector('.rigr-loader-draw')).animationName,wordmark:getComputedStyle(e.querySelector('.rigr-loader-wordmark')).opacity})):null});
  }
  const files=[path.join(dir,'before.png'),...frames.map(f=>f.file)];const rows=Math.ceil(files.length/4);
  await sharp({create:{width:780,height:350*rows,channels:4,background:'#0D1B2E'}}).composite(await Promise.all(files.map(async(file,i)=>({input:await sharp(file).resize(195,350).toBuffer(),left:(i%4)*195,top:Math.floor(i/4)*350})))).png().toFile(path.join(dir,'filmstrip.png'));
  fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify({action,reducedMotion,viewport:{width:390,height:844},frames,limitations:['Captured in headless Edge; physical low-end device GPU performance is unmeasured.']},null,2));
  if(action==='entrance'){await page.locator('#capture-finish').click();await page.locator('.rigr-app-loader').waitFor({state:'detached'});}
 }
 await context.close();
}console.log(base);}finally{await browser.close();}
