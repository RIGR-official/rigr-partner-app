import {documentVerificationForProfile,mockProvenance} from './_documentVerificationConfig.js';
import {mockDocumentProvider} from './_documentVerificationMock.js';
// Both providers implement execute(operation, realImplementation, args, configuration).
// Operation contracts remain extract(bytes,kind), gst(profile,options), readPan(bytes).
export const realVerificationProvider={
 name:'real',
 execute(_operation,real,args){return real(...args);}
};
export const mockVerificationProvider={
 name:'mock',
 async execute(operation,_real,args,c){
  console.info('document_verification_simulated',{operation,...mockProvenance(c)});
  if(c.delayMs)await new Promise(resolve=>setTimeout(resolve,c.delayMs));
  const affected=operation==='gst'?c.documentKind==='gst'&&c.failureStage==='registry':operation==='extract'?args[1]===c.documentKind&&c.failureStage==='extraction':c.failureStage==='extraction';
  if(affected&&['api_timeout','extraction_failure'].includes(c.scenario))throw Object.assign(Error(c.scenario==='api_timeout'?'Simulated document service timed out. Please retry.':'Simulated document extraction failed. Please retry.'),{status:503,code:c.scenario==='api_timeout'?'EXTRACTION_TIMEOUT':'EXTRACTION_FAILED',simulated:true});
  return mockDocumentProvider[operation](c,...args);
 }
};
export async function runDocumentProvider(operation,real,args,profile){
 const c=documentVerificationForProfile(profile);
 return (c.enabled?mockVerificationProvider:realVerificationProvider).execute(operation,real,args,c);
}
