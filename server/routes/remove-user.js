import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';

// Super Admin-only destructive cleanup. Storage is removed through the Storage API;
// database rows and the Auth account are then removed server-side with the service role.
export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!isStaffRole(ctx, ['super_admin'])) return fail(403, 'Only Super Admin can remove users.');
    if (!throttle(`remove-user:${ctx.user.id}`, 10, 3600e3)) return fail(429, 'Too many removal requests. Please try again later.');

    const { user_id: userId } = await readJson(req, 1000);
    if (typeof userId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(userId) || userId === ctx.user.id) {
      return fail(400, 'Choose a valid user to remove.');
    }
    const sb = sbAdmin();
    const { data: target, error: targetError } = await sb.from('profiles').select('id,role,business_name,email,mobile').eq('id', userId).maybeSingle();
    if (targetError) return fail(503, 'Could not read the user before removal.');
    if (!target) return fail(404, 'This user no longer exists.');

    for (const bucket of ['owner-docs', 'machine-photos']) {
      const paths = await storagePaths(sb, bucket, userId);
      if (paths.length) {
        const { error } = await sb.storage.from(bucket).remove(paths);
        if (error) throw Object.assign(new Error(`Could not remove the user files from ${bucket}.`), { status: 503 });
      }
    }

    const { error: profileError } = await sb.from('profiles').delete().eq('id', userId);
    if (profileError) throw Object.assign(new Error('Could not remove the user data from the database.'), { status: 503 });
    const { error: authError } = await sb.auth.admin.deleteUser(userId);
    if (authError) throw Object.assign(new Error('User data was removed, but the Supabase Auth account could not be removed. Check the server logs.'), { status: 503 });

    await audit(ctx.user.id, 'remove_user', userId);
    return json({ ok: true });
  } catch (error) {
    console.error('Remove user failed', { status: error.status, code: error.code, name: error.name });
    return fail(error.status || 500, error.status ? error.message : 'Could not remove the user completely.');
  }
}

async function storagePaths(sb, bucket, prefix) {
  const result = [];
  async function walk(folder) {
    const { data, error } = await sb.storage.from(bucket).list(folder, { limit: 1000, offset: 0 });
    if (error) throw Object.assign(new Error(`Could not list the user files from ${bucket}.`), { status: 503 });
    for (const item of data || []) {
      const path = folder ? `${folder}/${item.name}` : item.name;
      if (item.id) result.push(path);
      else await walk(path);
    }
  }
  await walk(prefix);
  return result;
}
