import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { normMobile } from '../../src/lib/validate.js';

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!isStaffRole(ctx, ['super_admin'])) return fail(403, 'Only Super Admin can add admins.');
    if (!throttle(`create-admin:${ctx.user.id}`, 15, 3600e3)) return fail(429, 'Too many requests. Slow down.');

    const body = await readJson(req, 2000);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!['admin', 'super_admin'].includes(body.role)) return fail(400, 'Choose Admin or Super Admin.');
    const role = body.role;
    const mobile = body.mobile ? normMobile(body.mobile) : null;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address.');
    if (password.length < 8) return fail(400, 'Password must be at least 8 characters.');
    if (body.mobile && !mobile) return fail(400, 'Enter a valid 10-digit Indian mobile number.');

    const sb = sbAdmin();
    const { data: created, error: authErr } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: mobile ? { mobile } : undefined,
    });
    if (authErr || !created?.user) {
      console.error('Admin Auth creation failed', { status: authErr?.status, code: authErr?.code });
      if (authErr?.code === 'email_exists' || authErr?.code === 'user_already_exists') {
        return fail(409, 'An account already exists for this email. Check Supabase Authentication and the Staff list.');
      }
      if (authErr?.status === 422 || authErr?.status === 400) {
        return fail(400, 'Supabase Auth rejected the account details. Check the email and password requirements.');
      }
      return fail(503, 'The server could not create the account in Supabase Auth. Check the create-admin function logs.');
    }

    const userId = created.user.id;
    const label = role === 'super_admin' ? 'RIGR Super Admin' : 'RIGR Admin';
    const { error: profErr } = await sb.from('profiles').upsert({
      id: userId,
      email,
      mobile,
      business_name: label,
      role,
      status: 'approved',
    });
    if (profErr) return undoAccount(sb, userId, 'profile', profErr);

    const { error: registryError } = await sb.from('admin_users').insert({
      id: userId,
      email,
      mobile,
      role,
      created_by: ctx.user.id,
    });
    if (registryError) return undoAccount(sb, userId, 'staff record', registryError);

    await audit(ctx.user.id, `add_${role}`, email);
    return json({ ok: true, id: userId, email, role });
  } catch (e) {
    console.error('Create admin request failed', { status: e.status, code: e.code, name: e.name });
    return fail(e.status || 500, e.status ? e.message : 'The server could not complete the request. Check the create-admin function logs.');
  }
}

async function undoAccount(sb, userId, stage, error) {
  console.error('Admin database write failed', { stage, code: error.code });
  // A transport failure can leave the outcome unknown. Inspect the rows before retrying.
  if (error.code && /^[0-9]{2}[0-9A-Z]{3}$/.test(error.code)) {
    try {
      const { error: cleanupError } = await sb.auth.admin.deleteUser(userId);
      if (!cleanupError) {
        if (stage === 'profile' && error.code === '23505') {
          return fail(409, 'The profile conflicts with an existing account. Check whether the mobile number is already in use.');
        }
        return fail(500, `Supabase could not save the ${stage}. The new login was rolled back. Check the create-admin function logs.`);
      }
      console.error('Admin Auth cleanup failed', { status: cleanupError.status, code: cleanupError.code });
    } catch {
      console.error('Admin Auth cleanup failed');
    }
  }
  return fail(500, `Could not confirm the ${stage} was saved. Check Supabase Authentication and the Staff list before retrying.`);
}
