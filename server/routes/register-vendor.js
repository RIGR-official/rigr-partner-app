import { fail, ipOf, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { normMobile } from '../../src/lib/validate.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  let stage = 'read request';
  try {
    if (!throttle(`register-vendor:${ipOf(req)}`, 8, 3600e3)) return fail(429, 'Too many registration attempts. Please try again later.');
    const body = await readJson(req, 5000);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const registration = body.registration || {};
    const businessName = String(registration.business_name || '').trim();
    const pan = String(registration.pan || '').trim().toUpperCase();
    const gstin = String(registration.gstin || '').replace(/\s/g, '').toUpperCase();
    const contactMobile = normMobile(registration.contact_mobile || registration.mobile);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address.');
    if (password.length < 8) return fail(400, 'Use at least 8 characters for your password.');
    if (!businessName || businessName.length > 160) return fail(400, 'Enter a valid business name.');
    if (pan.length > 10 || gstin.length > 15) return fail(400, 'Check the PAN and GSTIN fields.');
    if (!contactMobile) return fail(400, 'Enter a valid 10-digit Indian mobile number.');
    if (registration.consent !== true) return fail(400, 'Agree to the privacy policy and usage terms before submitting.');

    const sb = sbAdmin();
    stage = 'create Supabase Auth user';
    const { data: created, error: authError } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        rigr_vendor_email_login: true,
        rigr_registration: { business_name: businessName, pan, gstin, mobile: contactMobile },
      },
    });
    if (authError || !created?.user) {
      const code = String(authError?.code || '').toLowerCase();
      const message = String(authError?.message || '').toLowerCase();
      console.error('Vendor Auth creation failed', { name: authError?.name, status: authError?.status, code: authError?.code, cause: authError?.originalError?.cause?.code });
      if (['email_exists', 'user_already_exists'].includes(code) || /already (registered|exists|been registered)/.test(message)) {
        return fail(409, 'An account already uses this email. Try logging in or use Forgot password.');
      }
      if (code === 'weak_password' || /password.{0,30}(weak|compromised|least)/.test(message)) {
        return fail(400, 'Supabase rejected this password. Choose a different password with at least 8 characters.');
      }
      if (['invalid_email', 'email_address_invalid'].includes(code) || /invalid email/.test(message)) {
        return fail(400, 'Supabase rejected this email address. Check that it is valid and try again.');
      }
      if (authError?.status === 401 || authError?.status === 403) {
        return fail(503, 'Supabase Auth refused the server credentials. Check the Supabase URL and service role key in Vercel.');
      }
      if (!authError?.status && !authError?.code) {
        return fail(503, 'The server could not connect to Supabase Auth. Please try again shortly.');
      }
      const safeCode = code ? ` (code: ${code})` : '';
      return fail(authError?.status === 400 || authError?.status === 422 ? 400 : 503,
        `Supabase account creation failed${safeCode}. Check the Vercel Function Logs for “Vendor Auth creation failed”.`);
    }

    const userId = created.user.id;
    stage = 'insert vendor profile';
    const { error: profileError } = await sb.from('profiles').insert({
      id: userId, mobile: contactMobile, contact_mobile: contactMobile, business_name: businessName, pan, gstin, email,
      role: 'owner', status: 'draft', digest_opt_in: registration.digest_opt_in !== false,
      registration_consent_at: new Date().toISOString(),
    });
    if (profileError) {
      console.error('Vendor profile insert failed', { code: profileError.code, message: profileError.message });
      const { error: cleanupError } = await sb.auth.admin.deleteUser(userId);
      if (cleanupError) console.error('Vendor Auth rollback failed', { code: cleanupError.code });
      if (profileError.code === '23505') return fail(409, 'An account already uses this mobile number. Sign in or contact RIGR support.');
      return fail(500, `The vendor profile could not be saved${profileError.code ? ` (code: ${profileError.code})` : ''}. Check the Vercel Function Logs for “Vendor profile insert failed”.`);
    }

    return json({ ok: true, id: userId });
  } catch (error) {
    console.error('Vendor registration failed', { stage, name: error?.name, code: error?.code, status: error?.status, message: error?.message });
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return fail(503, `Supabase timed out while trying to ${stage}. Check the Vercel Supabase environment variables and project status, then retry.`);
    return fail(error?.status || 500, error?.status ? error.message : `Could not ${stage}. Check the Vercel Function log for the “Vendor registration failed” stage.`);
  }
}
