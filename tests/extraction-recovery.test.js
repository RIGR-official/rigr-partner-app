// Policy tests use placeholder bytes; real rendering is covered in kyc-preprocessing.test.js.
process.env.KYC_PREPROCESSING_ENABLED = 'false';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { POST as submit } from '../server/routes/verify-kyc.js';
import { POST as extract } from '../server/routes/extract-kyc.js';
import { kycExtractionVersion } from '../server/_kycExtraction.js';

for (const mode of ['success','provider_limit','provider_auth','provider_outage','timeout','invalid_response','quota']) {
  test('missing bank extraction recovery '+mode, async t => {
    Object.assign(process.env,{SUPABASE_URL:'https://recovery.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake',
      KYC_EXTRACTION_ENABLED:'true',OPENAI_API_KEY:'fake'});
    const id=randomUUID();
    const pan='ABCPE1234F';
    const profile={id,role:'owner',status:'draft',business_type:'proprietor',representative_role:'principal',
      representative_name:'Individual Holder',business_name:'Individual Holder',pan,gstin:''};
    const docs=['pan','cheque','address'].map(kind=>({id:randomUUID(),owner_id:id,kind,path:id+'/'+kind+(kind==='cheque'?'...':'')+'.pdf'}));
    const values={pan:{document_type:'pan',pan,holder_name:'Individual Holder'},
      address:{document_type:'electricity_bill',address:'12 Example Road',holder_name:'Individual Holder'}};
    let saved,providerCalls=0,reservations=0,decisions=0;
    const entries=()=>[...docs.filter(d=>d.kind!=='cheque').map(d=>({document_id:d.id,source_path:d.path,
      model:kycExtractionVersion(d.kind),extracted:{readable:true,visual_issues:[],uncertain_fields:[],...values[d.kind]}})),...(saved?[saved]:[])];
    t.mock.method(globalThis,'fetch',async(url,options)=>{
      const {pathname,hostname,searchParams}=new URL(url);
      if(pathname==='/auth/v1/user')return Response.json({id});
      if(pathname.endsWith('/profiles'))return Response.json([profile]);
      if(pathname.endsWith('/rigr_session_deadline'))return Response.json('2099-01-01T00:00:00Z');
      if(pathname.endsWith('/kyc_documents')){
        const wanted=searchParams.get('id');
        return Response.json(wanted?docs.filter(d=>wanted==='eq.'+d.id):docs);
      }
      if(pathname.includes('/storage/v1/object/'))return new Response('%PDF-1.7 fixture');
      if(pathname.endsWith('/kyc_document_extractions')){
        if(options.method==='POST'){saved=JSON.parse(options.body);return new Response(null,{status:201})}
        return Response.json(searchParams.has('document_id')?(saved?[saved]:[]):entries());
      }
      if(pathname.endsWith('/reserve_kyc_extraction')){reservations++;return Response.json(mode!=='quota')}
      if(hostname==='api.openai.com'){
        providerCalls++;
        if(mode==='provider_limit')return new Response('private provider payload',{status:429,headers:{'retry-after':'120'}});
        if(mode==='provider_auth')return new Response('private provider payload',{status:401});
        if(mode==='provider_outage')return new Response('private provider payload',{status:503});
        if(mode==='timeout')throw new DOMException('private timeout','TimeoutError');
        if(mode==='invalid_response')return new Response('private invalid response');
        return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({
          document_type:'bank',readable:true,pan:null,gstin:null,holder_name:'Individual Holder',business_name:null,
          account_number:'000012345678',ifsc:'TEST0001234',address:null,pincode:null,date_of_birth:null,
          uncertain_fields:[],visual_issues:[],bank_marking:'cancellation_only',
        })}]}]});
      }
      if(pathname.endsWith('/decide_vendor_registration')){
        decisions++;
        assert.equal(JSON.parse(options.body).p_decision,'approve');
        return Response.json({mode:'approved'});
      }
      throw Error('Unexpected request '+pathname);
    });
    const claims=Buffer.from(JSON.stringify({sub:id,session_id:randomUUID()})).toString('base64url');
    const request=body=>new Request('https://recovery.invalid/api/verify-kyc',{method:'POST',
      headers:{authorization:'Bearer e30.'+claims+'.signature'},body:JSON.stringify(body)});
    const response=mode==='success'?(await Promise.all([
      submit(request({})),extract(request({documentId:docs.find(d=>d.kind==='cheque').id})),
    ]))[0]:await submit(request({}));
    const result=await response.json();
    assert.ok(!JSON.stringify(result).includes('private'));
    assert.equal(reservations,1,'one extraction reservation per submission, shared with concurrent upload check');
    assert.equal(providerCalls,mode==='quota'?0:1);
    assert.equal(decisions,mode==='success'?1:0);
    if(mode==='success'){
      assert.equal(response.status,200);
      assert.equal(result.approved,true);
      await submit(request({}));
      assert.equal(providerCalls,1,'saved recovery is cached');
    }else{
      assert.equal(response.status,['provider_limit','quota'].includes(mode)?429:503);
      assert.match(result.error,/Bank proof:/);
      const expected={provider_limit:'request limit',provider_auth:'authenticate',provider_outage:'unavailable',
        timeout:'timed out',invalid_response:'invalid response',quota:'Too many document checks'};
      assert.ok(result.error.includes(expected[mode]));
      assert.equal(result.document_kind,'cheque');
      if(mode==='provider_limit')assert.equal(response.headers.get('retry-after'),'120');
    }
  });
}
