import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from './_lib.js';
import { normMobile } from '../../src/lib/validate.js';

export default async (req) => {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req);
    if (!isStaffRole(ctx, ['super_admin'])) return fail(403, 'Only Super Admin can add admins.');
    if (!throttle(`create-admin:${ctx.user.id}`, 15, 3600e3)) return fail(429, 'Too many requests. Slow down.');

    const body = await readJson(req, 2000);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = body.role === 'super_admin' ? 'super_admin' : 'admin';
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
    if (authErr || !created?.user) return fail(400, authErr?.message || 'Could not create admin user.');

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
    if (profErr) return fail(500, 'Created auth user, but could not save profile.');

    await sb.from('admin_users').upsert({
      id: userId,
      email,
      mobile,
      role,
      created_by: ctx.user.id,
    }, { onConflict: 'email' });

    await audit(ctx.user.id, `add_${role}`, email);
    return json({ ok: true, id: userId, email, role });
  } catch (e) {
    return fail(e.status || 500, e.status ? e.message : 'Something went wrong.');
  }
};
