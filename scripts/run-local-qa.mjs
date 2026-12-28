// Launch a full local RIGR instance connected to an explicitly provisioned QA project.
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { createServer } from 'vite';
import { normMobile } from '../src/lib/validate.js';

const root = process.cwd();
if ([process.env.NODE_ENV, process.env.VERCEL_ENV, process.env.APP_ENV].includes('production')) {
  throw new Error('The local QA launcher cannot run in production.');
}
const configPath = process.env.RIGR_QA_CONFIG_FILE || join(root, '.env.qa.local');
const settings = parseEnv(await readFile(configPath, 'utf8'));
const qaUrl = settings.DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL;
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(qaUrl || '')) {
  throw new Error('Set DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL to your isolated QA project URL.');
}
const qaEnvironment = settings.DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID;
if (!qaEnvironment) throw new Error('Set the QA isolation marker ID.');
const port = Number(settings.RIGR_QA_PORT || 5179);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local QA port.');
const appUrl = 'http://127.0.0.1:' + port;
const appHost = new URL(appUrl).host;
const flag = settings.DOCUMENT_VERIFICATION_MOCK_ENABLED;
if (!['true','false'].includes(flag)) throw new Error('Set DOCUMENT_VERIFICATION_MOCK_ENABLED to true or false.');
const mock = flag === 'true';
const publicKey = settings.RIGR_QA_SUPABASE_ANON_KEY;
const privateKey = settings.RIGR_QA_SUPABASE_SERVICE_ROLE_KEY;
if (!publicKey || !privateKey || publicKey === privateKey) {
  throw new Error('The QA Supabase publishable and server keys are required.');
}
const openaiKey = settings.RIGR_QA_OPENAI_API_KEY;
const gstKey = settings.RIGR_QA_GSTINAPI_KEY;
if (!mock && (!openaiKey || !gstKey)) throw new Error('Real mode needs explicit QA OpenAI and GSTINAPI keys.');

const phones = (settings.RIGR_QA_OTP_MOBILES || '').split(',').map(value => value.trim()).filter(Boolean);
const qaPhones = new Set(phones.map(normMobile));
if (!qaPhones.size || qaPhones.has(null) || qaPhones.has('') || qaPhones.has(undefined)) {
  throw new Error('Set RIGR_QA_OTP_MOBILES to synthetic QA mobile numbers.');
}
const qaCodes = new Map();
const qaDelivery = {
  endpoint: 'https://graph.facebook.com/v27.0/000000000000000/messages',
  token: randomBytes(24).toString('base64url'),
  template: 'local_qa_registration_code',
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.href === qaDelivery.endpoint && init?.method === 'POST' &&
      new Headers(init.headers).get('authorization') === 'Bearer ' + qaDelivery.token) {
    const message = JSON.parse(init.body);
    const code = message.template?.components?.find(part => part.type === 'body')?.parameters?.[0]?.text;
    if (message.template?.name !== qaDelivery.template || !qaPhones.has(message.to) || !/^\d{6}$/.test(code)) {
      throw new Error('Only local QA OTP delivery is supported.');
    }
    qaCodes.set(message.to, { code, expires: Date.now() + 5 * 60_000 });
    return Promise.resolve(Response.json({ messages:[{ id:'local-qa-otp' }] }));
  }
  const permitted = url.origin === qaUrl ||
    (!mock && ['https://api.openai.com', 'https://www.gstinapi.in'].includes(url.origin));
  if (!permitted) throw new Error('External host blocked on local QA.');
  return nativeFetch(input, { ...init, redirect: 'error' });
};
const client = createClient(qaUrl, privateKey, { auth: { persistSession: false, autoRefreshToken: false } });
const checked = (result, description) => {
  if (result.error) throw new Error(description + ': ' + (result.error.code || result.error.status || 'API error'));
  return result.data;
};
const marker = checked(await client.from('document_verification_environment').select('environment_id,supabase_url').eq('singleton',true).single(),'Validate QA project');
if (marker?.environment_id !== qaEnvironment || marker.supabase_url !== qaUrl) throw new Error('QA isolation marker mismatch.');
const registeredQaPhones = checked(await client.from('profiles').select('id,mobile,role')
  .in('mobile', [...qaPhones]).in('role', ['owner','vendor']), 'Find existing QA registrations');
