import { env, fail, hmac, ipOf, json, readJson, sbAdmin, throttle, whatsappTemplate } from '../_lib.js';
import { authRateLimited, reserveAuthAttempt } from '../_authAttempts.js';
import { normMobile } from '../../src/lib/validate.js';
import { OTP_RESEND_SECONDS } from '../../shared/otpPolicy.js';
import crypto from 'node:crypto';

export async function POST(req) {
  const requestedAt = Date.now();
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const { mobile: raw } = await readJson(req, 500);
    const mobile = normMobile(raw);
    if (!mobile) return fail(400, 'Enter a 10-digit Indian mobile number.');
    const missing = ['OTP_PEPPER', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_OTP_TEMPLATE']
      .filter((name) => !env(name).trim());
    if (missing.length) return fail(500, `Server misconfiguration: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} required.`);
    // Allow shared office IPs. The database enforces the tighter per-number limit.
    if (!throttle(`otp-ip:${ipOf(req)}`, 250, 3600e3)) return fail(429, 'Too many tries. Please wait a while.');
    const wait = await reserveAuthAttempt('whatsapp_otp', [mobile], { limit: null, cooldown: OTP_RESEND_SECONDS });
    if (wait > 0) return authRateLimited(wait, 'Please wait 30 seconds before asking again.');
    const sb = sbAdmin();
    const now = Date.now();
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const { error } = await sb.from('otp_codes').upsert({ mobile, code_hash: hmac(`${mobile}:${code}`), expires_at: new Date(now + 10 * 60e3).toISOString(), attempts: 0 });
    if (error) return fail(503, 'Could not prepare a WhatsApp code. Please try again shortly.');
    const dispatchAt = Date.now();
    const hasUrlButton = env('WHATSAPP_OTP_HAS_URL_BUTTON', 'true').toLowerCase() !== 'false';
    try {
      await whatsappTemplate(mobile, env('WHATSAPP_OTP_TEMPLATE'), [code], {
        button: hasUrlButton,
        lang: env('WHATSAPP_OTP_LANGUAGE', 'en_US'),
      });
    } catch (error) {
      if (error.metaCode === 131030) {
        return fail(400, 'This WhatsApp test number can only send codes to allowed test recipients. Add this mobile number in Meta WhatsApp API Setup, or switch to a production phone number.');
      }
      return fail(error.status || 502, error.status === 500
        ? error.message
        : 'WhatsApp rejected the OTP template. Check its exact name, language, approval status, and button configuration.');
    }
    console.info('WhatsApp OTP accepted', { preparationMs: dispatchAt - requestedAt, providerMs: Date.now() - dispatchAt });
    return json({ ok: true }); // same answer whether or not an account exists
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
