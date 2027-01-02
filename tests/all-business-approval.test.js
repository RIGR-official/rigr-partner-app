import { applicantFixture, gstPeopleFixture } from './fixtures/applicantDocuments.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVendorRegistration } from '../server/_vendorVerification.js';
import { gstChecksum } from '../src/lib/validate.js';

for (const type of ['proprietor','company','llp','partnership']) {
  for (const gst of [true,false]) {
    test(type+' '+(gst?'GST':'non-GST')+' automatically approves complete first submissions', async () => {
      const pan=type==='proprietor'?'AAAPR5055K':type==='company'?'AAACR5055K':'AAAFR5055K';
      const base='07'+pan+'1Z';
      const gstin=base+gstChecksum(base);
      const profile={status:'draft',pan,gstin:gst?gstin:'',business_name:'Example Services',
        business_type:type,representative_role:'principal',representative_name:'Test Applicant'};
      const holder=type==='proprietor'?'Test Applicant':'Example Services';
      const fields={
        pan:{document_type:'pan',pan,holder_name:holder},
        gst:{document_type:'gst',gstin,...gstPeopleFixture(profile,gstin)},
        cheque:{document_type:'bank',holder_name:type==='proprietor'?holder:'FOR '+holder,account_number:'000012345678',ifsc:'TEST0001234'},
        address:{document_type:'electricity_bill',holder_name:holder,address:'12 Example Road'},
        authority:{document_type:'authorization',business_name:'Example Services',authority_granted:true,
          authority_basis:'authorization_letter',authorized_representatives:['Test Applicant'],valid_until:null},
      };
      const kinds=['pan','cheque',gst?'gst':'address',...(type==='proprietor'?[]:['authority'])];
      const applicant=applicantFixture(profile);
      const docs=kinds.map(kind=>({id:kind,path:'fixture/'+kind,kind})).concat(applicant.docs);
      const rows=docs.filter(doc=>!['personal_id','declaration'].includes(doc.kind)).map(doc=>({document_id:doc.id,source_path:doc.path,
        extracted:{readable:true,visual_issues:[],uncertain_fields:[],...fields[doc.kind]}})).concat(applicant.rows);
      const lookup={identityDeclaration:true,gstLookup:async()=>({status:'active',legalName:holder,tradeName:'Example Services'})};
      const result=await checkVendorRegistration(profile,docs,rows,lookup);
      assert.equal(result.decision,'approve',JSON.stringify(result.reasons));
      assert.equal(result.report.automaticDecision,true);
      assert.equal((await checkVendorRegistration({...profile,status:'rejected'},docs,rows,lookup)).decision,'manual');
      if(type!=='proprietor'){
        for(const invalid of [
          {authority_granted:false},
          {authorized_representatives:['Another Applicant']},
          {business_name:'Another Entity'},
          {valid_until:'2000-01-01'},
          {valid_until:'2099-02-31'},
          {authority_basis:'other'},
          {readable:false,visual_issues:['file_too_large']},
        ]){
          const altered=rows.map(row=>row.document_id==='authority'?{...row,extracted:{...row.extracted,...invalid}}:row);
          const denied=await checkVendorRegistration(profile,docs,altered,lookup);
          assert.equal(denied.decision,'approve',JSON.stringify(invalid));
          assert.equal(denied.reasons,undefined);
        }
        const missing=await checkVendorRegistration(profile,docs.filter(d=>d.kind!=='authority'),rows,lookup);
        assert.equal(missing.decision,'approve');
        assert.equal((await checkVendorRegistration(profile,docs,rows.filter(row=>row.document_id!=='authority'),lookup)).decision,'approve');
      }
    });
  }
}
