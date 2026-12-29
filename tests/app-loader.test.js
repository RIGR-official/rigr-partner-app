import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppLoaderStore } from '../src/lib/appLoaderStore.js';
function rig() {
  let id = 0; const frames = new Map(), timers = new Map();
  const store = createAppLoaderStore({ frame: cb => { frames.set(++id,cb);return id; }, cancelFrame: id => frames.delete(id), later: (cb,ms) => {timers.set(++id,{cb,ms});return id;},cancelLater:id=>timers.delete(id) });
  const tick=()=>{const jobs=[...frames.values()];frames.clear();jobs.forEach(cb=>cb());};
  const run=ms=>{const entries=[...timers.entries()].filter(([,v])=>v.ms===ms);entries.forEach(([id,v])=>{timers.delete(id);v.cb();});};
  return {store,tick,run,frames,timers};
}
test('concurrent launch work waits for all operations, including new work during exit',()=>{
  const r=rig(), off=r.store.mount(), finish=r.store.begin(), second=r.store.begin();
  finish();finish();r.tick();r.tick();assert.equal(r.store.getSnapshot(),'loading');
  second();r.tick();r.tick();assert.equal(r.store.getSnapshot(),'exiting');
  const late=r.store.begin();r.run(300);assert.equal(r.store.getSnapshot(),'loading');
  late();r.tick();r.tick();r.run(300);assert.equal(r.store.getSnapshot(),'idle');off();
});
test('ordinary operations cannot reactivate a completed launch',()=>{
  const r=rig();r.store.mount();r.tick();r.tick();r.run(300);r.store.begin()();assert.equal(r.store.getSnapshot(),'idle');
  r.store.start();assert.equal(r.store.getSnapshot(),'loading');
});
test('a stalled launch becomes actionable error, and stale releases cannot dismiss it',()=>{
  const r=rig();r.store.mount();const finish=r.store.begin();r.run(30000);assert.equal(r.store.getSnapshot(),'error');finish();r.tick();assert.equal(r.store.getSnapshot(),'error');
  r.store.start();r.tick();r.tick();r.run(300);assert.equal(r.store.getSnapshot(),'idle');
});
test('unmount clears every timer and a StrictMode remount still completes',()=>{
  const r=rig(),off=r.store.mount(),finish=r.store.begin();finish();off();assert.equal(r.timers.size,0);assert.equal(r.frames.size,0);r.store.mount();r.tick();r.tick();r.run(300);assert.equal(r.store.getSnapshot(),'idle');
});
