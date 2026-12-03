import { fail, hmac, ipOf, json, readJson, safeEqual, sbAdmin, throttle } from './_lib.js';
import { normMobile } from '../../src/lib/validate.js';

export default async (req) => {
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const body = await readJson(req, 500);
    const mobile = normMobile(body.mobile);
    const code = String(body.code || '');
    if (!mobile || !/^\d{6}$/.test(code)) return fail(400, 'Wrong or expired code.');
    if (!throttle(`verify-ip:${ipOf(req)}`, 600, 3600e3)) return fail(429, 'Too many tries. Please wait a while.');
    const sb = sbAdmin();
    const { data: row } = await sb.from('otp_codes').select('*').eq('mobile', mobile).maybeSingle();
    if (!row || new Date(row.expires_at) < new Date()) return fail(400, 'Wrong or expired code.');
    if (row.attempts >= 5) return fail(429, 'Too many wrong codes. Ask for a new code.');
    if (!safeEqual(row.code_hash, hmac(`${mobile}:${code}`))) {
      await sb.from('otp_codes').update({ attempts: row.attempts + 1 }).eq('mobile', mobile);
      return fail(400, 'Wrong or expired code.');
    }
    await sb.from('otp_codes').delete().eq('mobile', mobile); // single use

    const email = `${mobile}@phone.rigr.invalid`;
    let { data: profile } = await sb.from('profiles').select('id, role').eq('mobile', mobile).maybeSingle();
    if (profile && !['owner', 'vendor'].includes(profile.role)) return fail(403, 'This number cannot sign in this way.'); // staff never use vendor OTP
    if (!profile) {
      let userId = null;
      const created = await sb.auth.admin.createUser({ email, email_confirm: true, user_metadata: { mobile } });
      if (created.data?.user?.id) {
        userId = created.data.user.id;
      } else {
        // Handle concurrent double-tap race: recover existing auth user or profile
        const { data: retryProf } = await sb.from('profiles').select('id, role').eq('mobile', mobile).maybeSingle();
        if (retryProf) {
          profile = retryProf;
        } else {
          const { data: listed } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const existing = listed?.users?.find((x) => x.email === email);
          if (!existing) return fail(500, 'Could not create the account.');
          userId = existing.id;
        }
      }
      if (!profile && userId) {
        const ins = await sb.from('profiles').upsert({ id: userId, mobile, role: 'owner', status: 'draft' }, { onConflict: 'id' }).select('id, role').single();
        if (ins.error) return fail(500, 'Could not create the account.');
        profile = ins.data;
      }
    }
    const { data: u } = await sb.auth.admin.getUserById(profile.id);
    const link = await sb.auth.admin.generateLink({ type: 'magiclink', email: u?.user?.email || email });
    const token_hash = link.data?.properties?.hashed_token;
    if (!token_hash) return fail(500, 'Could not sign you in.');
    return json({ token_hash });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
};
