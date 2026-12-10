import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { normMobile, validPan, validGstin } from '../../src/lib/validate.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  let stage = 'verify session';
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!isStaffRole(ctx, ['admin', 'super_admin']) || ctx.profile.status !== 'approved') {
      return fail(403, 'Sign in as an Admin or Super Admin and complete two-step verification to add a vendor.');
    }

    stage = 'validate registration';
    const body = await readJson(req, 5000);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Invalid registration details.');
    const business_name = String(body.business_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const mobile = body.mobile ? normMobile(body.mobile) : null;
    const pan = String(body.pan || '').trim().toUpperCase();
    const gstin = String(body.gstin || '').trim().toUpperCase();
    const aliasId = String(body.alias_id || '');
    if (!business_name || business_name.length > 160) return fail(400, 'Enter a business name of up to 160 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address.');
    if (password.length < 8) return fail(400, 'Password must be at least 8 characters.');
    if (body.mobile && !mobile) return fail(400, 'Enter a valid 10-digit Indian mobile number.');
    if (!validPan(pan)) return fail(400, 'Enter a valid PAN.');
    const gstinError = gstin && validGstin(gstin, pan);
    if (gstinError) return fail(400, gstinError);
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(aliasId)) return fail(400, 'Choose a community username.');
    if (!throttle(`create-vendor:${ctx.user.id}`, 10, 3600e3)) return fail(429, 'Too many registrations. Try again later.');

    const sb = sbAdmin();
    stage = 'create Supabase Auth account';
    const { data: created, error: authErr } = await sb.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { rigr_vendor_email_login: true },
    });
    if (authErr || !created?.user) {
      console.error('Vendor Auth creation failed', { status: authErr?.status, code: authErr?.code, name: authErr?.name });
      if (['email_exists', 'user_already_exists'].includes(authErr?.code)
        || (authErr?.status === 422 && /email.{0,60}(already|exists)|already.{0,60}(registered|exists)/i.test(authErr.message))) {
        return fail(409, 'An account already exists for this email.');
      }
      if (authErr?.code === 'weak_password') return fail(400, 'Choose a stronger password for the vendor.');
      if (['invalid_email', 'email_address_invalid'].includes(authErr?.code)) return fail(400, 'Enter a valid email address.');
      return fail(503, 'Supabase could not confirm creation of the vendor login. Check the Auth user list before trying again.');
    }
    const userId = created.user.id;

    stage = 'save vendor profile';
    const { error: profileErr } = await sb.from('profiles').insert({
      id: userId, email, business_name, mobile: null,
      ...(mobile ? { contact_mobile: mobile } : {}),
      pan, gstin: gstin || null, city: String(body.city || ''), alias_id: aliasId,
      digest_opt_in: !!body.digest_opt_in, status: 'draft', role: 'vendor', lang: 'en',
    });
    if (profileErr) {
      if (profileErr.code === 'PGRST204') {
        const column = /could not find the '([a-z_][a-z0-9_]*)' column/i.exec(profileErr.message || '')?.[1];
        console.error('Vendor profile schema mismatch', { column: column || 'unknown' });
        const message = column
          ? `Supabase could not find profiles.${column}. Check the database schema and reload the API schema cache.`
          : 'Supabase could not find a vendor profile column. Check the database schema and reload the API schema cache.';
        return await rollback(sb, userId, stage, profileErr, 503, message);
      }
      return await rollback(sb, userId, stage, profileErr);
    }

    // Claim the selected username atomically. The profile is created first, so a conflict
    // can safely roll back the Auth user without ever reusing a claimed name.
    stage = 'assign community username';
    const { data: claimed, error: claimErr } = await sb.from('alias_pool')
      .update({ status: 'taken', taken_by: userId, held_by: null, held_until: null })
      .eq('id', aliasId).eq('status', 'free').select('id');
    if (!claimErr && !claimed?.length) {
      return await rollback(sb, userId, stage, null, 409, 'That username was taken. Choose another username and try again.');
    }
    if (claimErr) {
      const { data: current, error: lookupError } = await sb.from('alias_pool')
        .select('status,taken_by').eq('id', aliasId).maybeSingle();
      if (lookupError || current?.taken_by !== userId || current?.status !== 'taken') {
        if (/^\d{2}[\dA-Z]{3}$/.test(claimErr.code || '')) return await rollback(sb, userId, stage, claimErr);
        console.error('Vendor username claim could not be confirmed', { code: claimErr.code, userId });
        return fail(503, 'The account is saved as a draft. The server could not confirm the username. Check the registration before trying again.');
      }
    }

    stage = 'activate vendor profile';
    const activate = () => sb.from('profiles').update({ status: 'approved' })
      .eq('id', userId).eq('role', 'vendor').eq('status', 'draft')
      .select('id,role,status').maybeSingle();
    let { data: saved, error: activationError } = await activate();
    if (!saved || activationError) {
      const { data: current } = await sb.from('profiles').select('id,role,status').eq('id', userId).maybeSingle();
      saved = current;
      if (current?.role === 'vendor' && current.status === 'draft') {
        ({ data: saved, error: activationError } = await activate());
      }
    }
    if (saved?.role !== 'vendor' || saved.status !== 'approved') {
      console.error('Vendor activation could not be confirmed', { code: activationError?.code, userId });
      return fail(503, 'The account was saved, but activation could not be confirmed. Check the vendor status before trying again.');
    }
    await audit(ctx.user.id, 'add_vendor_direct', userId, { timeoutMs: 1500 });
    return json({ ok: true, id: userId, email, role: 'vendor' });
  } catch (e) {
    console.error('Create vendor request failed', { stage, status: e.status, code: e.code, name: e.name });
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    return fail(e.status || (timedOut ? 503 : 500), e.status ? e.message : timedOut
      ? `Supabase timed out while trying to ${stage}. Check the Vercel environment variables and Supabase project status.`
      : `Could not ${stage}. Check the create-vendor function logs for this request.`);
  }
}

async function rollback(sb, userId, stage, error, status = 503, message = 'The vendor could not be saved. Try adding the vendor again.') {
  if (error) console.error('Vendor database write failed', { stage, code: error.code, userId });
  const { error: cleanupError } = await sb.auth.admin.deleteUser(userId);
  if (cleanupError) {
    console.error('Vendor Auth rollback failed', { code: cleanupError.code, userId });
    return fail(503, 'The vendor could not be activated. Check Supabase Authentication for this email before trying again.');
  }
  return fail(status, message);
}
