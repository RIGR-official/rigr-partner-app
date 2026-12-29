import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadCoordinator } from '../src/lib/readCoordinator.js';
import { boundedOperations } from '../server/_boundedOperations.js';

test('identical concurrent reads share transport but receive independent objects and no completed response is cached',async()=>{
 const reads=createReadCoordinator();let calls=0;let release;
 const load=async()=>{calls++;await new Promise(resolve=>release=resolve);return [{id:1,nested:{value:'original'}}];};
 const first=reads.run('profiles','select',{eq:{id:1},columns:'id'},load);
 const second=reads.run('profiles','select',{columns:'id',eq:{id:1}},load);
 await Promise.resolve();assert.equal(calls,1);release();const [a,b]=await Promise.all([first,second]);a[0].nested.value='changed';assert.equal(b[0].nested.value,'original');
 await reads.run('profiles','select',{eq:{id:1},columns:'id'},async()=>{calls++;return[];});assert.equal(calls,2);
});
test('writes and session boundaries prevent reuse of older in-flight reads',async()=>{
 const reads=createReadCoordinator();let release;const old=reads.run('profiles','select',{},()=>new Promise(resolve=>release=resolve));await Promise.resolve();
 reads.invalidate('profiles');assert.deepEqual(await reads.run('profiles','select',{},async()=>['after write']),['after write']);
 reads.clear();assert.deepEqual(await reads.run('profiles','select',{},async()=>['other session']),['other session']);release(['old']);assert.deepEqual(await old,['old']);
});
test('failed reads and callback filters are never silently reused',async()=>{
 const reads=createReadCoordinator();await assert.rejects(reads.run('equipment','select',{},async()=>{throw Error('offline');}),/offline/);
 assert.deepEqual(await reads.run('equipment','select',{},async()=>['recovered']),['recovered']);let calls=0;
 await Promise.all([1,2].map(()=>reads.run('equipment','select',{filter:()=>true},async()=>{calls++;return[];})));assert.equal(calls,2);
});
test('bounded cleanup enforces its concurrency cap and waits for a failed batch before stopping',async()=>{
 let active=0,max=0;const done=[];
 await assert.rejects(boundedOperations([0,1,2,3,4,5],async value=>{active++;max=Math.max(active,max);await new Promise(resolve=>setTimeout(resolve,5));active--;done.push(value);if(value===1)throw Error('cleanup failure');},3),/cleanup failure/);
 assert.equal(max,3);assert.equal(active,0);assert.deepEqual(done.sort(),[0,1,2]);
});

test('a later retry does not join a stalled old read indefinitely',async()=>{
 let time=0,release;const reads=createReadCoordinator({now:()=>time,maxSharedAge:2000});
 const old=reads.run('profiles','select',{},()=>new Promise(resolve=>release=resolve));await Promise.resolve();
 time=2001;assert.deepEqual(await reads.run('profiles','select',{},async()=>['fresh retry']),['fresh retry']);release(['late']);assert.deepEqual(await old,['late']);
});
