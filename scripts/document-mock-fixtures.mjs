// Offline QA files only. No API requests or secrets are used.
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {syntheticDocumentFixture} from '../server/_documentVerificationMock.js';
function pdf(lines){
 const escape=text=>text.replace(/[()\\]/g,'\\$&');
 const stream='BT /F1 12 Tf 40 780 Td '+lines.map((line,i)=>(i?'0 -22 Td ':'')+'('+escape(line)+') Tj').join(' ')+' ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
 let result='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(result));result+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const start=Buffer.byteLength(result);result+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';return result;
}
const root=join(tmpdir(),'rigr-document-mock-fixtures');
for(const type of ['proprietor','partnership','llp','company']){
 const p=syntheticDocumentFixture(type),folder=join(root,type);await mkdir(folder,{recursive:true});await writeFile(join(folder,'registration.json'),JSON.stringify(p,null,2));
 for(const kind of ['pan','gst','cheque','address','personal_id','authority','declaration'])await writeFile(join(folder,kind+'.pdf'),pdf(['SIMULATED QA DOCUMENT - NOT VALID FOR IDENTITY',type+' / '+kind,p.business_name,p.representative_name,'Business PAN: '+p.pan,'GSTIN: '+p.gstin,'Applicant role: '+({company:'Director',partnership:'Partner',llp:'Designated Partner',proprietor:'Proprietor'}[type]),p.address+' '+p.pincode,'Test account: 000099991234 | IFSC: TEST0001234','Mock mode returns configured fixtures; it does not read this file.']));
}
console.log('Generated synthetic registration details and dummy PDFs: '+root);