const allowedOwners = new Set((settings.DOCUMENT_VERIFICATION_MOCK_OWNER_IDS || '').split(',').map(value => value.trim()).filter(Boolean));
// A fresh QA project may have no accounts yet. This random ID cannot authorize an existing user.
if (!allowedOwners.size) allowedOwners.add(randomUUID());
for (const profile of registeredQaPhones) {
  const { user } = checked(await client.auth.admin.getUserById(profile.id), 'Verify existing QA phone registration');
  if (user?.email === profile.mobile + '@phone.rigr.invalid') allowedOwners.add(profile.id);
}

const disabled = 'local-qa-external-disabled';
Object.assign(process.env,{
 NODE_ENV:'development', VERCEL_ENV:'', APP_ENV:'qa',
 SUPABASE_URL:qaUrl, VITE_SUPABASE_URL:qaUrl, SUPABASE_SERVICE_ROLE_KEY:privateKey,
 VITE_SUPABASE_ANON_KEY:publicKey, SUPABASE_AUTH_SECRET_KEY:publicKey,
 DOCUMENT_VERIFICATION_MOCK_ENABLED:flag, DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID:qaEnvironment,
 DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL:qaUrl, DOCUMENT_VERIFICATION_MOCK_OWNER_IDS:[...allowedOwners].join(','),
 DOCUMENT_VERIFICATION_MOCK_SCENARIO:settings.DOCUMENT_VERIFICATION_MOCK_SCENARIO || 'success',
 DOCUMENT_VERIFICATION_MOCK_DOCUMENT_KIND:settings.DOCUMENT_VERIFICATION_MOCK_DOCUMENT_KIND || 'cheque',
 DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE:settings.DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE || 'pan',
 DOCUMENT_VERIFICATION_MOCK_ADDRESS_TYPE:settings.DOCUMENT_VERIFICATION_MOCK_ADDRESS_TYPE || 'electricity_bill',
 DOCUMENT_VERIFICATION_MOCK_DELAY_MS:settings.DOCUMENT_VERIFICATION_MOCK_DELAY_MS || '350',
 DOCUMENT_VERIFICATION_MOCK_FAILURE_STAGE:settings.DOCUMENT_VERIFICATION_MOCK_FAILURE_STAGE || 'extraction',
 KYC_EXTRACTION_ENABLED:'true',
 OPENAI_API_KEY:mock?disabled:openaiKey, GSTINAPI_KEY:mock?disabled:gstKey, GST_API_KEY:mock?disabled:gstKey,
 OTP_PEPPER:randomBytes(32).toString('hex'),
 WHATSAPP_TOKEN:qaDelivery.token, WHATSAPP_PHONE_NUMBER_ID:'000000000000000',
 WHATSAPP_API_VERSION:'v27.0', WHATSAPP_OTP_TEMPLATE:qaDelivery.template,
 WHATSAPP_REGISTRATION_CORRECTION_TEMPLATE:disabled, TWILIO_AUTH_TOKEN:disabled, BREVO_API_KEY:disabled,
});
const envDir = await mkdtemp(join(tmpdir(), 'rigr-qa-vite-'));
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RIGR QA sign-in</title><link rel="stylesheet" href="/src/styles.css"></head><body><main class="wrap"><section class="card stack" style="max-width:32rem;margin:2rem auto;padding:1.5rem"><a href="/">← RIGR home</a><h1>QA vendor sign-in</h1><p>Use the synthetic vendor email and password to test without WhatsApp OTP.</p><form class="stack"><label for="qa-email">Email address</label><input id="qa-email" type="email" autocomplete="username" required><label for="qa-password">Password</label><input id="qa-password" type="password" autocomplete="current-password" required><button class="btn primary block" type="submit">Sign in</button><p role="status" aria-live="polite"></p></form><a href="/login">Regular login</a><a href="/register">Registration</a></section></main><script type="module" src="/__rigr_qa_signin.js"></script></body></html>`;
const js = `import { sb } from '/src/lib/supa.js';
const form=document.querySelector('form'),button=form.querySelector('button'),status=form.querySelector('[role=status]');
form.addEventListener('submit',async event=>{
 event.preventDefault();
 button.disabled=true;
 status.textContent='Signing in…';
 try {
  const email=document.getElementById('qa-email').value.trim(),password=document.getElementById('qa-password').value;
  const {data,error}=await sb.auth.signInWithPassword({email,password});
  if(error||!data.user) throw new Error('Check the QA email and password.');
  const {data:profile,error:profileError}=await sb.from('profiles').select('status').eq('id',data.user.id).single();
  if(profileError||!profile) throw new Error('Could not read the QA profile.');
  window.location.assign(profile.status==='approved'?'/app/equipment':'/register');
 }catch(error){status.textContent=error.message;button.disabled=false;}
});`;

const { POST:sendOtp } = await import('../server/routes/send-otp.js');
const { POST:verifyOtp } = await import('../server/routes/verify-otp.js');

async function dispatchQaOtp(req, res, path) {
  if (req.method !== 'POST') { res.statusCode=405; return res.end(); }
  if (req.headers.origin && req.headers.origin !== appUrl) { res.statusCode=403; return res.end(); }
  const json = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(body));
  };
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 500) return json(413,{error:'Request too large.'});
    chunks.push(chunk);
  }
  let payload;
  try { payload = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { return json(400,{error:'Invalid mobile verification request.'}); }
  const mobile = normMobile(payload?.mobile);
  if (!qaPhones.has(mobile)) {
    return json(400,{error:'Use a synthetic number configured in RIGR_QA_OTP_MOBILES.'});
  }
  const existing = checked(await client.from('profiles').select('id,role').eq('mobile',mobile).maybeSingle(),'Check existing QA account');
  if (existing) {
    const {user} = checked(await client.auth.admin.getUserById(existing.id),'Check existing QA account identity');
    if (!['owner','vendor'].includes(existing.role) || user?.email !== mobile+'@phone.rigr.invalid') {
      return json(403,{error:'That number belongs to a different QA account.'});
    }
  }
  const verifying = path === '/api/verify-otp';
  const request = new Request(appUrl+path, {
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({...payload,mobile}),
  });
  const result = await (verifying ? verifyOtp : sendOtp)(request);
  if (verifying && result.ok) {
    qaCodes.delete(mobile);
    const profile = checked(await client.from('profiles').select('id,role').eq('mobile',mobile).single(),'Check synthetic QA profile');
    if (!['owner','vendor'].includes(profile.role)) throw new Error('QA phone is not assigned to a vendor.');
    const {user} = checked(await client.auth.admin.getUserById(profile.id),'Check synthetic QA identity');
    if (user?.email !== mobile+'@phone.rigr.invalid') throw new Error('QA phone is linked to an unexpected account.');
    const permittedIds = new Set(process.env.DOCUMENT_VERIFICATION_MOCK_OWNER_IDS.split(','));
    permittedIds.add(profile.id);
    process.env.DOCUMENT_VERIFICATION_MOCK_OWNER_IDS = [...permittedIds].join(',');
  }
  res.statusCode = result.status;
  result.headers.forEach((value,key)=>res.setHeader(key,value));
  res.end(await result.text());
}

function renderInbox() {
  const entries = [...qaCodes].filter(([,entry])=>entry.expires > Date.now());
  const list = entries.map(([mobile,entry])=>'<li>+'+mobile+' <strong>'+entry.code+'</strong></li>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA verification codes</title></head><body><main><h1>QA verification codes</h1><p>Refresh this page after selecting Send OTP on Register. Codes expire after five minutes.</p>'+(list?'<ul>'+list+'</ul>':'<p>No active codes.</p>')+'<a href="/register">Open registration</a></main></body></html>';
}

const helper={
 name:'rigr-local-qa-entry',
 enforce:'pre',
 configureServer(server){
  server.middlewares.use((req,res,next)=>{
   const path=new URL(req.url,appUrl).pathname;

   const otpApi = path === '/api/send-otp' || path === '/api/verify-otp';
   if(!otpApi&&!['/qa-sign-in','/__rigr_qa_signin.js','/qa-otp-inbox'].includes(path)) return next();
   if(req.headers.host!==appHost||!['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
     (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']))){

    res.statusCode=403;return res.end('Local QA only');
   }
   res.setHeader('Cache-Control','no-store');
   res.setHeader('X-Frame-Options','DENY');
   if(otpApi) return void dispatchQaOtp(req,res,path).catch(()=>{
     res.statusCode=503;
     res.setHeader('Content-Type','application/json');
     res.end(JSON.stringify({error:'Local QA verification could not complete.'}));
   });
   if(req.method!=='GET'){res.statusCode=405;return res.end();}
   res.setHeader('Content-Type',path==='/__rigr_qa_signin.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
   return res.end(path==='/qa-otp-inbox'?renderInbox():path==='/qa-sign-in'?html:js);
  });
 },
};
const server=await createServer({root,envDir,mode:'qa',plugins:[helper],server:{host:'127.0.0.1',port,strictPort:true}});
await server.listen();
console.log(JSON.stringify({appUrl,qaUrl,mock,otpInbox:appUrl+'/qa-otp-inbox'}));
