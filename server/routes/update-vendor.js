import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin } from '../_lib.js';
import { normMobile, validPan, validGstin } from '../../src/lib/validate.js';

export async function POST(req) {
  let stage = 'verify session';
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!isStaffRole(ctx, ['super_admin']) || ctx.profile.status !== 'approved') {
      return fail(403, 'Only an approved Super Admin can edit vendor accounts.');
    }
    const body = await readJson(req, 12000);
    const id = String(body.id || '');
    const business_name = String(body.business_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const mobile = body.mobile ? normMobile(body.mobile) : null;
    const pan = String(body.pan || '').trim().toUpperCase();
    const gstin = String(body.gstin || '').trim().toUpperCase();
    const city = String(body.city || '').trim();
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return fail(400, 'Invalid vendor account.');
    if (!business_name || business_name.length > 160) return fail(400, 'Enter a business name of up to 160 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address.');
    if (password && password.length < 8) return fail(400, 'Password must be at least 8 characters.');
    if (!mobile) return fail(400, 'Enter a valid 10-digit Indian mobile number.');
    if (!validPan(pan)) return fail(400, 'Enter a valid PAN.');
    const gstinError = gstin && validGstin(gstin, pan);
    if (gstinError) return fail(400, gstinError);

    const sb = sbAdmin();
    stage = 'verify vendor';
    const { data: existing, error: lookupError } = await sb.from('profiles').select('id,role').eq('id', id).maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing || !['owner', 'vendor'].includes(existing.role)) return fail(404, 'Vendor account was not found.');

    stage = 'update Supabase Auth account';
    const authPatch = { email, email_confirm: true, user_metadata: { rigr_vendor_email_login: true } };
    if (password) authPatch.password = password;
    const { error: authError } = await sb.auth.admin.updateUserById(id, authPatch);
    if (authError) {
      if (authError.code === 'email_exists' || /already.{0,30}(registered|exists)/i.test(authError.message || '')) return fail(409, 'Another account already uses this email.');
      throw authError;
    }

    stage = 'save vendor profile';
    const { error: profileError } = await sb.from('profiles').update({
      business_name, email, contact_mobile: mobile, pan, gstin: gstin || null, city,
    }).eq('id', id);
    if (profileError) throw profileError;
    await audit(ctx.user.id, 'edit_vendor', id);
    return json({ ok: true, id, email });
  } catch (error) {
    console.error('Update vendor request failed', { stage, status: error.status, code: error.code, name: error.name });
    return fail(error.status || 500, error.status ? error.message : `Could not ${stage}. Check the update-vendor function logs.`);
  }
}
