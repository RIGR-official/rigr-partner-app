import {assertProductionDocumentAccount} from '../_documentVerificationConfig.js';
import { fail, hmac, ipOf, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { authRateLimited, reserveAuthAttempt } from '../_authAttempts.js';
import { recheckPendingAddress } from '../_vendorVerification.js';
import { normMobile } from '../../src/lib/validate.js';

export async function POST(req) {
  const requestedAt = Date.now();
  if (req.method !== 'POST') return fail(405, 'Method not allowed');
  try {
    const body = await readJson(req, 500);
    const mobile = normMobile(body.mobile);
    const code = String(body.code || '').toUpperCase();
    if (!mobile || !/^\d{6}$/.test(code)) return fail(400, 'Wrong or expired code.');
    const ip = ipOf(req);
    if (!throttle(`verify-ip:${ip}`, 600, 3600e3)) return fail(429, 'Too many tries. Please wait a while.');
    const wait = await reserveAuthAttempt('whatsapp_verify_ip', [ip], { limit: 600 });
    if (wait > 0) return authRateLimited(wait, 'Too many tries. Please wait a while.');
    const sb = sbAdmin();
    const join = body.join === true;
    const { data: verification, error } = await sb.rpc('rigr_verify_whatsapp_code', {
      p_mobile: mobile, p_code_hash: hmac(`${mobile}:${code}`),
    });
    if (error) return fail(503, 'Could not verify the code. Please try again shortly.');
    if (verification === 'locked') return fail(429, 'Too many wrong codes. Ask for a new code.');
    if (verification !== 'verified') return fail(400, 'Wrong or expired code.');

    const email = `${mobile}@phone.rigr.invalid`;
    let { data: profile, error: profileError } = await sb.from('profiles').select('*').eq('mobile', mobile).maybeSingle();
    if (profileError) return fail(503, 'Could not load your account. Please try again.');
    // WhatsApp OTP is also a valid first factor for staff accounts. Admin and
    // super-admin pages still require AAL2/MFA, so this does not bypass staff
    // security; it only lets them receive the OTP on their registered mobile.
    if (profile && !['owner', 'vendor', 'admin', 'super_admin'].includes(profile.role)) {
      return fail(403, 'This number cannot sign in this way.');
    }
    if (profile?.status === 'pending') profile = await recheckPendingAddress(sb, profile);
    if (profile?.status === 'pending') return fail(403, 'Your application is under process. You can log in after it is approved.');
    if (profile?.status === 'suspended') return fail(403, 'Your account is on hold. Please contact RIGR.');
    if (!profile) {
      if (!join) return fail(404, 'This number is not registered yet. Choose Register to apply.');
      let userId = null;
      const created = await sb.auth.admin.createUser({ email, email_confirm: true, user_metadata: { mobile } });
      if (created.data?.user?.id) {
        userId = created.data.user.id;
      } else {
        // Handle concurrent double-tap race: recover existing auth user or profile
        const { data: retryProf } = await sb.from('profiles').select('id, role, status').eq('mobile', mobile).maybeSingle();
        if (retryProf) {
          profile = retryProf;
        } else {
          const { data: existingId } = await sb.rpc('auth_user_id_by_email', { p_email: email });
          if (!existingId) return fail(500, 'Could not create the account.');
          userId = existingId;
        }
      }
      if (!profile && userId) {
        const ins = await sb.from('profiles').upsert({ id: userId, mobile, role: 'owner', status: 'draft' }, { onConflict: 'id' }).select('id, role, status').single();
        if (ins.error) return fail(500, 'Could not create the account.');
        profile = ins.data;
      }
    }
    if (profile?.status === 'pending') return fail(403, 'Your application is under process. You can log in after it is approved.');
    if (profile?.status === 'suspended') return fail(403, 'Your account is on hold. Please contact RIGR.');
    if (!profile || !['owner', 'vendor', 'admin', 'super_admin'].includes(profile.role)) return fail(403, 'This number cannot sign in this way.');
    await assertProductionDocumentAccount(sb,profile);
    const { data: u, error: userError } = await sb.auth.admin.getUserById(profile.id);
    if (userError || !u?.user?.email) return fail(503, 'Could not load your login account. Please contact RIGR.');
    const link = await sb.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
    const token_hash = link.data?.properties?.hashed_token;
    if (!token_hash) return fail(500, 'Could not sign you in.');
    console.info('WhatsApp OTP verified', { durationMs: Date.now() - requestedAt });
    return json({ token_hash });
  } catch (e) { return fail(e.status || 500, e.status ? e.message : 'Something went wrong.'); }
}
