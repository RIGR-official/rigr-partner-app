import { authorizeDocumentEnvironment, documentVerificationConfig } from './_documentVerificationConfig.js';
import { sbAdmin } from './_lib.js';
import { runDocumentProvider } from './_documentVerificationProvider.js';
import { env } from './_lib.js';
import { validGstin, validPan } from '../src/lib/validate.js';

const reject = (status, message) => Object.assign(new Error(message), { status });

function registrationGstInput(profile){
  const gstin = String(profile.gstin || '').replace(/\s/g, '').toUpperCase();
  if (!gstin) return {gstin,pan:''};
  const pan = String(profile.pan || '').replace(/\s/g, '').toUpperCase();
  if (pan && !validPan(pan)) throw reject(400, 'Check your PAN before submitting.');
  const invalid = validGstin(gstin, pan);
  if (invalid || gstin.startsWith('00')) throw reject(400, invalid || 'Enter a real registered GSTIN.');
  return {gstin,pan};
}
export async function verifyRegistrationGst(profile, options) {
 const input=registrationGstInput(profile);
 if(!input.gstin)return {status:'not_provided',panMatched:false};
 if(documentVerificationConfig().enabled) await authorizeDocumentEnvironment(sbAdmin(),profile);
 return runDocumentProvider('gst', realVerifyRegistrationGst, [{...profile,...input}, options], profile);
}
async function realVerifyRegistrationGst(profile, { includeBusiness = false } = {}) {
  const {gstin,pan}=profile;
  const key = env('GSTINAPI_KEY').trim() || env('GST_API_KEY').trim();
  if (!key) throw reject(503, 'GST verification is not configured yet. Please contact RIGR support.');
  let response;
  try {
    response = await fetch(`https://www.gstinapi.in/v1/gstin/${encodeURIComponent(gstin)}`, {
      headers: { 'x-api-key': key, accept: 'application/json' },
      signal: AbortSignal.timeout(8000), redirect: 'error',
    });
  } catch {
    throw reject(503, 'GST verification is temporarily unavailable. Please try again shortly.');
  }
  if (!response.ok) {
    // Never forward provider error bodies: they may contain account details.
    if (response.status === 404) throw reject(400, 'This GSTIN was not found. Please check the number.');
    if (response.status === 400) throw reject(400, 'The GST provider could not validate this GSTIN. Please check it.');
    throw reject(503, 'GST verification is temporarily unavailable. Please try again shortly.');
  }
  let result;
  try { result = await response.json(); } catch {
    throw reject(503, 'GST verification returned an invalid response. Please try again.');
  }
  const data = result?.data;
  if (result?.success !== true || data?.gstin !== gstin || typeof data?.legal_name !== 'string' || !data.legal_name.trim() || typeof data?.status !== 'string') {
    throw reject(503, 'GST verification could not be confirmed. Please try again.');
  }
  if (data.status.trim().toLowerCase() !== 'active') {
    throw reject(400, 'This GST registration is not active. Please check your GST details before submitting.');
  }
  // A PAN relationship check is not standalone PAN or identity verification.
  return {
    status: 'active', panMatched: !!pan && gstin.slice(2, 12) === pan, checkedAt: new Date().toISOString(),
    ...(includeBusiness ? {
      legalName: data.legal_name, tradeName: data.trade_name, address: data.address,
      registrationDate: /^\d{4}-\d{2}-\d{2}$/.test(data.registration_date) ? data.registration_date : null,
    } : {}),
  };
}
