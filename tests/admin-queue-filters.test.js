import test from 'node:test';
import assert from 'node:assert/strict';
import { filterAdminQueue, loadAdminQueueRows, MISSING_QUEUE_VALUE } from '../src/lib/adminQueueFilters.js';
const now=Date.parse('2026-12-29T10:00:00Z');
const rows=[{id:'new',city:'Delhi',mobile:'919266687051',status:'requested',created_at:'2026-12-29T00:00:00Z'}, {id:'old',city:'Jaipur',status:'assigned',created_at:'2026-12-01T10:00:00Z'}, {id:'none',city:null,status:'declined',created_at:null}];

test('queue search, field filters and date filters combine without mutating source records',()=>{
 const original=structuredClone(rows);
 assert.deepEqual(filterAdminQueue(rows,{search:'+91 92666 87051',values:{city:'Delhi'},period:'today',now}).map(r=>r.id),['new']);
 assert.deepEqual(filterAdminQueue(rows,{values:{city:MISSING_QUEUE_VALUE}}).map(r=>r.id),['none']);
 assert.deepEqual(filterAdminQueue(rows,{values:{status:'assigned'},period:'month',now}).map(r=>r.id),['old']);
 assert.deepEqual(filterAdminQueue(rows,{search:'no match'}),[]);
 assert.deepEqual(rows,original);
});
test('date windows use Indian calendar days and missing dates remain findable',()=>{
 const boundary=[{id:'start',created_at:'2026-12-28T18:30:00Z'},{id:'before',created_at:'2026-12-28T18:29:59Z'},{id:'future',created_at:'2027-01-01'}];
 assert.deepEqual(filterAdminQueue(boundary,{period:'today',now}).map(r=>r.id),['start']);
 assert.deepEqual(filterAdminQueue(rows,{period:'undated',now}).map(r=>r.id),['none']);
 assert.deepEqual(filterAdminQueue(rows,{period:'week',now}).map(r=>r.id),['new']);
});
test('date sorting keeps undated records last in either direction',()=>{
 assert.deepEqual(filterAdminQueue(rows).map(r=>r.id),['new','old','none']);
 assert.deepEqual(filterAdminQueue(rows,{sort:'oldest'}).map(r=>r.id),['old','new','none']);
});
test('queue loading reads all pages and preserves authorized query constraints',async()=>{
 const records=Array.from({length:1031},(_,i)=>({id:String(i)}));const calls=[];
 const db={from:table=>({select:async opts=>{assert.equal(table,'reports');assert.deepEqual(opts.eq,{status:'held'});calls.push(opts);return records.slice(opts.offset,opts.offset+opts.limit);}})};
 assert.deepEqual(await loadAdminQueueRows(db,'reports',{eq:{status:'held'},limit:30}),records);
 assert.deepEqual(calls.map(o=>o.offset),[0,500,1000]);
});
test('failed later pages reject instead of exposing incomplete counts',async()=>{
 const db={from:()=>({select:async opts=>{if(opts.offset)throw Error('Network unavailable');return Array.from({length:500},(_,id)=>({id}));}})};
 await assert.rejects(loadAdminQueueRows(db,'reports'),/Network unavailable/);
});
