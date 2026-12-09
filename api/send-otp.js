import { env, fail, hmac, ipOf, json, readJson, sbAdmin, throttle, whatsappTemplate } from '../server/_lib.js';
import { normMobile } from '../src/lib/validate.js';
import crypto from 'node:crypto';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const { mobile: raw } = await readJson(req, 500);
    const mobile = normMobile(raw);
    if (!mobile) return fail(400, 'Enter a 10-digit Indian mobile number.');
    // Allow CGNAT / shared office IPs (250/hr), while keeping per-mobile limits (3/hr, 25s cooldown) strict below
    if (!throttle(`otp-ip:${ipOf(req)}`, 250, 3600e3)) return fail(429, 'Too many tries. Please wait a while.');
    const sb = sbAdmin();
    const { data: row } = await sb.from('otp_codes').select('sent_at').eq('mobile', mobile).maybeSingle();
    const now = Date.now();
    const recent = (row?.sent_at || []).filter((t) => now - new Date(t).getTime() < 3600e3);
    if (recent.length >= 3) return fail(429, 'Too many codes requested. Try again in an hour.');
    if (recent.length && now - new Date(recent[recent.length - 1]).getTime() < 25e3) return fail(429, 'Please wait 30 seconds before asking again.');
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await sb.from('otp_codes').upsert({ mobile, code_hash: hmac(`${mobile}:${code}`), expires_at: new Date(now + 10 * 60e3).toISOString(), attempts: 0, sent_at: [...recent, new Date(now).toISOString()] });
    try { await whatsappTemplate(mobile, env('WHATSAPP_OTP_TEMPLATE', 'rigr_otp'), [code], { button: true }); }
    catch { return fail(502, 'Could not send the code on WhatsApp. Please try again.'); }
    return json({ ok: true }); // same answer whether or not an account exists
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
