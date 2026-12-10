import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { normMobile, validPan, validGstin } from '../../src/lib/validate.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  let userId = null;
  let aliasId = null;
  let stage = 'verify session';
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!isStaffRole(ctx, ['super_admin'])) return fail(403, 'Only a Super Admin can add a vendor.');
    if (!throttle(`create-vendor:${ctx.user.id}`, 10, 3600e3)) return fail(429, 'Too many registrations. Try again later.');

    const body = await readJson(req, 5000);
    const business_name = String(body.business_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const mobile = body.mobile ? normMobile(body.mobile) : null;
    const pan = String(body.pan || '').trim().toUpperCase();
    const gstin = String(body.gstin || '').trim().toUpperCase();
    aliasId = String(body.alias_id || '');
    if (!business_name) return fail(400, 'Enter a business name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address.');
    if (password.length < 8) return fail(400, 'Password must be at least 8 characters.');
    if (body.mobile && !mobile) return fail(400, 'Enter a valid 10-digit Indian mobile number.');
    if (!validPan(pan)) return fail(400, 'Enter a valid PAN.');
    if (gstin && validGstin(gstin, pan)) return fail(400, validGstin(gstin, pan));
    if (!aliasId) return fail(400, 'Choose a community username.');

    const sb = sbAdmin();
    stage = 'create Supabase Auth account';
    const { data: created, error: authErr } = await sb.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { rigr_vendor_email_login: true },
    });
    if (authErr || !created?.user) {
      console.error('Vendor Auth creation failed', { status: authErr?.status, code: authErr?.code, message: authErr?.message });
      if (authErr?.code === 'email_exists' || authErr?.code === 'user_already_exists') return fail(409, 'An account already exists for this email.');
      return fail(authErr?.status === 400 || authErr?.status === 422 ? 400 : 503, 'Supabase could not create this vendor login. Check the create-vendor function logs.');
    }
    userId = created.user.id;

    stage = 'save vendor profile';
    const { error: profileErr } = await sb.from('profiles').insert({
      id: userId, email, business_name, mobile: null, contact_mobile: mobile,
      pan, gstin: gstin || null, city: String(body.city || ''), alias_id: aliasId,
      digest_opt_in: !!body.digest_opt_in, status: 'approved', role: 'vendor', lang: 'en',
    });
    if (profileErr) return await rollback(sb, userId, null, 'vendor profile', profileErr);

    // Claim the selected username atomically. The profile is created first, so a conflict
    // can safely roll back the Auth user without ever reusing a claimed name.
    stage = 'assign community username';
    const { data: claimed, error: claimErr } = await sb.from('alias_pool')
      .update({ status: 'taken', taken_by: userId, held_by: null, held_until: null })
      .eq('id', aliasId).eq('status', 'free').select('id');
    if (claimErr || !claimed?.length) {
      if (claimErr) {
        // A timeout can happen after Postgres committed; resolve that outcome before rollback.
        const { data: current } = await sb.from('alias_pool').select('id,taken_by,status').eq('id', aliasId).maybeSingle();
        if (current?.status === 'taken' && current.taken_by === userId) {
          void audit(ctx.user.id, 'add_vendor_direct', userId);
          return json({ ok: true, id: userId, email, role: 'vendor' });
        }
      }
      return await rollback(sb, userId, null, 'username', claimErr);
    }
    // Best effort only; an audit write must not hold up a successfully created login.
    void audit(ctx.user.id, 'add_vendor_direct', userId);
    return json({ ok: true, id: userId, email, role: 'vendor' });
  } catch (e) {
    console.error('Create vendor request failed', { stage, status: e.status, code: e.code, name: e.name, message: e.message });
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    return fail(e.status || (timedOut ? 503 : 500), e.status ? e.message : timedOut
      ? `Supabase timed out while trying to ${stage}. Check the Vercel environment variables and Supabase project status.`
      : `Could not ${stage}. Check the create-vendor function logs for this request.`);
  }
}

async function rollback(sb, userId, aliasId, stage, error) {
  console.error('Vendor database write failed', { stage, code: error?.code, message: error?.message });
  if (aliasId) await sb.from('alias_pool').update({ status: 'free', taken_by: null }).eq('id', aliasId).eq('taken_by', userId);
  const { error: cleanupError } = await sb.auth.admin.deleteUser(userId);
  if (cleanupError) console.error('Vendor Auth rollback failed', { code: cleanupError.code });
  if (error?.code === '23505') return fail(409, 'This email or business information is already registered.');
  return fail(500, `Supabase could not save the ${stage}. Check the create-vendor function logs.`);
}
