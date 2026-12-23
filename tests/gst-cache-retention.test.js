import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareVendorGst } from '../server/_vendorVerification.js';
import { gstChecksum } from '../src/lib/validate.js';

test('GST cache lasts 24 hours, reuses matching responses, and refreshes expired responses',async t=>{
  process.env.GSTINAPI_KEY='fixture';
  const pan='AAAPR5055K',base='07'+pan+'1Z',gstin=base+gstChecksum(base);
  const profile={id:'fixture',status:'draft',pan,gstin};
  let saved,lookups=0;
  t.mock.method(globalThis,'fetch',async(url)=>{
    assert.equal(new URL(url).hostname,'www.gstinapi.in');
    lookups++;
    return Response.json({success:true,data:{gstin,status:'Active',legal_name:'Test Owner',trade_name:'Example Services'}});
  });
  const sb={from:table=>{
    assert.equal(table,'vendor_gst_prechecks');
    return{
      select:()=>{
        const equal={};let cutoff;
        const query={
          eq:(name,value)=>{equal[name]=value;return query},
          gt:(name,value)=>{assert.equal(name,'expires_at');cutoff=value;return query},
          maybeSingle:async()=>{
            assert.deepEqual(equal,{owner_id:profile.id,gstin,pan});
            return{data:saved&&saved.expires_at>cutoff?{result:saved.result}:null};
          },
        };return query;
      },
      upsert:async record=>{saved=record;return{}},
    };
  }};
  const before=Date.now();
  await prepareVendorGst(sb,profile);
  const after=Date.now();
  assert.ok(Date.parse(saved.expires_at)>=before+86400000);
  assert.ok(Date.parse(saved.expires_at)<=after+86400000);
  await prepareVendorGst(sb,profile);
  assert.equal(lookups,1);
  saved.expires_at=new Date(Date.now()-1000).toISOString();
  await prepareVendorGst(sb,profile);
  assert.equal(lookups,2);
});
