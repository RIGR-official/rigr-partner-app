import { applicantDeclarationContext } from '../shared/applicantIdentity.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { POST } from '../server/routes/verify-kyc.js';
import { gstChecksum } from '../src/lib/validate.js';
import { kycExtractionVersion } from '../server/_kycExtraction.js';
import { registrationSnapshot } from '../server/_vendorVerification.js';

test('vendor verification records one correction and routes the same application to staff on retry', async t => {
  const { PGlite } = await import(process.env.RIGR_PGLITE_MODULE ? pathToFileURL(process.env.RIGR_PGLITE_MODULE).href : '@electric-sql/pglite');
  const db = new PGlite();
  try {
    await db.exec(`create schema auth;
      create schema storage;
      create table storage.objects(bucket_id text, name text primary key, metadata jsonb);
      create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.is_staff(text[]) returns boolean language sql as $$ select false $$;
      create table profiles (
        id uuid primary key default gen_random_uuid(), role text default 'owner', status text default 'draft',
        business_name text default 'Business', mobile text, contact_mobile text, alias_id uuid default gen_random_uuid(),
        email text, pan text, gstin text, reject_reason text, rejection_source text, reviewed_by uuid, reviewed_at timestamptz,
        created_by uuid, registration_attempts integer default 0 not null
      );
      create table kyc_documents (id uuid primary key default gen_random_uuid(), owner_id uuid, kind text, path text);
      create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid, kind text, ref_id uuid, text text);
      create function public.submit_owner_for_review() returns void language sql as $$ select $$;
      revoke all on function public.submit_owner_for_review() from public;
      grant execute on function public.submit_owner_for_review() to authenticated;`);
    for (const filename of ['20261212095500_vendor_ai_review.sql', '20261222130000_vendor_verification_workflow.sql', '20261222130000_vendor_verification_workflow.sql', '20261222131000_require_vendor_document_checks.sql', '20261222131000_require_vendor_document_checks.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), 'utf8'));
    }
    const draft = async (mobile, gst = true) => {
      const { rows: [profile] } = await db.query('insert into profiles(mobile,pan,gstin) values ($1,$2,$3) returning *',
        [mobile, `PAN-${mobile}`, gst ? `GST-${mobile}` : null]);
      const { rows: docs } = await db.query(`insert into kyc_documents (owner_id,kind,path)
        select $1::uuid, kind, $1::uuid::text || '/' || kind from unnest($2::text[]) kind returning *`,
      [profile.id, ['pan', 'cheque', gst ? 'gst' : 'address']]);
      return { profile, docs, snapshot: registrationSnapshot(profile, docs) };
    };
    const submit = async ({ profile, snapshot }, decision, reason = null) => (await db.query(
      'select submit_vendor_verification($1, $2, $3, $4, $5, 2) as result', [profile.id, snapshot, decision, { flow: profile.gstin ? 'gst' : 'non_gst' }, reason]
    )).rows[0].result;
    const first = await draft('919100000001');
    const reason = 'Replace the bank proof with the correct document.';
    assert.equal((await submit(first, 'retry')).mode, 'retry');
    assert.equal((await db.query('select count(*)::integer as n from vendor_review_attempts')).rows[0].n, 0);
    await db.query('update vendor_verification_retries set retry_at = now() where owner_id = $1', [first.profile.id]);
    assert.equal((await db.query('select * from claim_vendor_verification_retries(2)')).rows.length, 1);
    assert.equal((await db.query('select * from claim_vendor_verification_retries(2)')).rows.length, 0);
    const correction = await submit(first, 'correction', reason);
    assert.equal(correction.mode, 'correction');
    assert.ok(correction.notification_id);
    assert.equal((await submit(first, 'correction', reason)).mode, 'changed');
    assert.equal((await db.query('select count(*)::integer as n from notifications')).rows[0].n, 1);
    const { rows: [saved] } = await db.query('select * from profiles where id = $1', [first.profile.id]);
    assert.equal(saved.status, 'rejected');
    assert.equal(saved.reject_reason, reason);
    const { rows: [replaced] } = await db.query("update kyc_documents set path = path || '-replacement' where owner_id = $1 and kind = 'cheque' returning *", [saved.id]);
    const corrected = { profile: saved, snapshot: registrationSnapshot(saved, first.docs.map(doc => doc.id === replaced.id ? replaced : doc)) };
    assert.equal((await submit(corrected, 'eligible')).mode, 'manual');
    const attempts = (await db.query('select verification_report from vendor_review_attempts where owner_id = $1 order by submitted_at', [saved.id])).rows;
    assert.equal(attempts.length, 2);
    assert.equal(attempts[1].verification_report.previous_issue, reason);
    assert.equal((await db.query('select status from profiles where id = $1', [saved.id])).rows[0].status, 'pending');
    assert.equal((await db.query('select count(*)::integer as n from vendor_verification_retries')).rows[0].n, 0);

    assert.equal((await submit(await draft('919100000002', false), 'eligible')).mode, 'manual');
    assert.equal((await submit(await draft('919100000003'), 'eligible')).mode, 'manual');
    const authorized = await draft('919100000004');
    await db.query("insert into vendor_authority_evidence values ($1, $2, now() + interval '1 hour')", [authorized.profile.id, authorized.snapshot]);
    assert.equal((await submit(authorized, 'eligible')).mode, 'approved');
    assert.equal((await db.query("select has_function_privilege('authenticated', 'submit_vendor_verification(uuid,jsonb,text,jsonb,text,integer)', 'execute') as allowed")).rows[0].allowed, false);
    assert.equal((await db.query("select has_function_privilege('authenticated', 'submit_owner_for_review()', 'execute') as allowed")).rows[0].allowed, false);

    const nonGst = await draft('919100000005', false);
    const wrongDocument = async (profile, snapshot) => (await db.query(
      'select record_vendor_document_correction($1,$2,$3,$4) as result',
      [profile.id, snapshot, { flow: 'non_gst' }, 'The PAN card upload looks like a bank document.']
    )).rows[0].result;
    assert.ok((await wrongDocument(nonGst.profile, nonGst.snapshot)).notification_id);
    const { rows: [needsCorrection] } = await db.query('select * from profiles where id = $1', [nonGst.profile.id]);
    assert.equal(needsCorrection.status, 'rejected');
    const correctedSnapshot = registrationSnapshot(needsCorrection, nonGst.docs);
    const sameMistake = await wrongDocument(needsCorrection, correctedSnapshot);
    assert.equal(sameMistake.mode, 'correction');
    assert.equal(sameMistake.notification_id, null);
    assert.equal((await db.query('select count(*)::integer n from vendor_review_attempts where owner_id = $1', [needsCorrection.id])).rows[0].n, 1);
    assert.equal((await submit({ profile: needsCorrection, snapshot: correctedSnapshot }, 'manual')).mode, 'manual');
    assert.equal((await db.query("select has_function_privilege('authenticated', 'record_vendor_document_correction(uuid,jsonb,jsonb,text)', 'execute') as allowed")).rows[0].allowed, false);

    const finalMigration = await readFile(new URL('../supabase/migrations/20261222132000_vendor_registration_final_decision.sql', import.meta.url), 'utf8');
    await db.exec(finalMigration);
    await db.exec(finalMigration);
    await db.exec("insert into storage.objects select 'owner-docs', path, '{\"size\":1024}'::jsonb from kyc_documents");
    const markFilesPresent = ownerId => db.query("insert into storage.objects select 'owner-docs', path, '{\"size\":1024}'::jsonb from kyc_documents where owner_id = $1 on conflict do nothing", [ownerId]);
    const decide = async (profile, snapshot, decision, reasons = [], gstin = null, report = {}) => (await db.query(
      'select decide_vendor_registration($1,$2,$3,$4,$5,$6) as result', [profile.id, snapshot, decision, report, reasons, gstin]
    )).rows[0].result;

    const clean = await draft('919100000006', false);
    await markFilesPresent(clean.profile.id);
    assert.equal((await decide(clean.profile, clean.snapshot, 'approve')).mode, 'approved');

    const certificateOnly = await draft('919100000007', false);
    const inferred = '07AAAPR5055K1Z0';
    const { rows: [edited] } = await db.query('update profiles set pan=$2 where id=$1 returning *', [certificateOnly.profile.id, 'AAAPR5055K']);
    const { rows: [certificate] } = await db.query("update kyc_documents set kind='gst' where owner_id=$1 and kind='address' returning *", [edited.id]);
    await markFilesPresent(edited.id);
    const gstSnapshot = registrationSnapshot(edited, certificateOnly.docs.map(doc => doc.id === certificate.id ? certificate : doc));
    assert.equal((await decide(edited, gstSnapshot, 'approve', [], inferred)).mode, 'approved');
    assert.equal((await db.query('select gstin from profiles where id=$1', [edited.id])).rows[0].gstin, inferred);

    const wrong = await draft('919100000008', false);
    await markFilesPresent(wrong.profile.id);
    const reasons = ['The PAN differs.', 'The bank proof is unreadable.'];
    const finalRejection = await decide(wrong.profile, wrong.snapshot, 'reject', reasons);
    assert.equal(finalRejection.mode, 'rejected');
    assert.deepEqual(finalRejection.reasons, reasons);
    const { rows: [rejected] } = await db.query('select * from profiles where id=$1', [wrong.profile.id]);
    const sameDocs = registrationSnapshot(rejected, wrong.docs);
    assert.equal((await decide(rejected, sameDocs, 'approve')).mode, 'changed');
    assert.equal((await decide(rejected, sameDocs, 'manual')).mode, 'unchanged');
    const { rows: [replacement] } = await db.query("update kyc_documents set path=path || '-new' where owner_id=$1 and kind='cheque' returning *", [rejected.id]);
    const replacementSnapshot = registrationSnapshot(rejected, wrong.docs.map(doc => doc.id === replacement.id ? replacement : doc));
    await db.query("insert into storage.objects values('owner-docs',$1,'{\"size\":1048577}')", [replacement.path]);
    assert.equal((await decide(rejected, replacementSnapshot, 'manual')).mode, 'invalid_file_size');
    await db.query("update storage.objects set metadata='{\"size\":1024}' where name=$1", [replacement.path]);
    assert.equal((await decide(rejected, replacementSnapshot, 'manual')).mode, 'manual');
    assert.equal((await db.query('select status from profiles where id=$1', [rejected.id])).rows[0].status, 'pending');
    assert.equal((await db.query("select has_function_privilege('authenticated','decide_vendor_registration(uuid,jsonb,text,jsonb,text[],text)','execute') as allowed")).rows[0].allowed, false);

    await db.exec(await readFile(new URL('../supabase/migrations/20261222133000_vendor_business_kyc.sql', import.meta.url), 'utf8'));
    const newCompany = await draft('919100000009');
    const companyPan = 'AAACR5055K';
    const companyGst = `07${companyPan}1Z0`;
    const { rows: [company] } = await db.query(`update profiles set business_type='company', representative_role='principal',
      representative_name='Example Director', pan=$2, gstin=null where id=$1 returning *`, [newCompany.profile.id, companyPan]);
    assert.equal((await decide(company, registrationSnapshot(company, newCompany.docs), 'manual', [], companyGst)).mode, 'incomplete');
    const { rows: [proof] } = await db.query("insert into kyc_documents(owner_id,kind,path) values($1,'authority',$2) returning *",
      [company.id, `${company.id}/authorization.pdf`]);
    const companyDocs = [...newCompany.docs, proof];
    await markFilesPresent(company.id);
    const companySnapshot = registrationSnapshot(company, companyDocs);
    assert.equal((await decide(company, companySnapshot, 'approve', [], companyGst)).mode, 'changed');
    const { rows: [editedCompany] } = await db.query("update profiles set representative_name='New Director' where id=$1 returning *", [company.id]);
    assert.equal((await decide(company, companySnapshot, 'manual', [], companyGst)).mode, 'changed');
    assert.equal((await decide(editedCompany, registrationSnapshot(editedCompany, companyDocs), 'manual', [], companyGst)).mode, 'manual');
    assert.deepEqual((await db.query('select status,gstin from profiles where id=$1', [company.id])).rows[0], { status: 'pending', gstin: companyGst });
    await db.query('delete from kyc_documents where id=$1', [proof.id]);
    await assert.rejects(db.query("update profiles set status='approved' where id=$1", [company.id]), /Signing authority proof is required/);

    const proprietor = async (mobile, holderPan) => {
      const fixture = await draft(mobile);
      const holderGst = `07${holderPan}1Z0`;
      const { rows: [profile] } = await db.query(`update profiles set business_type='proprietor', representative_role='principal',
        representative_name='Test Owner', pan=$2, gstin=$3 where id=$1 returning *`, [fixture.profile.id, holderPan, holderGst]);
      await markFilesPresent(profile.id);
      return {profile, docs: fixture.docs, gstin: holderGst, snapshot: registrationSnapshot(profile, fixture.docs)};
    };
    const legacy = await proprietor('919100000010', 'AAAPR5056K');
    const legacyReasons = [
      'The holder name on the PAN card is unreadable, missing or uncertain.',
      'The GST certificate address differs from the GST registry address.',
      'The bank account holder name differs from the PAN holder and business names.',
    ];
    assert.equal((await decide(legacy.profile, legacy.snapshot, 'reject', legacyReasons)).mode, 'rejected');
    const { rows: [legacyRejected] } = await db.query('select * from profiles where id=$1', [legacy.profile.id]);
    const legacySnapshot = registrationSnapshot(legacyRejected, legacy.docs);

    await db.exec(await readFile(new URL('../supabase/migrations/20261222134000_vendor_document_evidence_review.sql', import.meta.url), 'utf8'));
    const report = { reviewReason: 'document_evidence', checks: {
      gst: 'active', pan_document: 'staff_review_required', gst_address: 'staff_review_required',
    } };
    assert.equal((await decide(legacyRejected, legacySnapshot, 'manual', [], legacy.gstin, report)).mode, 'unchanged');
    assert.equal((await decide(legacyRejected, legacySnapshot, 'approve', [], legacy.gstin, { ...report, recheckedRejection: true })).mode, 'changed');
    assert.equal((await decide(legacyRejected, legacySnapshot, 'manual', [], companyGst, { ...report, recheckedRejection: true })).mode, 'changed');
    assert.equal((await decide(legacyRejected, legacySnapshot, 'manual', [], legacy.gstin, { ...report, recheckedRejection: true })).mode, 'manual');
    assert.equal((await db.query('select status from profiles where id=$1', [legacy.profile.id])).rows[0].status, 'pending');

    const fresh = await proprietor('919100000011', 'AAAPR5057K');
    assert.equal((await decide(fresh.profile, fresh.snapshot, 'manual', [], fresh.gstin)).mode, 'unavailable');
    assert.equal((await decide(fresh.profile, fresh.snapshot, 'approve', [], fresh.gstin, report)).mode, 'changed');
    assert.equal((await decide(fresh.profile, fresh.snapshot, 'manual', [], fresh.gstin, report)).mode, 'manual');
    assert.equal((await db.query('select status from profiles where id=$1', [fresh.profile.id])).rows[0].status, 'pending');

    const staleBank = await proprietor('919100000012', 'AAAPR5058K');
    assert.equal((await decide(staleBank.profile, staleBank.snapshot, 'reject', [
      'The bank proof has a missing or invalid account number or IFSC.',
      'Required details on the bank proof are unreadable or missing.',
    ])).mode, 'rejected');
    const { rows: [bankRejected] } = await db.query('select * from profiles where id=$1', [staleBank.profile.id]);
    const bankSnapshot = registrationSnapshot(bankRejected, staleBank.docs);
    await db.exec(await readFile(new URL('../supabase/migrations/20261222135000_vendor_bank_extraction_recheck.sql', import.meta.url), 'utf8'));
    const bankRecheck = { recheckedBankExtraction: true, checks: { gst: 'active', cheque_document: 'readable' } };
    assert.equal((await decide(bankRejected, bankSnapshot, 'manual', [], staleBank.gstin, {
      ...bankRecheck, checks: { ...bankRecheck.checks, cheque_document: 'failed' },
    })).mode, 'unchanged');
    assert.equal((await decide(bankRejected, bankSnapshot, 'approve', [], staleBank.gstin, bankRecheck)).mode, 'changed');
    assert.equal((await decide(bankRejected, bankSnapshot, 'manual', [], companyGst, bankRecheck)).mode, 'changed');
    assert.equal((await decide(bankRejected, bankSnapshot, 'manual', [], staleBank.gstin, bankRecheck)).mode, 'manual');
    assert.equal((await db.query('select status from profiles where id=$1', [staleBank.profile.id])).rows[0].status, 'pending');
    await db.exec(await readFile(new URL('../supabase/migrations/20261219140000_kyc_document_extraction.sql', import.meta.url), 'utf8'));
    const migration = await readFile(new URL('../supabase/migrations/20261222140000_vendor_name_review.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    // Exercise the HTTP handler, real comparison rules, and real decision RPC together.
    // Only the Supabase transport and external registry are simulated.
    await t.test('R3 A24 A25 A30 A32 API to SQL and stale extraction guard', async t => {
      const item = await proprietor('919100000044','AAAPR5071K');
      const { id, pan } = item.profile;
      const gstin = item.gstin.slice(0,14) + gstChecksum(item.gstin);
      await db.query('update profiles set gstin=null where id=$1',[id]);
      const fields = {
        pan: { document_type: 'pan', pan, holder_name: 'Owner Test' },
        gst: { document_type: 'gst', gstin, address: '12 Test Road' },
        cheque: { document_type: 'bank', holder_name: 'Business SOL PROP Test Owner', account_number: '0011223344', ifsc: 'TEST0001234' },
      };
      for (const doc of item.docs) {
        const insert = path => db.query('insert into kyc_document_extractions(document_id,owner_id,source_path,content_hash,model,extracted,checks) values($1,$2,$3,$4,$5,$6,$7)',
          [doc.id, id, path, 'fixture', kycExtractionVersion(doc.kind),
            { ...fields[doc.kind], readable: true, visual_issues: [], uncertain_fields: [] }, {}]);
        await assert.rejects(insert(doc.path + '-stale'),/Document changed/);
        await insert(doc.path);
      }
      Object.assign(process.env, { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fake',
        GSTINAPI_KEY: 'fixture', KYC_PAN_REREAD: 'false', KYC_NAME_ROUTING: 'true' });
      let lookups = 0, commits = 0;
      t.mock.method(globalThis, 'fetch', async (url, options) => {
        const { pathname, hostname, searchParams } = new URL(url);
        if (pathname === '/auth/v1/user') return Response.json({ id });
        if (pathname.endsWith('/rigr_session_deadline')) return Response.json('2099-01-01T00:00:00Z');
        if (pathname.endsWith('/profiles')) return Response.json((await db.query('select * from profiles where id=$1',[id])).rows);
        if (pathname.endsWith('/kyc_documents')) return Response.json(item.docs);
        if (pathname.endsWith('/kyc_document_extractions')) return Response.json((await db.query('select * from kyc_document_extractions where owner_id=$1',[id])).rows);
        if (pathname.endsWith('/vendor_gst_prechecks')) {
          if (options.method === 'GET') {
            assert.match(searchParams.get('expires_at'),/^gt[.]/);
            return Response.json([{ result: { status: 'active' } }]);
          }
          return Response.json([]);
        }
        if (hostname === 'www.gstinapi.in') {
          lookups++;
          return Response.json({ success: true, data: { gstin, legal_name: 'Test Owner', trade_name: 'Business', status: 'Active', address: '12 Test Road' } });
        }
        if (pathname.endsWith('/decide_vendor_registration')) {
          commits++;
          const body = JSON.parse(options.body);
          assert.equal(body.p_owner,id);
          assert.deepEqual(body.p_report.reasonCodes,commits===1?['APPLICANT_MISMATCH']:['RESUBMISSION']);
          return Response.json(await decide(item.profile, body.p_snapshot, body.p_decision, body.p_reasons, body.p_gstin, body.p_report));
        }
        throw new Error('Unexpected request to ' + pathname);
      });
      const claims = Buffer.from(JSON.stringify({ sub: id, session_id: id })).toString('base64url');
      const call = () => POST(new Request('https://fixture.invalid/api/verify-kyc', { method:'POST',
        headers: { authorization: 'Bearer e30.' + claims + '.signature' }, body: JSON.stringify({ decision: 'approve' }) }));
      const firstResult=await (await call()).json();
      assert.equal(firstResult.rejected,true);
      assert.match(firstResult.reason,/PAN name/);
      const panDoc=item.docs.find(d=>d.kind==='pan');
      panDoc.path+='-corrected';
      await db.query('update kyc_documents set path=$2 where id=$1',[panDoc.id,panDoc.path]);
      await markFilesPresent(id);
      await db.query('update kyc_document_extractions set source_path=$2 where document_id=$1',[panDoc.id,panDoc.path]);
      assert.equal((await (await call()).json()).pending, true);
      assert.equal(lookups, 0, 'local rejection and staff resubmission never call GST');
      assert.equal(commits, 2);
      assert.deepEqual((await db.query('select status,gstin from profiles where id=$1',[id])).rows[0], { status: 'pending', gstin });
      assert.equal((await db.query('select * from notifications where user_id=$1',[id])).rows.length, 1);
    });
    await db.exec(await readFile(new URL('../supabase/migrations/20261222141000_bank_account_uncertainty_review.sql', import.meta.url), 'utf8'));
    const uncertainBank = await proprietor('919100000055','AAAPR5085K');
    const accountReport = { schemaVersion: 2, reviewReason: 'document_evidence',
      reasonCodes: ['BANK_ACCOUNT_UNCERTAIN'], checks: { gst: 'active', cheque_document: 'staff_review_required' } };
    assert.equal((await decide(uncertainBank.profile,uncertainBank.snapshot,'approve',[],uncertainBank.gstin,accountReport)).mode,'changed');
    assert.equal((await decide(uncertainBank.profile,uncertainBank.snapshot,'manual',[],uncertainBank.gstin,accountReport)).mode,'manual');
    await db.exec(await readFile(new URL('../supabase/migrations/20261222143000_gst_registry_without_address_gate.sql', import.meta.url), 'utf8'));
    const addressOnly = await proprietor('919100000056','AAAPR5086K');
    const held = { schemaVersion: 2, reviewReason: 'document_evidence', reasonCodes: ['ADDRESS_REVIEW'],
      checks: { gst: 'active', gst_address: 'staff_review_required' } };
    assert.equal((await decide(addressOnly.profile,addressOnly.snapshot,'manual',[],addressOnly.gstin,held)).mode,'manual');
    const pendingAddress = {...addressOnly.profile,status:'pending'};
    const pendingSnapshot = registrationSnapshot(pendingAddress,addressOnly.docs);
    const addressAttempt = (await db.query('select id from vendor_review_attempts where owner_id=$1',[pendingAddress.id])).rows[0].id;
    const verified = { schemaVersion:2, policyVersion:'names-v3-gst-registry', recheckedAddressAttempt:addressAttempt, reasonCodes:[],
      checks: { gst:'active',gst_address:'not_required',pan_document:'readable',gst_document:'readable',cheque_document:'readable' } };
    assert.equal((await decide(pendingAddress,pendingSnapshot,'approve',[],addressOnly.gstin,{})).mode,'pending');
    assert.equal((await decide(pendingAddress,pendingSnapshot,'approve',[],addressOnly.gstin,{...verified,recheckedAddressAttempt:pendingAddress.id})).mode,'pending');
    assert.equal((await decide(pendingAddress,pendingSnapshot,'approve',[],addressOnly.gstin,verified)).mode,'approved');
    assert.equal((await decide(pendingAddress,pendingSnapshot,'approve',[],addressOnly.gstin,verified)).mode,'approved');
    assert.equal((await db.query("select * from notifications where user_id=$1 and kind='registration_approved'",[pendingAddress.id])).rows.length,1);
    const nameReport = { schemaVersion: 2, reviewReason: 'document_evidence', checks: { gst: 'active' }, reasonCodes: ['PAN_NAME_CONFLICT'] };
    const case1 = await proprietor('919100000013', 'AAAPR5059K');
    assert.equal((await decide(case1.profile, case1.snapshot, 'approve', [], case1.gstin, nameReport)).mode, 'changed');
    const race = await Promise.all([1, 2].map(() => decide(case1.profile, case1.snapshot, 'manual', [], case1.gstin, nameReport)));
    assert.deepEqual(race.map(r => r.mode).sort(), ['manual','pending'], 'A30 concurrent decisions');
    assert.equal((await db.query('select * from vendor_review_attempts where owner_id=$1',[case1.profile.id])).rows.length, 1);
    assert.equal((await db.query('select * from notifications where user_id=$1',[case1.profile.id])).rows.length, 0);
    const pair = ['The applicant name differs from the proprietor’s PAN name.', 'The PAN holder name differs from the GST legal name.'];
    for (const [index, errors] of [pair, [...pair, legacyReasons[2]], [...pair,'Independent issue.'], ['Unrecognized reason.']].entries()) {
      const item = await proprietor('91910000002' + index, 'AAAPR506' + index + 'K');
      await decide(item.profile, item.snapshot, 'reject', errors);
      const saved = { ...item.profile, status: 'rejected' };
      const snapshot = registrationSnapshot(saved, item.docs);
      assert.equal((await decide(saved, snapshot, 'manual')).mode, 'unchanged');
      const request = () => decide(saved, snapshot, 'manual', [], null, { requestNameReview: true });
      assert.equal((await request()).mode, index < 2 ? 'manual' : 'unchanged', 'A27/A28 exact automated rejection only');
      if (index < 2) assert.equal((await request()).mode, 'pending');
    }
    const worker = await proprietor('919100000030', 'AAAPR5070K');
    await decide(worker.profile, worker.snapshot, 'retry');
    await db.query("update vendor_verification_retries set attempts=4,retry_at=now() where owner_id=$1",[worker.profile.id]);
    assert.equal((await decide(worker.profile, worker.snapshot, 'retry')).mode, 'exhausted');
    assert.equal((await db.query("select * from claim_vendor_verification_retries(10) where owner_id=$1",[worker.profile.id])).rows.length,0);
    const duplicate = await proprietor('919100000031', 'AAAPR5059K');
    assert.equal((await decide(duplicate.profile, duplicate.snapshot, 'manual', [], duplicate.gstin, nameReport)).mode, 'rejected', 'A14 duplicate');
    const owner = case1.profile.id;
    const attempt = (await db.query('select id from vendor_review_attempts where owner_id=$1',[owner])).rows[0].id;
    const finish = id => db.query("select finish_vendor_review($1,$2,false,'Review the original card')",[owner,id]);
    await assert.rejects(finish(attempt), /Staff access required/);
    await db.query("select set_config('test.uid',$1,false)",[worker.profile.id]);
    await db.exec('create or replace function public.is_staff(text[]) returns boolean language sql as $$ select true $$');
    const pending = (await db.query("select owner_id,id from vendor_review_attempts where verification_report->'reasonCodes' ? 'LEGACY_NAME_REVIEW' limit 1")).rows[0];
    await db.query("select finish_vendor_review($1,$2,true,'Originals checked')", [pending.owner_id,pending.id]);
    assert.equal((await db.query('select status from profiles where id=$1',[pending.owner_id])).rows[0].status,'approved');
    await assert.rejects(finish(owner), /Refresh the review/);
    await db.query("update profiles set representative_name='Other' where id=$1",[owner]);
    await assert.rejects(finish(attempt), /Application changed/);
    await db.query("update profiles set representative_name='Test Owner' where id=$1",[owner]);
    await finish(attempt);
    await assert.rejects(finish(attempt), /no longer pending/);
    assert.equal((await decide(case1.profile, { ...case1.snapshot, status: 'rejected' }, 'manual', [], null,
      { requestNameReview: true })).mode, 'unchanged', 'A28 staff correction is final for unchanged inputs');
    await db.exec(await readFile(new URL('../supabase/migrations/20261223110000_automatic_all_business_registration.sql', import.meta.url), 'utf8'));
    for (const [index,type] of ['proprietor','company','llp','partnership'].entries()) {
      for (const gst of [true,false]) {
        const item=await draft('9192000000'+index+(gst?'1':'2'),gst);
        const pan=(type==='proprietor'?'AAAPR':type==='company'?'AAACR':'AAAFR')+'50'+index+(gst?'1':'2')+'K';
        const {rows:[profile]}=await db.query("update profiles set business_type=$2,representative_role='principal',representative_name='Named Applicant',pan=$3,gstin=$4 where id=$1 returning *",[item.profile.id,type,pan,gst?'07'+pan+'1Z0':null]);
        if(type!=='proprietor') await db.query("insert into kyc_documents(owner_id,kind,path) values($1,'authority',$2)",[profile.id,profile.id+'/authority']);
        const {rows:documents}=await db.query('select * from kyc_documents where owner_id=$1',[profile.id]);
        await markFilesPresent(profile.id);
        const snapshot=registrationSnapshot(profile,documents);
        const report={policyVersion:'automatic-all-business-v1',automaticDecision:true,reasonCodes:[],checks:{gst:'active',pan_document:'readable',gst_document:'readable',cheque_document:'readable',address_document:'readable',authority_document:'readable',representative:type==='proprietor'?'proprietor_name_check':'authority_confirmed'}};
        if(type!=='proprietor') assert.equal((await decide(profile,snapshot,'approve',[],profile.gstin,{...report,checks:{...report.checks,representative:'failed'}})).mode,'changed');
        assert.equal((await decide(profile,snapshot,'manual',[],profile.gstin,report)).mode,'unavailable');
        assert.equal((await decide(profile,snapshot,'approve',[],profile.gstin,report)).mode,'approved');
      }
    }
    await db.exec(await readFile(new URL('../supabase/migrations/20261223123000_pause_signing_authority_requirement.sql', import.meta.url), 'utf8'));
    for (const [index,type] of ['company','llp','partnership'].entries()) {
      const item=await draft('9193000000'+index+'1',false);
      const pan=(type==='company'?'AAACR':'AAAFR')+'51'+index+'1K';
      const {rows:[profile]}=await db.query("update profiles set business_type=$2,representative_role='principal',representative_name='Test Applicant',pan=$3 where id=$1 returning *",[item.profile.id,type,pan]);
      await markFilesPresent(profile.id);
      if(index===1) {
        await db.query("insert into kyc_documents(owner_id,kind,path) values($1,'authority',$2)",[profile.id,profile.id+'/historical-authority']);
        item.docs=(await db.query('select * from kyc_documents where owner_id=$1',[profile.id])).rows;
      }
      const report={policyVersion:'automatic-all-business-v1',automaticDecision:true,reasonCodes:[],checks:{pan_document:'readable',cheque_document:'readable',address_document:'readable',representative:'not_required'}};
      assert.equal((await decide(profile,registrationSnapshot(profile,item.docs),'approve',[],null,report)).mode,'approved');
      assert.equal((await db.query("select * from kyc_documents where owner_id=$1 and kind='authority'",[profile.id])).rows.length,index===1?1:0);
      if(index===0) {
        await db.exec('create or replace function public.is_staff(text[]) returns boolean language sql as $$ select false $$');
        await db.exec('grant select,update on profiles to authenticated');
        await db.exec('set role authenticated');
        await db.query("update profiles set representative_name='Changed Without Authority',business_type='proprietor' where id=$1",[profile.id]);
        await db.exec('reset role');
        const saved=(await db.query('select representative_name,business_type from profiles where id=$1',[profile.id])).rows[0];
        assert.deepEqual(saved,{representative_name:'Test Applicant',business_type:type},'profile edit guards remain enforced');
      }
    }
    await db.exec(await readFile(new URL('../supabase/migrations/20261223130000_retain_gst_precheck_cache.sql', import.meta.url), 'utf8'));
    const retained=await draft('919300000091',false);
    const {rows:[retainedProfile]}=await db.query("update profiles set business_type='proprietor',representative_role='principal',representative_name='Test Owner',pan='AAAPR5191K' where id=$1 returning *",[retained.profile.id]);
    await db.query("insert into vendor_gst_prechecks(owner_id,gstin,pan,result,expires_at) values($1,'07AAAPR5191K1Z0','AAAPR5191K',$2,now()+interval '24 hours')",[retainedProfile.id,{status:'active',legalName:'Test Owner'}]);
    await decide(retainedProfile,registrationSnapshot(retainedProfile,retained.docs),'reject',['Example correction.']);
    assert.equal((await db.query('select * from vendor_gst_prechecks where owner_id=$1',[retainedProfile.id])).rows.length,1,'final decisions retain the cached response');
    // Apply the new gate over the actual historical decision/review functions, not a stub.
    await db.exec("create function auth.role() returns text language sql as 'select ''service_role''::text'");
    await db.exec(await readFile(new URL('../supabase/migrations/20261226130000_applicant_identity_declaration.sql',import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261226140000_applicant_checkbox_only.sql',import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261226150000_gst_applicant_role_check.sql',import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261230120000_registration_document_size_limit.sql',import.meta.url),'utf8'));
    for(const [index,type] of ['company','llp','partnership'].entries())for(const gst of [true,false]){
      const item=await draft('919400000'+index+(gst?'11':'22'),gst);
      const pan='AAA'+(type==='company'?'C':'F')+'R'+(gst?'6':'7')+index+'55K',base='07'+pan+'1Z',gstin=gst?base+gstChecksum(base):null;
      const profile=(await db.query("update profiles set business_type=$2,representative_role='principal',representative_name='Test Applicant',pan=$3,gstin=$4 where id=$1 returning *",[item.profile.id,type,pan,gstin])).rows[0];
      await db.query("insert into kyc_documents(owner_id,kind,path) select $1::uuid,kind,$1::uuid::text||'/'||kind from unnest(array['personal_id'])kind",[profile.id]);
      const documents=(await db.query('select * from kyc_documents where owner_id=$1',[profile.id])).rows;
      await markFilesPresent(profile.id);const snapshot=registrationSnapshot(profile,documents);
      const report={policyVersion:'automatic-all-business-v1',applicantIdentityPolicy:'applicant-checkbox-v2',automaticDecision:true,reasonCodes:[],checks:{pan_document:'readable',cheque_document:'readable',gst_document:'readable',address_document:'readable',personal_id_document:'readable',representative:'self_declared',gst:'active'},...(gst?{gstApplicantPolicy:'gst-annexure-person-role-v1'}:{})};
      assert.equal((await decide(profile,snapshot,'approve',[],gstin,report)).mode,'incomplete');
      await db.query("select set_config('test.uid',$1,false)",[profile.id]);
      await db.query('select accept_registration_identity_declaration($1,$2)',['applicant-checkbox-v2',applicantDeclarationContext(profile,documents)]);
      if(gst){assert.equal((await decide(profile,snapshot,'approve',[],gstin,report)).mode,'incomplete','Missing GST role evidence blocks automatic approval');report.checks.gst_applicant_role='role_unconfirmed';assert.equal((await decide(profile,snapshot,'approve',[],gstin,report)).mode,'incomplete');report.checks.gst_applicant_role='listed_role_match';}
      if(index===0 && gst){
        const gstPath=documents.find(doc=>doc.kind==='gst').path;
        await db.query("update storage.objects set metadata = '{\"size\":5242881}' where name=$1",[gstPath]);
        assert.equal((await decide(profile,snapshot,'approve',[],gstin,report)).mode,'invalid_file_size');
        await db.query("update storage.objects set metadata = '{\"size\":5242880}' where name=$1",[gstPath]);
      }
      assert.equal((await decide(profile,snapshot,'approve',[],gstin,report)).mode,'approved',type+' '+gst);
    }
  } finally { await db.close(); }
});
