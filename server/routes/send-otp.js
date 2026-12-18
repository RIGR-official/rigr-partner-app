import { env, fail, hmac, ipOf, json, readJson, sbAdmin, throttle, whatsappTemplate } from '../_lib.js';
import { authRateLimited, reserveAuthAttempt } from '../_authAttempts.js';
import { normMobile } from '../../src/lib/validate.js';
import { OTP_RESEND_SECONDS } from '../../shared/otpPolicy.js';
import crypto from 'node:crypto';
import { whatsappDiagnostic } from '../_whatsappDiagnostics.js';

const generateOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

function deliveryFailure(error) {
  const diagnostic = error.status === 502
    ? whatsappDiagnostic(error.metaCode, error.metaSubcode)
    : { section: error.name === 'TimeoutError' ? 'timeout' : 'dispatch_error', check: 'Check backend connectivity and request configuration.' };
  console.error('WhatsApp OTP diagnostic', { stage: 'send', ...diagnostic, metaCode: error.metaCode, metaSubcode: error.metaSubcode });
  if (error.status === 500) return fail(500, error.message);
  return fail(502, 'Could not send the WhatsApp code. Please try again shortly.');
}

export async function POST(req) {
  const requestedAt = Date.now();
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  let stage = 'validation';
  try {
    const { mobile: raw } = await readJson(req, 500);
    const mobile = normMobile(raw);
    if (!mobile) return fail(400, 'Enter a 10-digit Indian mobile number.');
    stage = 'configuration';
    const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'OTP_PEPPER', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_OTP_TEMPLATE']
      .filter((name) => !env(name).trim());
    if (missing.length) {
      console.error('WhatsApp OTP diagnostic', { stage, missing });
      return fail(500, 'WhatsApp login is temporarily unavailable.');
    }
    // Allow shared office IPs. The database enforces the tighter per-number limit.
    stage = 'rate_limit';
    if (!throttle(`otp-ip:${ipOf(req)}`, 250, 3600e3)) {
      console.warn('WhatsApp OTP diagnostic', { stage, section: 'ip_limit' });
      return fail(429, 'Too many tries. Please wait a while.');
    }
    const wait = await reserveAuthAttempt('whatsapp_otp', [mobile], { limit: 10, cooldown: OTP_RESEND_SECONDS });
    if (wait > 0) {
      console.warn('WhatsApp OTP diagnostic', { stage, section: 'cooldown', retryAfterSeconds: wait });
      return authRateLimited(wait, 'Please wait before requesting another WhatsApp code.');
    }
    stage = 'otp_generation';
    const sb = sbAdmin();
    const now = Date.now();
    const code = generateOtp();
    stage = 'otp_storage';
    const codeHash = hmac(`${mobile}:${code}`);
    const { error } = await sb.from('otp_codes').upsert({ mobile, code_hash: codeHash, expires_at: new Date(now + 5 * 60e3).toISOString(), attempts: 0 });
    if (error) {
      console.error('WhatsApp OTP diagnostic', { stage, table: 'otp_codes' });
      return fail(503, 'Could not prepare a WhatsApp code. Please try again shortly.');
    }
    const dispatchAt = Date.now();
    try {
      await whatsappTemplate(mobile, env('WHATSAPP_OTP_TEMPLATE'), [code], {
        lang: env('WHATSAPP_OTP_LANGUAGE').trim() || 'en',
        button: env('WHATSAPP_OTP_HAS_URL_BUTTON', 'true').trim().toLowerCase() !== 'false',
      });
    } catch (error) {
      // Remove only this challenge; a delayed provider failure must not remove
      // a newer code requested concurrently.
      await sb.from('otp_codes').delete().eq('mobile', mobile).eq('code_hash', codeHash);
      return deliveryFailure(error);
    }
    console.info('WhatsApp OTP accepted', { preparationMs: dispatchAt - requestedAt, providerMs: Date.now() - dispatchAt });
    return json({ ok: true }); // same answer whether or not an account exists
  } catch (e) {
    console.error('WhatsApp OTP diagnostic', { stage, status: e.status || 500 });
    return fail(e.status || 500, e.status ? e.message : 'Something went wrong.');
  }
}
