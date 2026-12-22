import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import handler from '../api/[...route].js';
import { gstChecksum } from '../src/lib/validate.js';

const staffId = 'a0000000-0000-0000-0000-000000000001';
const vendorId = 'a0000000-0000-0000-0000-000000000002';
const aliasId = 'a0000000-0000-0000-0000-000000000003';
const url = 'https://registration.invalid';
const registration = { email: 'vendor@example.com', business_name: 'Example Rentals', pan: 'AAAPA1234A', city: 'Delhi', alias_id: aliasId, mobile: '9876543210' };
const sessionId = 'a0000000-0000-0000-0000-000000000004';
const jwt = (sub, aal) => `e30.${Buffer.from(JSON.stringify({ sub, aal, session_id: sessionId })).toString('base64url')}.signature`;
const json = (value, status = 200) => Response.json(value, { status });

async function submit({ parsed = false, aal = 'aal2', payload = registration } = {}) {
  const request = Object.assign(Readable.from(parsed ? [] : [Buffer.from(JSON.stringify(payload))]), {
    method: 'POST',
    url: '/api/create-vendor?route=create-vendor',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt(staffId, aal)}` },
    ...(parsed ? { body: payload } : {}),
  });
  const headers = new Headers();
  let output;
  const response = {
    setHeader(name, value) { headers.set(name, value); },
    end(body) { output = JSON.parse(body.toString()); },
  };
  await handler(request, response);
  assert.equal(headers.get('content-type'), 'application/json');
  return { status: response.statusCode, output };
}

test('verified Admin and Super Admin create OTP vendors with optional email and no password', async (t) => {
  process.env.SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
  let role = 'admin';
  let deadline = '2099-01-01T00:00:00Z';
  let aliasTaken = false;
  let profile;
  let authUser;
  let duplicateMobile = false;
  let profileFailure = false;
  let documents = [];
  let unreadable = false;
  let invalidFile = false;
  let oversizedPath = null;
  let limitSizedFile = false;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const { pathname } = new URL(input);
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    if (pathname === '/auth/v1/user') return json({ id: staffId });
    if (pathname === '/rest/v1/rpc/rigr_session_deadline') {
      assert.deepEqual(body, { p_user: staffId, p_session: sessionId });
      return json(deadline);
    }
    if (pathname === '/auth/v1/admin/users' && method === 'POST') {
      if (authUser) return json({ code: 'email_exists', message: 'Email exists' }, 422);
      assert.equal(body.email_confirm, true);
      assert.equal(body.email, '919876543210@phone.rigr.invalid');
      assert.equal(body.password, undefined);
      assert.equal(body.user_metadata.rigr_vendor_email_login, false);
      authUser = { ...body, id: vendorId };
      return json({ id: vendorId, email: body.email });
    }
    if (pathname === `/auth/v1/admin/users/${vendorId}` && method === 'GET') {
      return json({ id: vendorId, email: authUser.email });
    }
    if (pathname === `/auth/v1/admin/users/${vendorId}` && method === 'DELETE') {
      authUser = undefined;
      profile = undefined;
      return json({});
    }
    if (pathname === '/rest/v1/profiles' && method === 'GET') {
      if (new URL(input).searchParams.has('mobile')) return json(duplicateMobile ? { id: vendorId } : null);
      if (new URL(input).searchParams.get('id') === `eq.${vendorId}`) return json(profile || null);
      return json([{ id: staffId, role, status: 'approved' }]);
    }
    if (pathname === '/rest/v1/kyc_documents') return json(documents);
    if (pathname.startsWith('/storage/v1/object/')) {
      if (unreadable) return json({ message: 'Missing file' }, 404);
      if (invalidFile) return new Response('This is not a document');
      if (oversizedPath && pathname.endsWith(oversizedPath)) return new Response(Buffer.alloc(1024 * 1024 + 1));
      if (limitSizedFile) {
        const bytes = Buffer.alloc(1024 * 1024);
        bytes.write('%PDF-1.7');
        return new Response(bytes);
      }
      return new Response(Buffer.from('%PDF-1.7\nTest document'));
    }
    if (pathname === '/rest/v1/profiles' && method === 'POST') {
      if (profileFailure) return json({ code: '23505' }, 409);
      assert.equal(body.status, 'draft');
      assert.equal(body.role, 'vendor');
      assert.equal(body.id, authUser.id);
      assert.equal(Object.hasOwn(body, 'password'), false);
      profile = body;
      return new Response(null, { status: 201 });
    }
    if (pathname === '/rest/v1/alias_pool' && method === 'PATCH') {
      assert.equal(body.taken_by, profile.id);
      assert.equal(new URL(input).searchParams.get('status'), 'eq.free');
      return json(aliasTaken ? [] : [{ id: aliasId }]);
    }
    if (pathname === '/rest/v1/profiles' && method === 'PATCH') {
      profile = { ...profile, ...body };
      return json([profile]);
    }
    if (pathname === '/rest/v1/audit_log') return new Response(null, { status: 201 });
    throw new Error(`Unexpected mock request: ${method} ${pathname}`);
  });

  for (const staffRole of ['admin', 'super_admin']) {
    role = staffRole;
    registration.email = staffRole === 'admin' ? 'vendor@example.com' : '';
    const gstBase = '07AAAPA1234A1Z';
    const storedGstin = staffRole === 'admin' ? gstBase + gstChecksum(gstBase + '0') : '';
    const result = await submit({ parsed: staffRole === 'super_admin', payload: { ...registration, gstin: storedGstin } });
    assert.equal(result.status, 200);
    assert.equal(profile.gstin || '', storedGstin);
    assert.equal(result.output.id, vendorId);
    assert.equal(profile.status, 'draft');
    const complete = (hasGstCertificate) => submit({ payload: { action: 'complete', vendorId, hasGstCertificate } });
    documents = [];
    assert.equal((await complete()).status, 400);
    assert.equal(profile.status, 'draft');
    documents = ['pan', 'cheque'].map(kind => ({ kind, path: `${vendorId}/${kind}.pdf` }));
    assert.equal((await complete()).status, 400, 'address proof is required without a certificate, even when GSTIN is stored');
    documents.push({ kind: 'address', path: `${vendorId}/address.pdf` });
    unreadable = true;
    assert.equal((await complete()).status, 400, 'stored document records require actual readable files');
    unreadable = false;
    invalidFile = true;
    assert.equal((await complete()).status, 400, 'unsupported file contents cannot activate an account');
    invalidFile = false;
    oversizedPath = '/pan.pdf';
    const oversized = await complete();
    assert.equal(oversized.status, 400, 'a file one byte above 1 MB cannot activate an account');
    assert.match(oversized.output.error, /1 MB/);
    oversizedPath = null;
    profile.created_by = vendorId;
    assert.equal((await complete()).status, 403, 'staff cannot complete another creator’s draft');
    profile.created_by = staffId;
    assert.match((await complete(true)).output.error, /required gst document/, 'switch on requires a certificate even when address proof is attached');
    if (staffRole === 'super_admin') {
      documents.push({ kind: 'gst', path: `${vendorId}/gst.pdf` });
      oversizedPath = '/address.pdf';
      assert.equal((await complete()).status, 400, 'optional address proof still has a 1 MB limit');
      oversizedPath = null;
      documents = documents.filter(doc => doc.kind !== 'address');
      assert.match((await complete(false)).output.error, /required address document/, 'switch off requires address proof');
    }
    limitSizedFile = true;
    assert.equal((await complete(staffRole === 'super_admin')).status, 200, 'exactly 1 MB is allowed for GSTIN with address proof or a certificate without GSTIN');
    limitSizedFile = false;
    assert.equal(profile.status, 'approved');
    assert.equal((await complete()).status, 200, 'completion can be retried');
    assert.equal(profile.alias_id, aliasId);
    assert.equal(profile.mobile, '919876543210');
    assert.equal(profile.email, registration.email || null);
    assert.equal(authUser.password, undefined);
    assert.equal((await submit()).status, 409);
    authUser = undefined;
    profile = undefined;
  }
  role = 'vendor';
  assert.equal((await submit()).status, 403);
  role = 'admin';
  assert.equal((await submit({ aal: 'aal1' })).status, 403);
  deadline = '2000-01-01T00:00:00Z';
  assert.equal((await submit()).status, 403);
  assert.equal(authUser, undefined);
  deadline = '2099-01-01T00:00:00Z';
  aliasTaken = true;
  assert.equal((await submit()).status, 409);
  assert.equal(authUser, undefined);
  assert.equal(profile, undefined);
  aliasTaken = false;
  profileFailure = true;
  const conflict = await submit();
  assert.equal(conflict.status, 409);
  assert.match(conflict.output.error, /already uses/);
  assert.equal(authUser, undefined, 'failed profile creation rolls back only the newly-created Auth user');
  profileFailure = false;
  duplicateMobile = true;
  assert.equal((await submit()).status, 409);
  assert.equal(authUser, undefined, 'duplicate mobile is rejected before creating an Auth account');
});
