import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistrationDocumentUpload } from '../shared/registrationDocuments.js';
import { isSafeStoragePath } from '../shared/storagePaths.js';

const owner='10000000-0000-0000-0000-000000000001';
test('registration storage keys ignore arbitrary original names and fit the preview limit',async()=>{
  const seen=new Set();
  for(const name of ['normal.pdf','Cheque ... @ # % ?.pdf','खाता प्रमाण ✅.pdf','a'.repeat(2000)+'.pdf','no extension','wrong.exe','../../other.pdf']){
    for(const kind of ['pan','gst','cheque','address','authority']){
      const file=new File(['%PDF-1.7 fixture'],name,{type:'application/octet-stream'});
      const upload=await createRegistrationDocumentUpload(owner,kind,file);
      assert.ok(upload.path.startsWith(owner+'/'+kind+'-'));
      assert.match(upload.path.slice((owner+'/'+kind+'-').length),/^[0-9a-f-]{36}[.]pdf$/);
      assert.ok(upload.path.length<300);
      assert.equal(isSafeStoragePath(upload.path,owner),true);
      assert.equal(upload.contentType,'application/pdf');
      assert.equal(file.name,name);
      assert.equal(seen.has(upload.path),false);
      seen.add(upload.path);
    }
  }
});
test('generated extension and MIME follow bytes instead of the original extension',async()=>{
  for(const [bytes,extension,contentType] of [
    [[255,216,255,1],'jpg','image/jpeg'],
    [[137,80,78,71,13,10,26,10],'png','image/png'],
    [[82,73,70,70,0,0,0,0,87,69,66,80],'webp','image/webp'],
  ]){
    const result=await createRegistrationDocumentUpload(owner,'cheque',new File([new Uint8Array(bytes)],'misleading.pdf'));
    assert.ok(result.path.endsWith('.'+extension));
    assert.equal(result.contentType,contentType);
  }
  await assert.rejects(createRegistrationDocumentUpload(owner,'pan',new File(['unsupported'],'valid.pdf')),/Upload a PDF/);
  await assert.rejects(createRegistrationDocumentUpload('../other','pan',new File(['%PDF-'],'name.pdf')),/owner or type/);
});
