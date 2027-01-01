import { audit, authed, fail, isStaffRole, json, readJson, sbAdmin, throttle } from '../_lib.js';

const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const OWNER_FIELDS = 'id,role,status,business_name,business_type,representative_name,representative_role,mobile,contact_mobile,email,city,pan,gstin,alias_id,service_area_scope,service_area_states,created_at,registration_consent_at,registration_attempts,reviewed_at,reject_reason,rejection_source,created_by,digest_opt_in,lang';
const MACHINE_FIELDS = 'id,owner_id,type,make_model,capacity,capacity_unit,year,city,state,monthly_rate,available,disabled_by_admin,disabled_by_owner,status,reg_number,serial_number,insurance_expiry,fitness_expiry,created_at,review_note,reject_reason';
const checked = result => {
  if (result.error) throw Object.assign(new Error('Could not load vendor details. Please retry.'), { status: 503 });
  return result.data;
};

export async function loadVendorProfile(sb, body, actorId) {
  const { vendorId, section = 'profile' } = body;
  if (!UUID.test(vendorId || '')) throw Object.assign(new Error('Vendor profile unavailable.'), { status: 404 });
  const owner = checked(await sb.from('profiles').select(OWNER_FIELDS).eq('id', vendorId).in('role', ['owner', 'vendor']).maybeSingle());
  if (!owner) throw Object.assign(new Error('Vendor profile unavailable.'), { status: 404 });

  if (section === 'contact') {
    if (!['call', 'whatsapp', 'copy'].includes(body.method)) throw Object.assign(new Error('Invalid contact action.'), { status: 400 });
    await audit(actorId, 'vendor_contact_' + body.method, vendorId, { timeoutMs: 1500 });
    return { recorded: true };
  }
  if (section === 'profile') {
    const [alias, documents] = await Promise.all([
      owner.alias_id ? sb.from('alias_pool').select('alias').eq('id', owner.alias_id).maybeSingle() : { data: null },
      sb.from('kyc_documents').select('id,owner_id,kind,path,original_name,created_at').eq('owner_id', vendorId).order('created_at'),
    ]);
    await audit(actorId, 'view_vendor_profile', vendorId, { timeoutMs: 1500 });
    return { owner, alias: alias.data?.alias || '', documents: documents.error ? null : documents.data, documentsError: !!documents.error };
  }
  if (section === 'machine') {
    if (!UUID.test(body.machineId || '')) throw Object.assign(new Error('Machine unavailable.'), { status: 404 });
    const machine = checked(await sb.from('equipment').select(MACHINE_FIELDS).eq('owner_id', vendorId).eq('id', body.machineId).maybeSingle());
    if (!machine) throw Object.assign(new Error('Machine unavailable.'), { status: 404 });
    const [photos, proofs] = await Promise.all([
      sb.from('equipment_photos').select('id,equipment_id,path,original_name,flagged,is_draft').eq('equipment_id', machine.id).order('created_at'),
      sb.from('equipment_proofs').select('id,equipment_id,kind,path,original_name,is_draft').eq('equipment_id', machine.id).order('created_at'),
    ]);
    return { machine, photos: photos.error ? null : photos.data, proofs: proofs.error ? null : proofs.data };
  }
  if (section !== 'machines') throw Object.assign(new Error('Invalid profile section.'), { status: 400 });
  // Read lightweight inventory metadata in full so custom locations and counts
  // survive PostgREST's row limit. The response contains only one page of cards.
  const inventory = [];
  for (let offset = 0; ; offset += 500) {
    const page = checked(await sb.from('equipment').select(MACHINE_FIELDS).eq('owner_id', vendorId).order('id').range(offset, offset + 499));
    inventory.push(...page);
    if (page.length < 500) break;
  }
  const filters = body.filters || {};
  const matches = inventory.filter(machine =>
    (!filters.state || (machine.state || '__missing__') === filters.state) &&
    (!filters.city || (machine.city || '__missing__') === filters.city) &&
    (!filters.type || machine.type === filters.type) &&
    (!filters.status || machine.status === filters.status) &&
    (!filters.availability || (machine.status === 'live' && machine.available && !machine.disabled_by_admin && !machine.disabled_by_owner ? 'available' : 'unavailable') === filters.availability));
  const page = Math.max(0, Math.min(Number.isSafeInteger(body.page) ? body.page : 0, Math.max(0, Math.ceil(matches.length / 12) - 1)));
  const machines = await Promise.all(matches.slice(page * 12, page * 12 + 12).map(async machine => {
    const photo = await sb.from('equipment_photos').select('path').eq('equipment_id', machine.id).order('created_at').limit(1);
    return { ...machine, photo: photo.data?.[0]?.path || null };
  }));
  const options = key => [...new Set(inventory.map(machine => machine[key] || '__missing__'))].sort();
  return { machines, page, total: inventory.length, matched: matches.length,
    states: options('state'), cities: options('city'), types: options('type') };
}

export async function POST(req) {
  if (req.method !== 'POST') return fail(405, 'Method not allowed.');
  try {
    const ctx = await authed(req, { reportBackendErrors: true });
    if (!isStaffRole(ctx, ['admin', 'super_admin'])) return fail(403, 'A verified admin session is required.');
    if (!throttle('vendor-profile:' + ctx.user.id, 120, 60000)) return fail(429, 'Please wait before opening more profiles.');
    return json(await loadVendorProfile(sbAdmin(), await readJson(req, 3000), ctx.user.id));
  } catch (error) {
    return fail(error.status || 503, error.status ? error.message : 'Vendor details are temporarily unavailable.');
  }
}
