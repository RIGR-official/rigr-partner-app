import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../server/routes/admin-vendor-profile.js';

const actor = '00000000-0000-4000-8000-000000000001';
const vendor = '00000000-0000-4000-8000-000000000002';
const machine = '00000000-0000-4000-8000-000000000003';
const jwt = aal => 'e30.' + Buffer.from(JSON.stringify({ session_id: actor, aal })).toString('base64url') + '.test';

test('admin vendor profile enforces verified roles, vendor scope, complete inventory and independent file errors', async t => {
  Object.assign(process.env, { SUPABASE_URL: 'https://vendor-profile.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-service' });
  let role = 'admin', expired = false, equipmentError = false, documentsError = false, missing = false;
  const calls = [], audits = [];
  const inventory = Array.from({ length: 1201 }, (_, index) => ({
    id: index === 0 ? machine : 'machine-' + index, owner_id: vendor, make_model: 'Excavator ' + index,
    state: index % 2 ? 'Maharashtra' : null, city: 'Pune', type: 'Excavator', status: index % 3 ? 'live' : 'draft',
    available: true, disabled_by_admin: index === 1,
  }));
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input);
    calls.push(url);
    const object = value => Response.json(value);
    if (url.pathname === '/auth/v1/user') return object({ id: actor });
    if (url.pathname.endsWith('/rpc/rigr_session_deadline')) return object(expired ? '2000-01-01' : '2099-01-01');
    if (url.pathname.endsWith('/profiles')) return object(url.searchParams.get('id') === 'eq.' + actor
      ? { id: actor, role } : missing ? null : { id: vendor, role: 'vendor', business_name: 'Sample Vendor', alias_id: actor });
    if (url.pathname.endsWith('/equipment')) {
      assert.equal(url.searchParams.get('owner_id'), 'eq.' + vendor);
      if (equipmentError) return Response.json({ message: 'Unavailable' }, { status: 503 });
      if (url.searchParams.has('id')) return object(url.searchParams.get('id') === 'eq.' + machine ? inventory[0] : null);
      const offset = Number(url.searchParams.get('offset') || 0);
      return object(inventory.slice(offset, offset + Number(url.searchParams.get('limit') || 500)));
    }
    if (url.pathname.endsWith('/kyc_documents')) {
      assert.equal(url.searchParams.get('owner_id'), 'eq.' + vendor);
      return documentsError ? Response.json({ message: 'Unavailable' }, { status: 503 }) : object([{ id: machine, owner_id: vendor, kind: 'pan' }]);
    }
    if (url.pathname.endsWith('/alias_pool')) return object({ alias: 'SampleCommunityName' });
    if (url.pathname.endsWith('/equipment_photos') || url.pathname.endsWith('/equipment_proofs')) {
      assert.ok(url.searchParams.get('equipment_id')?.startsWith('eq.'));
      return object([]);
    }
    if (url.pathname.endsWith('/audit_log')) { audits.push(JSON.parse(init.body)); return new Response(null, { status: 201 }); }
    throw Error('Unexpected request ' + url.pathname);
  });
  const request = (body = {}, aal = 'aal2') => POST(new Request('https://app.invalid/api/admin-vendor-profile', {
    method: 'POST', headers: { authorization: 'Bearer ' + jwt(aal) }, body: JSON.stringify({ vendorId: vendor, ...body }),
  }));
  for (const denied of ['vendor', 'owner', 'moderator', 'expert', 'kyc']) {
    role = denied;
    const before = calls.filter(url => /equipment|kyc_documents/.test(url.pathname)).length;
    assert.equal((await request()).status, 403);
    assert.equal(calls.filter(url => /equipment|kyc_documents/.test(url.pathname)).length, before);
  }
  role = 'admin';
  assert.equal((await request({}, 'aal1')).status, 403);
  expired = true; assert.equal((await request()).status, 403); expired = false;
  for (const allowed of ['admin', 'super_admin']) {
    role = allowed;
    const result = await (await request()).json();
    assert.equal(result.owner.id, vendor);
    assert.equal(result.alias, 'SampleCommunityName');
  }
  const result = await (await request({ section: 'machines', page: 100 })).json();
  assert.equal(result.total, 1201);
  assert.equal(result.page, 100);
  assert.equal(result.machines.length, 1);
  assert.ok(result.states.includes('__missing__'));
  const filtered = await (await request({ section: 'machines', filters: { state: 'Maharashtra', availability: 'available' } })).json();
  assert.ok(filtered.machines.every(item => item.state === 'Maharashtra' && item.status === 'live' && !item.disabled_by_admin));
  assert.ok(!filtered.machines.some(item => item.id === 'machine-1'));
  const missingState = await (await request({ section: 'machines', filters: { state: '__missing__' } })).json();
  assert.ok(missingState.machines.every(item => !item.state));
  assert.equal((await request({ section: 'machine', machineId: machine })).status, 200);
  assert.equal((await request({ section: 'machine', machineId: actor })).status, 404);
  documentsError = true;
  const partial = await (await request()).json();
  assert.equal(partial.owner.id, vendor); assert.equal(partial.documentsError, true);
  equipmentError = true; assert.equal((await request({ section: 'machines' })).status, 503);
  missing = true; assert.equal((await request()).status, 404); missing = false;
  assert.equal((await request({ vendorId: 'bad-id' })).status, 404);
  assert.equal((await request({ section: 'contact', method: 'whatsapp' })).status, 200);
  assert.ok(audits.some(item => item.action === 'vendor_contact_whatsapp'));
  assert.ok(audits.some(item => item.action === 'view_vendor_profile'));
  assert.equal((await request({ section: 'contact', method: 'send' })).status, 400);
  assert.equal((await POST(new Request('https://app.invalid/api/admin-vendor-profile'))).status, 405);
});
