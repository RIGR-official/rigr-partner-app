import { boundedOperations } from '../_boundedOperations.js';
import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';

// Super Admin-only destructive cleanup. Storage is removed through the Storage API;
// database rows and the Auth account are then removed server-side with the service role.
export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!ctx) return fail(401, 'Your session has expired. Sign in again before removing a user.');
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

    await boundedOperations(['owner-docs', 'machine-photos'], async bucket => {
      const paths = await storagePaths(sb, bucket, userId);
      if (paths.length) {
        for (let start=0; start<paths.length; start+=1000) {
          const { error } = await sb.storage.from(bucket).remove(paths.slice(start,start+1000));
          if (error) throw Object.assign(new Error(`Could not remove the user files from ${bucket}.`), { status: 503 });
        }
      }
    }, 2);

    // Some legacy/community foreign keys intentionally preserve the author id,
    // so remove those records explicitly before deleting the profile.
    await boundedOperations(['messages', 'community_general_messages', 'community_delhi_ncr_messages', 'community_breakdown_support_messages', 'community_excavator_technical_messages'], table => deleteBy(sb, table, 'author_id', userId));
    await boundedOperations(['threads', 'community_general_threads', 'community_delhi_ncr_threads', 'community_breakdown_support_threads', 'community_excavator_technical_threads'], table => deleteBy(sb, table, 'author_id', userId));
    await boundedOperations([
      () => deleteBy(sb, 'moderation_events', 'author_id', userId),
      async () => { await deleteBy(sb, 'reports', 'reporter_id', userId); await deleteBy(sb, 'reports', 'author_id', userId); },
      () => deleteBy(sb, 'post_log', 'user_id', userId),
      async () => { await deleteBy(sb, 'admin_users', 'id', userId); await deleteBy(sb, 'admin_users', 'created_by', userId); },
    ], run => run());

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

async function deleteBy(sb, table, column, value) {
  const { error } = await sb.from(table).delete().eq(column, value);
  if (error && !['42P01', '42703'].includes(error.code)) {
    throw Object.assign(new Error(`Could not remove the user's ${table} data.`), { status: 503, code: error.code });
  }
}

async function storagePaths(sb, bucket, prefix) {
  const result = [];
  async function walk(folder) {
    for (let offset=0; ; offset+=1000) {
    const { data, error } = await sb.storage.from(bucket).list(folder, { limit: 1000, offset });
    if (error) throw Object.assign(new Error(`Could not list the user files from ${bucket}.`), { status: 503 });
    for (const item of data || []) {
      const path = folder ? `${folder}/${item.name}` : item.name;
      if (item.id) result.push(path);
      else await walk(path);
    }
    if ((data||[]).length<1000) break;
    }
  }
  await walk(prefix);
  return result;
}
