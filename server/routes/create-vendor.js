import { isSafeStoragePath } from '../../shared/storagePaths.js';
import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';
import { normMobile, validPan, validGstin } from '../../src/lib/validate.js';
import { requiredStaffVendorDocuments, STAFF_VENDOR_DOCUMENT_LIMIT } from '../../shared/staffVendorDocuments.js';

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
    if (body.action === 'complete') return await completeVendor(ctx, body.vendorId, body.hasGstCertificate);
    const business_name = String(body.business_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const mobile = body.mobile ? normMobile(body.mobile) : null;
    const pan = String(body.pan || '').trim().toUpperCase();
    const gstin = String(body.gstin || '').replace(/\s/g, '').toUpperCase();
    const aliasId = String(body.alias_id || '');
    if (!business_name || business_name.length > 160) return fail(400, 'Enter a business name of up to 160 characters.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address or leave it blank.');
    if (!mobile) return fail(400, 'Enter a valid 10-digit Indian mobile number.');
    if (!validPan(pan)) return fail(400, 'Enter a valid PAN.');
    const gstinError = gstin && validGstin(gstin);
    if (gstinError) return fail(400, gstinError);
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(aliasId)) return fail(400, 'Choose a community username.');
    if (!throttle(`create-vendor:${ctx.user.id}`, 10, 3600e3)) return fail(429, 'Too many registrations. Try again later.');

    const sb = sbAdmin();
    stage = 'check registered mobile';
    const { data: existingVendor, error: existingError } = await sb.from('profiles').select('id').eq('mobile', mobile).maybeSingle();
    if (existingError) throw existingError;
    if (existingVendor) return fail(409, 'This mobile number already has an account. Open the existing vendor instead.');
    stage = 'create Supabase Auth account';
    // Contact email is optional. OTP verification resolves the Auth user from
    // this profile id, so no password or real email is needed for login.
    const authEmail = `${mobile}@phone.rigr.invalid`;
    const { data: created, error: authErr } = await sb.auth.admin.createUser({
      email: authEmail, email_confirm: true, user_metadata: { mobile, rigr_vendor_email_login: false },
    });
    if (authErr || !created?.user) {
      console.error('Vendor Auth creation failed', { status: authErr?.status, code: authErr?.code, name: authErr?.name });
      if (['email_exists', 'user_already_exists'].includes(authErr?.code)
        || (authErr?.status === 422 && /email.{0,60}(already|exists)|already.{0,60}(registered|exists)/i.test(authErr.message))) {
        return fail(409, 'A login account already exists for this mobile number. Check the existing vendor registration before trying again.');
      }
      if (['invalid_email', 'email_address_invalid'].includes(authErr?.code)) return fail(400, 'Enter a valid email address.');
      return fail(503, 'Supabase could not confirm creation of the vendor login. Check the Auth user list before trying again.');
    }
    const userId = created.user.id;

    stage = 'save vendor profile';
    const { error: profileErr } = await sb.from('profiles').insert({
      id: userId, email: email || null, business_name, mobile,
      contact_mobile: mobile,
      pan, gstin: gstin || null, city: String(body.city || ''), alias_id: aliasId,
      digest_opt_in: !!body.digest_opt_in, status: 'draft', role: 'vendor', lang: 'en', created_by: ctx.user.id,
    });
    if (profileErr) {
      if (profileErr.code === '23505') return await rollback(sb, userId, stage, profileErr, 409,
        'A vendor already uses this mobile number or contact email. Use a different value or open the existing account.');
      if (profileErr.code === '23514') return await rollback(sb, userId, stage, profileErr, 503,
        'The database rejected the vendor details. Apply the current vendor profile migrations in Supabase.');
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

    return json({ ok: true, id: userId, email: email || null, role: 'vendor', status: 'draft' });
  } catch (e) {
    console.error('Create vendor request failed', { stage, status: e.status, code: e.code, name: e.name });
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    return fail(e.status || (timedOut ? 503 : 500), e.status ? e.message : timedOut
      ? `Supabase timed out while trying to ${stage}. Check the Vercel environment variables and Supabase project status.`
      : `Could not ${stage}. Check the create-vendor function logs for this request.`);
  }
}

function supportedDocument(bytes) {
  return bytes.subarray(0, 5).toString() === '%PDF-' ||
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
    (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP');
}

async function completeVendor(ctx, userId, hasGstCertificate) {
  if (hasGstCertificate !== undefined && typeof hasGstCertificate !== 'boolean') return fail(400, 'Choose a GST certificate option.');
  if (typeof userId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(userId)) return fail(400, 'Choose a vendor registration.');
  const sb = sbAdmin();
  const { data: profile, error: profileError } = await sb.from('profiles').select('id,role,status,created_by').eq('id', userId).maybeSingle();
  if (profileError) return fail(503, 'Could not load the vendor registration.');
  if (!profile || profile.created_by !== ctx.user.id || profile.role !== 'vendor') return fail(403, 'This registration cannot be completed by this user.');
  if (!['draft', 'approved'].includes(profile.status)) return fail(409, 'This registration cannot be completed in its current state.');
  const { data: documents, error: documentError } = await sb.from('kyc_documents').select('kind,path').eq('owner_id', userId).order('created_at', { ascending: false });
  if (documentError) return fail(503, 'Could not check the vendor documents.');
  const accepted = (documents || []).filter(doc => ['pan', 'cheque', 'gst', 'address'].includes(doc.kind) &&
    isSafeStoragePath(doc.path, userId));
  const required = requiredStaffVendorDocuments(hasGstCertificate ?? accepted.some(doc => doc.kind === 'gst'));
  for (const kind of required) {
    if (!accepted.some(doc => doc.kind === kind)) return fail(400, `Upload the required ${kind} document before completing registration.`);
  }
  for (const { kind, path } of accepted) {
    const { data: file, error } = await sb.storage.from('owner-docs').download(path);
    if (error || !file) return fail(400, `The ${kind} document could not be read. Upload it again.`);
    if (!file.size || file.size > STAFF_VENDOR_DOCUMENT_LIMIT) return fail(400, 'Documents must be between 1 byte and 1 MB.');
    if (!supportedDocument(Buffer.from(await file.arrayBuffer()))) return fail(400, 'Choose a PDF, JPG, PNG, or WebP document.');
  }
  if (profile.status === 'approved') return json({ ok: true, id: userId, status: 'approved' });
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
  return json({ ok: true, id: userId, role: 'vendor', status: 'approved' });
}

async function rollback(sb, userId, stage, error, status = 503, message = 'The vendor could not be saved. Try adding the vendor again.') {
  if (error) console.error('Vendor database write failed', { stage, code: error.code, userId });
  const { error: cleanupError } = await sb.auth.admin.deleteUser(userId);
  if (cleanupError) {
    console.error('Vendor Auth rollback failed', { code: cleanupError.code, userId });
    return fail(503, 'The vendor could not be activated. Check Supabase Authentication for this email before trying again.');
  }
  return fail(status, error && message === 'The vendor could not be saved. Try adding the vendor again.'
    ? `Could not ${stage}${error.code ? ` (database code: ${error.code})` : ''}. Please contact RIGR support.` : message);
}
