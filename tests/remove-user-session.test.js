import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../server/routes/remove-user.js';
import { rejectedUserToken, sessionFailureDiagnostic } from '../server/_sessionVerification.js';
import { freshActionSession } from '../src/lib/sessionRecovery.js';

const actor = '00000000-0000-4000-8000-000000000001';
const target = '00000000-0000-4000-8000-000000000002';
const token = 'e30.' + Buffer.from(JSON.stringify({ session_id: '00000000-0000-4000-8000-000000000003', aal: 'aal2' })).toString('base64url') + '.fixture';

test('removal requires a freshly refreshed session and does not clear credentials on temporary failures', async () => {
  let calls = 0;
  assert.deepEqual(await freshActionSession({ refreshSession: async () => { calls++; return { data: { session: { access_token: 'fresh', user: { id: actor } } } }; } }), { access_token: 'fresh', user: { id: actor } });
  assert.equal(calls, 1);
  for (const error of [{status:503},{code:'refresh_token_not_found',status:400}]) {
    await assert.rejects(freshActionSession({refreshSession:async()=>({error})}), failure=>failure.status===(error.status===503?503:401));
  }
  await assert.rejects(freshActionSession({refreshSession:async()=>({data:{session:null}})}), {status:401});
});

test('JWT rejections are not confused with server key errors or outages and logs redact credentials', () => {
  for (const error of [{status:400,message:'JWT expired'},{status:403,code:'bad_jwt'},{status:401,code:'session_not_found'}]) assert.equal(rejectedUserToken(error),true);
  for (const error of [{status:400,message:'Invalid API key'},{status:401,code:'invalid_api_key'},{status:503,message:'Service unavailable'}]) assert.equal(rejectedUserToken(error),false);
  const diagnostic=sessionFailureDiagnostic({message:'failure '+token+' sb_secret_test',status:400},token,'sb_secret_test');
  assert.equal(diagnostic.message.includes(token),false);assert.equal(diagnostic.message.includes('sb_secret_test'),false);
});

test('removal fails before writes for rejected, unavailable or unauthorized sessions and deletes only an authorized fixture target', async t => {
  Object.assign(process.env,{SUPABASE_URL:'https://removal-session.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-service'});
  let mode='expired';let writes=[];const removedChunks=[],listedOffsets=[];
  t.mock.method(globalThis,'fetch',async(input,init={})=>{
    const url=new URL(input);const method=init.method||'GET';
    if(url.pathname==='/auth/v1/user') {
      if(mode==='expired')return Response.json({msg:'JWT expired'},{status:400});
      if(mode==='outage')return Response.json({message:'Auth service unavailable'},{status:503});
      return Response.json({id:actor});
    }
    if(url.pathname==='/rest/v1/rpc/rigr_session_deadline')return Response.json(mode==='deadline'?'2000-01-01T00:00:00Z':'2099-01-01T00:00:00Z');
    if(url.pathname==='/rest/v1/profiles'&&method==='GET')return Response.json(url.searchParams.get('id')==='eq.'+actor?{id:actor,role:mode==='role'?'admin':'super_admin'}:{id:target,role:'vendor'});
    if(method==='DELETE')writes.push(url.pathname);
    if(mode==='cleanup-failure'&&url.pathname==='/rest/v1/messages'&&method==='DELETE')return Response.json({message:'blocked',code:'23503'},{status:409});
    if(url.pathname.startsWith('/storage/v1/object/list/')){
      if(mode==='large-storage'&&url.pathname.endsWith('/owner-docs')){const {offset}=JSON.parse(init.body);listedOffsets.push(offset);return Response.json(Array.from({length:offset===0?1000:1},(_,index)=>({id:'file-'+(offset+index),name:(offset+index)+'.png'})));}
      return Response.json([]);
    }
    if(url.pathname==='/storage/v1/object/owner-docs'&&method==='DELETE')removedChunks.push(JSON.parse(init.body).prefixes.length);
    if(url.pathname==='/rest/v1/audit_log')return new Response(null,{status:201});
    return Response.json([]);
  });
  const remove=(id=target)=>POST(new Request('https://app.invalid/api/remove-user',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({user_id:id})}));
  for(const [next,status] of [['expired',401],['outage',503],['role',403],['deadline',401]]){
    mode=next;assert.equal((await remove()).status,status,next);assert.deepEqual(writes,[]);
  }
  mode='success';assert.equal((await remove(actor)).status,400);assert.deepEqual(writes,[]);
  assert.equal((await remove()).status,200);
  assert.ok(writes.includes('/rest/v1/profiles'));assert.ok(writes.includes('/auth/v1/admin/users/'+target));
  writes=[];mode='cleanup-failure';assert.equal((await remove()).status,503);assert.equal(writes.includes('/rest/v1/profiles'),false);assert.equal(writes.includes('/auth/v1/admin/users/'+target),false);
  writes=[];mode='large-storage';assert.equal((await remove()).status,200);assert.deepEqual(listedOffsets,[0,1000]);assert.deepEqual(removedChunks,[1000,1]);
});
