import { env, fail, hmac, ipOf, json, readJson, sbAdmin, throttle, whatsappTemplate } from '../_lib.js';
import { authRateLimited, reserveAuthAttempt } from '../_authAttempts.js';
import { normMobile } from '../../src/lib/validate.js';
import { OTP_RESEND_SECONDS } from '../../shared/otpPolicy.js';
import crypto from 'node:crypto';

function deliveryFailure(error) {
  const code = error.metaCode;
  if (code === 131030) {
    return fail(400, 'This WhatsApp test number can only send codes to allowed test recipients.');
  }
  if ([3, 10, 131005].includes(code) || (code >= 200 && code <= 299)) {
    return fail(502, 'WhatsApp has not authorized RIGR to send codes from this number. Please contact RIGR support.');
  }
  if (code === 190 || code === 0) {
    return fail(502, 'RIGR could not authenticate with WhatsApp. Please contact RIGR support.');
  }
  if ([132000, 132001, 132005, 132007, 132012, 132015, 132016].includes(code)) {
    return fail(502, 'WhatsApp could not use the login code template. Please contact RIGR support.');
  }
  return fail(502, 'Could not send the WhatsApp code. Please try again shortly.');
}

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
    // Meta returns a URL component for the authentication template's Copy code button.
    const hasUrlButton = env('WHATSAPP_OTP_HAS_URL_BUTTON', 'true').trim().toLowerCase() !== 'false';
    try {
      await whatsappTemplate(mobile, env('WHATSAPP_OTP_TEMPLATE'), [code], {
        button: hasUrlButton,
        lang: env('WHATSAPP_OTP_LANGUAGE', 'en'),
      });
    } catch (error) {
      return deliveryFailure(error);
    }
    console.info('WhatsApp OTP accepted', { preparationMs: dispatchAt - requestedAt, providerMs: Date.now() - dispatchAt });
    return json({ ok: true }); // same answer whether or not an account exists
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
