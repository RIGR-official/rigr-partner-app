import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVendorRegistration } from '../server/_vendorVerification.js';
import { gstChecksum } from '../src/lib/validate.js';

const person='Test Owner';
const business='Example Industries';
const pan='AAAPR5055K',base='07'+pan+'1Z',gstin=base+gstChecksum(base);
const profile={status:'draft',pan,gstin,business_name:business,business_type:'proprietor',
  representative_role:'principal',representative_name:person};
const docs=['pan','gst','cheque'].map(kind=>({kind,id:kind,path:'fixture/'+kind}));
async function verify(title,panType='pan'){
  const fields={
    pan:{document_type:panType,pan:panType==='pan'?pan:null,holder_name:panType==='pan'?person:null},
    gst:{document_type:'gst',gstin,holder_name:person,business_name:business},
    cheque:{document_type:'bank',holder_name:title,account_number:'000012345678',ifsc:'TEST0001234'},
  };
  return checkVendorRegistration(profile,docs,docs.map(d=>({document_id:d.id,source_path:d.path,
    extracted:{readable:true,visual_issues:[],uncertain_fields:[],...fields[d.kind]}})),
    {gstLookup:async()=>({status:'active',legalName:person,tradeName:business})});
}
for(const title of [
  business,'FOR '+business,'For: '+business,'M/s. '+business,'FOR M/s. '+business,
  'FOR '+business+' PROPRIETOR','FOR '+business+' AUTHORIZED SIGNATORY',
  person,'Mr. '+person,'Owner Test',
  business+' SOL PROP '+person,business+' PROPRIETOR Mr. '+person,
  person+' PROP '+business,'FOR '+business+' PROP '+person,
  business+' '+person,person+' '+business,
]){
  test('accept known bank identities with formatting '+title,async()=>{
    const result=await verify(title);
    assert.equal(result.decision,'approve',JSON.stringify(result));
    assert.equal(result.reasons,undefined);
  });
}
for(const title of [
  'FOR Other Industries','FOR Example Industries Trading',business+' LLP',
  business+' And Other Business',business+' PROP Different Owner',
  business+' PROP Test Owner And Joint Holder',business+' Test Owner Other Person',
  'FOR Example Industry','T Owner',business+' PROP T Owner',
]){
  test('reject changed bank identity '+title,async()=>{
    const result=await verify(title);
    assert.equal(result.decision,'reject');
    assert.ok(result.reasons.length);
  });
}
test('wrong PAN document is independent of a valid FOR business title',async()=>{
  const result=await verify('FOR '+business,'msme');
  assert.equal(result.decision,'reject');
  assert.equal(result.reasons.length,1);
  assert.match(result.reasons[0],/PAN card upload looks like an MSME certificate/);
  assert.ok(!result.reasons.some(r=>/bank account holder/.test(r)));
});
