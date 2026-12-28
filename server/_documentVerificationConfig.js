// Server-owned switches. Missing configuration never enables simulation.
export const MOCK_SCENARIOS=['success','invalid_document','name_mismatch','missing_fields','api_timeout','extraction_failure','manual_review'];
export function documentVerificationConfig(env=process.env){
 const flag=env.DOCUMENT_VERIFICATION_MOCK_ENABLED;
 if(flag!==undefined&&flag!==''&&!['true','false'].includes(flag))throw Error('DOCUMENT_VERIFICATION_MOCK_ENABLED must be true or false');
 if(flag!=='true')return {enabled:false};
 if(env.NODE_ENV==='production'||env.VERCEL_ENV==='production'||env.APP_ENV==='production')throw Error('Document verification mock mode is forbidden in production');
 if(!['development','test','qa'].includes(env.APP_ENV))throw Error('Mock mode requires explicit APP_ENV development, test or qa');
 const environment=env.DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID;
 if(!/^[a-z0-9][a-z0-9-]{2,63}$/.test(environment||''))throw Error('Mock mode requires a named isolated environment');
 const url=env.SUPABASE_URL;
 if(!url||url!==env.DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL||env.VITE_SUPABASE_URL&&env.VITE_SUPABASE_URL!==url)throw Error('Mock mode requires an exact isolated Supabase URL binding');
 const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password||parsed.search||parsed.hash)throw Error('Invalid isolated Supabase URL');
 const owners=(env.DOCUMENT_VERIFICATION_MOCK_OWNER_IDS||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(!owners.length||owners.some(x=>! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x)))throw Error('Mock mode requires explicit QA account UUIDs');
 const failureStage=env.DOCUMENT_VERIFICATION_MOCK_FAILURE_STAGE||'extraction';
 const scenario=env.DOCUMENT_VERIFICATION_MOCK_SCENARIO||'success',documentKind=env.DOCUMENT_VERIFICATION_MOCK_DOCUMENT_KIND||'cheque',identityType=env.DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE||'pan',addressType=env.DOCUMENT_VERIFICATION_MOCK_ADDRESS_TYPE||'electricity_bill',delay=env.DOCUMENT_VERIFICATION_MOCK_DELAY_MS||'0';
 if(!['extraction','registry'].includes(failureStage)||(failureStage==='registry'&&(documentKind!=='gst'||scenario==='extraction_failure'))||!MOCK_SCENARIOS.includes(scenario)||!['pan','gst','cheque','address','personal_id','authority','declaration'].includes(documentKind)||!['pan','aadhaar'].includes(identityType)||!['electricity_bill','rent_agreement','msme'].includes(addressType)||!/^\d+$/.test(delay)||Number(delay)>10000)throw Error('Invalid document mock scenario, fixture or delay');
 return {enabled:true,environment,url,owners,scenario,documentKind,identityType,addressType,delayMs:Number(delay),failureStage};
}
// Select independently of the form's name, PAN and GSTIN so mismatches still surface.
export function documentVerificationForProfile(profile, config = documentVerificationConfig()) {
  if (!config.enabled) return config;
  const businessType = profile?.business_type;
  if (!['proprietor', 'partnership', 'llp', 'company'].includes(businessType)) {
    throw Object.assign(new Error('Save a business type before checking your documents.'), {
      status: 400, code: 'MOCK_BUSINESS_TYPE_REQUIRED',
    });
  }
  return { ...config, businessType };
}
export const mockProvenance=c=>({simulated:true,provider:'document-mock-v1',environment:c.environment,scenario:c.scenario,businessType:c.businessType,documentKind:c.documentKind,identityType:c.identityType,addressType:c.addressType,failureStage:c.failureStage});
export function assertMockOwner(c,p){if(c.enabled&&!c.owners.includes(p?.id))throw Object.assign(Error('Document simulation is restricted to configured QA accounts.'),{status:403,code:'MOCK_ACCOUNT_FORBIDDEN'});}
export async function authorizeDocumentEnvironment(sb,p){const c=documentVerificationConfig();if(!c.enabled)return c;assertMockOwner(c,p);const {data,error}=await sb.from('document_verification_environment').select('environment_id,supabase_url').eq('singleton',true).maybeSingle();if(error||data?.environment_id!==c.environment||data?.supabase_url!==c.url)throw Object.assign(Error('Isolated document testing database is not provisioned.'),{status:503,code:'MOCK_DATABASE_FORBIDDEN'});const authorized=await sb.rpc('authorize_document_simulation',{p_owner:p.id,p_environment:c.environment,p_url:c.url});if(authorized.error||authorized.data!==true)throw Object.assign(Error('Could not quarantine document simulation account.'),{status:503,code:'MOCK_DATABASE_FORBIDDEN'});return c;}
export async function assertProductionDocumentAccount(sb,profile,env=process.env){
 if(![env.NODE_ENV,env.VERCEL_ENV,env.APP_ENV].includes('production'))return;
 if(!profile?.id)throw Object.assign(Error('Could not establish account safety for production sign-in.'),{status:503,code:'DOCUMENT_SAFETY_STORAGE'});
 const {data,error}=await sb.from('document_simulation_accounts').select('owner_id').eq('owner_id',profile.id).maybeSingle();
 if(error)throw Object.assign(Error('Document simulation safety storage is unavailable. Apply the document mock safety migration.'),{status:503,code:'DOCUMENT_SAFETY_STORAGE'});
 if(data)throw Object.assign(Error('Simulated QA accounts cannot be used in production. Use a separate real account.'),{status:403,code:'SIMULATED_ACCOUNT'});
}
// Serverless cold start and each operation both validate configuration.
documentVerificationConfig();
