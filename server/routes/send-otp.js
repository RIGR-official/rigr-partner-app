import { env, fail, hmac, ipOf, json, readJson, sbAdmin, throttle, whatsappTemplate } from '../_lib.js';
import { authRateLimited, reserveAuthAttempt } from '../_authAttempts.js';
import { normMobile } from '../../src/lib/validate.js';
import { OTP_RESEND_SECONDS } from '../../shared/otpPolicy.js';
import crypto from 'node:crypto';

const OTP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generateOtp = () => Array.from({ length: 6 }, () => OTP_ALPHABET[crypto.randomInt(0, OTP_ALPHABET.length)]).join('');

function deliveryFailure(error) {
  if (error.status === 500) return fail(500, error.message);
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
    const wait = await reserveAuthAttempt('sms_otp', [mobile], { limit: null, cooldown: OTP_RESEND_SECONDS });
    if (wait > 0) return authRateLimited(wait, 'Please wait 30 seconds before asking again.');
    const sb = sbAdmin();
    const now = Date.now();
    const code = generateOtp();
    const { error } = await sb.from('otp_codes').upsert({ mobile, code_hash: hmac(`${mobile}:${code}`), expires_at: new Date(now + 10 * 60e3).toISOString(), attempts: 0 });
    if (error) return fail(503, 'Could not prepare a WhatsApp code. Please try again shortly.');
    const dispatchAt = Date.now();
    try {
      await whatsappTemplate(mobile, env('WHATSAPP_OTP_TEMPLATE'), [code], {
        lang: env('WHATSAPP_OTP_LANGUAGE').trim() || 'en',
        button: env('WHATSAPP_OTP_HAS_URL_BUTTON', 'true').trim().toLowerCase() !== 'false',
      });
    } catch (error) {
      return deliveryFailure(error);
    }
    console.info('WhatsApp OTP accepted', { preparationMs: dispatchAt - requestedAt, providerMs: Date.now() - dispatchAt });
    return json({ ok: true }); // same answer whether or not an account exists
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
