import { applicantFixture, gstPeopleFixture } from './fixtures/applicantDocuments.js';
// Policy tests use placeholder bytes; real rendering is covered in kyc-preprocessing.test.js.
process.env.KYC_PREPROCESSING_ENABLED = 'false';
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractKycDocument } from '../server/_kycExtraction.js';
import { checkVendorRegistration } from '../server/_vendorVerification.js';
import { gstChecksum } from '../src/lib/validate.js';

for(const mode of ['printed','payee','unknown','ambiguous','different_business','timeout']){
  test('bank holder focused reading '+mode,async t=>{
    process.env.OPENAI_API_KEY='fixture';
    let focused=0;
    t.mock.method(globalThis,'fetch',async(_,options)=>{
      const body=JSON.parse(options.body);
      const output=value=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(value)}]}]});
      if(body.text.format.name==='kyc_bank_holder'){
        focused++;
        assert.match(body.instructions,/lower-right corner/);
        assert.match(body.instructions,/Pay\/Payee\/To recipient completely/);
        assert.doesNotMatch(body.instructions,/Example Forgings|Different Payee/);
        if(mode==='timeout')throw new DOMException('Timeout','TimeoutError');
        return output({holder_name:mode==='payee'?'Different Payee':mode==='different_business'?'For Another Business':'For Example Forgings',
          source:mode==='payee'?'payee':mode==='unknown'?'unknown':'printed_account_title',uncertain:mode==='ambiguous'});
      }
      assert.match(body.instructions,/printed business name IS account-holder evidence/);
      return output({document_type:'bank',readable:true,pan:null,gstin:null,business_name:null,
        holder_name:'Example Forgings',account_number:'000012345678',ifsc:'TEST0001234',
        address:null,pincode:null,date_of_birth:null,uncertain_fields:['holder_name'],visual_issues:[],bank_marking:'none'});
    });
    const bank=await extractKycDocument(Buffer.from('%PDF-1.7 fixture'),'cheque');
    assert.equal(focused,1);
    assert.equal(bank.uncertain_fields.includes('holder_name'),!['printed','different_business'].includes(mode));
    const pan='AAAFR5055K',base='07'+pan+'1Z',gstin=base+gstChecksum(base);
    const docs=['pan','gst','cheque'].map(kind=>({id:kind,kind,path:'fixture/'+kind}));
    const fields={
      pan:{document_type:'pan',holder_name:'Example Forgings',pan},
      gst:{document_type:'gst',gstin,holder_name:'Example Forgings'},
      cheque:bank,
    };
    const rows=docs.map(d=>({document_id:d.id,source_path:d.path,extracted:{readable:true,uncertain_fields:[],visual_issues:[],...fields[d.kind]}}));
    const profile={status:'draft',business_type:'partnership',representative_role:'principal',representative_name:'Test Applicant',business_name:'Example Forgings',pan,gstin};
    const evidence=applicantFixture(profile);Object.assign(rows.find(row=>row.document_id==='gst').extracted,gstPeopleFixture(profile,gstin));
    const result=await checkVendorRegistration(profile,[...docs,...evidence.docs],[...rows,...evidence.rows],{identityDeclaration:true,gstLookup:async()=>({status:'active',legalName:'Example Forgings',tradeName:'Example Forgings'})});
    assert.equal(result.decision,mode==='printed'?'approve':'reject',JSON.stringify(result));
  });
}
