import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({
  stdin: { loader: 'jsx', resolveDir: process.cwd(), contents: `
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import Loader from './src/components/RigrExcavatorLoader.jsx';
    let timestamp=0, next=1;
    const frames=new Map();
    window.requestAnimationFrame=callback=>{const id=next++;frames.set(id,callback);return id;};
    window.cancelAnimationFrame=id=>frames.delete(id);
    window.advance=milliseconds=>{
      for(let step=0;step<milliseconds;step+=10){
        timestamp+=10;
        const callbacks=[...frames.values()];frames.clear();
        callbacks.forEach(callback=>callback(timestamp));
      }
    };
    window.pendingFrames=()=>frames.size;
    function Fixture(){
      const [visible,setVisible]=useState(true);
      window.hide=()=>setVisible(false);
      return <><Loader visible={visible} message="Checking your documents…" fullScreen />
        <Loader visible={visible} size={220} /></>;
    }
    createRoot(document.getElementById('root')).render(<Fixture/>);
  ` },
  bundle: true, write: false, format: 'iife', jsx: 'automatic',
  loader: { '.css': 'empty' },
  logOverride: { 'duplicate-object-key': 'silent' },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const screenshots = fs.mkdtempSync(path.join(os.tmpdir(), 'rigr-excavator-'));
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }));
  await page.goto('https://loader.fixture.invalid');
  await page.addStyleTag({ path: 'src/components/RigrExcavatorLoader.css' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.getByText('Checking your documents…', { exact: true }).waitFor();
  await page.waitForFunction(() => pendingFrames() === 2);
  const samples = [];
  for (let frame = 0; frame <= 300; frame++) {
    await page.evaluate(() => advance(10));
    samples.push(await page.locator('.rigr-excavator-art').first().evaluate(svg => {
      const groups = svg.querySelectorAll('g');
      const particles = [...svg.querySelectorAll('g[fill="#A88656"] circle')];
      const bucket = svg.querySelectorAll('[transform]')[2];
      const mouth = particles.map((_, index) => {
        const position = .3 + index * .1;
        return new DOMPoint(243 + 24 * position, 104 + 7 * position)
          .matrixTransform(bucket.getCTM()).matrixTransform(svg.getCTM().inverse());
      });
      return {
        transforms: [...groups].map(group => group.getAttribute('transform')).filter(Boolean),
        particles: particles.flatMap((particle, index) => particle.getAttribute('opacity') === '1' ? [{
          index, x: Number(particle.getAttribute('cx')), y: Number(particle.getAttribute('cy')),
          mouth: { x: mouth[index].x, y: mouth[index].y },
        }] : []),
      };
    }));
    if ([0, 66, 102, 150, 207, 219, 240, 270, 300].includes(frame)) {
      await page.screenshot({ path: path.join(screenshots, 'frame-' + frame + '.png') });
    }
  }
  assert.equal(samples.slice(0, 209).every(sample => !sample.particles.length), true, 'Soil stays inside until the dump pose');
  assert.ok(samples.slice(211, 270).some(sample => sample.particles.length), 'Dump releases soil');
  for (let index = 0; index < 6; index++) {
    const flight = samples.flatMap(sample => sample.particles.filter(particle => particle.index === index));
    assert.ok(flight.length > 2);
    assert.ok(Math.hypot(flight[0].x - flight[0].mouth.x, flight[0].y - flight[0].mouth.y) < 1, 'Soil starts at the transformed bucket mouth');
    for (let frame = 1; frame < flight.length; frame++) {
      assert.ok(flight[frame].y > flight[frame - 1].y, 'Gravity moves soil toward the ground');
    }
  }
  assert.equal(samples.every(sample => sample.transforms.length === 3), true, 'All three joints stay articulated');
  assert.equal(await page.locator('svg [id]').count(), 0, 'Instances have no duplicate SVG identifiers');
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(screenshots, 'layout-' + width + '.png') });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => pendingFrames() === 0);
  await page.evaluate(() => hide());
  await page.locator('.rigr-excavator-loader').first().waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => pendingFrames()), 0);
  assert.equal(await page.evaluate(() => document.body.style.overflow), '');
  console.log(JSON.stringify({ passed: true, screenshots, framesChecked: samples.length }));
} finally { await browser.close(); }
