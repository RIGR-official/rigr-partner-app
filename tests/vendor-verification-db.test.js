import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { registrationSnapshot } from '../server/_vendorVerification.js';

test('vendor verification records one correction and routes the same application to staff on retry', { skip: !process.env.RIGR_PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.RIGR_PGLITE_MODULE).href);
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
  } finally { await db.close(); }
});
