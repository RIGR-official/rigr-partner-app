# Document verification mock mode

## Scope and service map

The real services remain the default. This mode replaces external document-service responses, not authentication, uploads, business rules or frontend decisions.

| Existing service | Provider integration |
| --- | --- |
| server/_kycExtraction.js | OpenAI primary reading, applicant/PAN/bank retries and paid orientation transport. Mock primary reading skips remote orientation and retries entirely; the shared paid transport also refuses calls while mock mode is active. |
| server/_storedKycExtraction.js | Real private storage download, signature/size checks, ownership checks, extraction quota, source/hash/version cache and persistence remain. Authorizes the QA account/database before simulation. |
| server/_gstVerification.js | Real GST input validation, followed by the real GSTINAPI implementation or synthetic registry provider. |
| server/_vendorVerification.js | Existing cross-document matching, GST ordering/cache, consent, duplicate checks, retries, rejection and staff-review workflow remain. A valid manual-review scenario injects a review disposition only after existing checks pass. |
| Database decision/staff functions | Existing SQL approvals remain; additional table triggers enforce permanent simulation quarantine across direct updates and approval functions. |

Machine ownership uploads do not currently call an extraction/registry API. Their upload/review behavior is unchanged. Current registration categories pan, gst, cheque, address and personal_id are supported. Legacy authority/declaration fixtures also exist; their paused requirements are not re-enabled. Address fixtures support electricity bill, rent agreement and MSME; applicant ID supports personal PAN or masked Aadhaar. Supabase storage, authentication, and OTP validation use the real QA services. The local QA launcher captures WhatsApp OTP delivery in its inbox. Translation and moderation are outside the document mock.

## Prepare an empty QA project

Restore the RIGR schema and its Storage access policies using a schema-only export or an already validated setup for the current branch. Keep production application rows, Auth users, and stored files out of QA. The schema-only export does not create bucket records or seed data.

In the **QA** SQL Editor, create these private buckets if they are missing:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('owner-docs', 'owner-docs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('machine-photos', 'machine-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
```

Verify both buckets are private and that the restored Storage policies permit the expected vendor uploads. Run [supabase/seed_nicknames.sql](../supabase/seed_nicknames.sql) in QA to populate username offers. Then use the migration and isolation marker steps below and start the local QA launcher. The normal Register flow creates a fresh synthetic Auth user and vendor profile when the QA code is verified.

## Safe setup

1. Use a disposable Supabase QA project, never the production project. Apply the existing registration migrations through the applicant identity and checkbox updates, then 20261226160000_document_verification_mock_safety.sql. Apply this safety migration to production too, with the isolation table EMPTY, before deploying this code: production account safety checks fail closed if the table is missing.
2. In the isolated QA project only, use SQL-owner credentials to provision this marker (replace both example values):

```sql
insert into public.document_verification_environment(singleton, environment_id, supabase_url)
values (true, 'qa-documents', 'https://YOUR-QA-PROJECT.supabase.co');
```

The service role can read this marker but cannot provision/change/delete it. Browser users cannot read or change it. Environment variables alone cannot authorize a database.

3. Create/sign in with ordinary QA vendor accounts using the existing authentication flow. Add their exact profile UUIDs to the server allowlist. Do not allowlist real users. Configure these server-only variables in your local .env; keep the existing QA Supabase keys:

```dotenv
APP_ENV=development
DOCUMENT_VERIFICATION_MOCK_ENABLED=true
DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID=qa-documents
DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL=https://YOUR-QA-PROJECT.supabase.co
DOCUMENT_VERIFICATION_MOCK_OWNER_IDS=YOUR-QA-PROFILE-UUID
DOCUMENT_VERIFICATION_MOCK_SCENARIO=success
DOCUMENT_VERIFICATION_MOCK_DOCUMENT_KIND=cheque
DOCUMENT_VERIFICATION_MOCK_IDENTITY_TYPE=pan
DOCUMENT_VERIFICATION_MOCK_ADDRESS_TYPE=electricity_bill
DOCUMENT_VERIFICATION_MOCK_DELAY_MS=800
DOCUMENT_VERIFICATION_MOCK_FAILURE_STAGE=extraction
```

SUPABASE_URL must exactly equal DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL; VITE_SUPABASE_URL must also agree when set. Multiple QA UUIDs are comma-separated. APP_ENV must explicitly be development, test or qa. Any production value in NODE_ENV, VERCEL_ENV or APP_ENV rejects mock startup, including optimized QA builds using NODE_ENV=production. Use a development/test QA runtime; build production with the flag false. No VITE_ mock switch exists. OPENAI_API_KEY and GSTINAPI_KEY are not needed for simulated document services. KYC_EXTRACTION_ENABLED can stay false in mock mode; production still honors it normally.

4. Run node scripts/document-mock-fixtures.mjs. It prints the temporary output folder and creates four business-type folders, each with registration.json and seven small, valid dummy PDFs. Choose a business type in the registration form and use the matching folder's registration.json values. The backend selects the fixture from the saved business type for extraction and GST. PAN, names, and GSTIN are still checked against that fixture. A business type change invalidates results cached for the old type. The PDFs are visibly labelled synthetic and under 1 MB. Ordinary OTP, alias, checkbox, upload and submission requirements still apply. Omit GSTIN and upload address proof to test non-GST. Use the same account for its correction/resubmission flow; reset the disposable database between independent repeated registrations because normal duplicate PAN/mobile checks still apply.
5. Restart npm run dev after changing scenario/configuration. The application shows an amber Testing mode banner from a read-only backend status endpoint. That endpoint returns only a boolean and cannot change configuration. Do not enable mock mode on the current project unless its QA isolation is confirmed.

## Run the full app locally with the QA OTP inbox

Create an ignored `.env.qa.local` in the worktree. Use keys from the same isolated QA project as the marker:

```dotenv
DOCUMENT_VERIFICATION_MOCK_ENABLED=true
DOCUMENT_VERIFICATION_MOCK_ENVIRONMENT_ID=qa-documents
DOCUMENT_VERIFICATION_MOCK_SUPABASE_URL=https://YOUR-QA-PROJECT.supabase.co
RIGR_QA_SUPABASE_ANON_KEY=YOUR-QA-PUBLISHABLE-KEY
RIGR_QA_SUPABASE_SERVICE_ROLE_KEY=YOUR-QA-SERVER-KEY
RIGR_QA_OTP_MOBILES=9000000095,9000000096
# Optional existing QA vendor UUIDs for password sign-in
DOCUMENT_VERIFICATION_MOCK_OWNER_IDS=
# Optional. Defaults to 5179.
RIGR_QA_PORT=5179
```

Run `node scripts/run-local-qa.mjs` from the worktree. The launcher verifies the QA marker and binds only to localhost. Open `http://127.0.0.1:5179/register` in a private browser window, enter one configured synthetic mobile number, and select **Send OTP**. Read the six-digit code at `http://127.0.0.1:5179/qa-otp-inbox` in a separate local tab. Verification uses the existing OTP routes and adds the verified synthetic vendor to the QA allowlist. Use `/qa-sign-in` for an existing synthetic vendor with a QA email and password.

The inbox keeps active codes in process memory and never sends a WhatsApp message. It clears a code after successful verification. Keep API keys and account passwords in ignored local files. To use a different local config file, set `RIGR_QA_CONFIG_FILE` to its path before starting the launcher.

To use paid providers against the same QA database, set `DOCUMENT_VERIFICATION_MOCK_ENABLED=false`, supply `RIGR_QA_OPENAI_API_KEY` and `RIGR_QA_GSTINAPI_KEY`, and restart. The OTP inbox remains local in both modes.

## Configuration and scenarios

All settings are server-owned, documented in .env.example. The flag accepts exactly true or false; missing/blank means disabled, malformed values throw. Missing isolation/account configuration throws. Scenario/fixture defaults are used only AFTER explicit mock authorization.

| Variable suffix (all prefixed DOCUMENT_VERIFICATION_MOCK_) | Values |
| --- | --- |
| ENABLED | false default; true explicit opt-in |
| ENVIRONMENT_ID / SUPABASE_URL / OWNER_IDS | Required isolated marker, exact URL and explicit QA UUID allowlist |
| SCENARIO | success, invalid_document, name_mismatch, missing_fields, api_timeout, extraction_failure, manual_review |
| DOCUMENT_KIND | pan, gst, cheque, address, personal_id; legacy authority/declaration also supported |
| IDENTITY_TYPE | pan or aadhaar |
| ADDRESS_TYPE | electricity_bill, rent_agreement or msme |
| DELAY_MS | Integer 0–10000 per provider operation; cache hits do not incur provider delay |
| FAILURE_STAGE | extraction default; registry with DOCUMENT_KIND=gst to test a registry timeout after local checks pass |

Success provides internally consistent synthetic values and still runs real policy. Invalid document, name mismatch and missing fields alter only the selected upload category. Target an active/required category in the chosen flow. API timeout and extraction failure use retryable existing error contracts. For a GST registry timeout, select api_timeout, DOCUMENT_KIND=gst and FAILURE_STAGE=registry: local extraction passes, registry reports unavailable, and the existing retry outcome is used. Extraction failure cannot target the registry. Manual review uses valid evidence and requests staff review after checks pass. Corrected applications still follow the existing staff-review policy; the scenario does not reset registration history or bypass missing consent/uploads. This simulates workflow behavior, not OCR accuracy or document authenticity.

## Audit and production protection

- Every synthetic extraction, GST result and decision report contains verification_provenance with simulated=true, provider/version, environment and scenario/fixture settings. Extracted model/cache versions are segregated from real results and from other scenarios. JSONB key ordering does not defeat cache matching.
- Logs use document_verification_simulated with operation and provenance, never document bytes, extracted personal fields or secrets. Retryable simulated failures log before throwing. Error-only attempts still quarantine the account before provider work.
- authorize_document_simulation atomically verifies the database marker and permanently marks the QA account before simulation. Simulation records cannot be written to an unprovisioned database. Deleting/replacing documents, disabling mocks or deleting cached/attempt rows cannot remove quarantine. The service role cannot clear it.
- The profile activation trigger rejects approval for quarantined IDs outside their marked QA environment, including privileged/direct/staff updates. Removing/changing the marker downgrades affected test approvals to pending. Production backend authentication, OTP sign-in and password sign-in additionally refuse quarantined accounts even if mock mode is disabled or a QA marker was mistakenly retained.
- Do not copy QA databases, marker rows, users or simulation data into production. Database-owner operations can defeat database protections; deployment separation and SQL-owner credentials remain an operational trust boundary. A production database must never contain an isolation marker. Use fresh accounts and real documents for real verification.
- Mock mode is disabled by default. No public request/body/query controls can enable it or select scenarios. Existing auth, ownership/path checks, file limits, throttles, declaration checks, staff permissions and SQL business rules stay in place. Rejection notifications are not delivered for simulated decisions.
- This work does not execute remote migrations, enable any environment, change production secrets or deploy code.

## Automated verification

```powershell
node --test tests/document-verification-mock*.test.js
node tests/document-verification-mode.browser.mjs
node tests/applicant-identity.browser.mjs
node tests/registration-corrections.browser.mjs
node --test tests/registration.browser.js
npm test
npm run build
```

Coverage includes all four business types with/without GST; applicant PAN/Aadhaar; address types; all scenarios; delayed responses; file validation; real-provider passthrough; cold-start production rejection; allowlist/database denial; real/mock/scenario cache isolation; authenticated storage/extraction/GST/submission with zero paid requests; immutable quarantine and activation triggers in PostgreSQL-compatible PGlite; actual existing approval SQL; mobile/desktop indicator and form interaction. Tests use fixture services/PGlite and do not prove live external-service accuracy or physical mobile behavior.

## Implementation files

- Provider/configuration: server/_documentVerificationConfig.js, server/_documentVerificationProvider.js and server/_documentVerificationMock.js.
- Existing services: server/_kycExtraction.js, server/_storedKycExtraction.js, server/_gstVerification.js and server/_vendorVerification.js. Production quarantine checks also integrate with server/_lib.js, password-login.js and verify-otp.js.
- Runtime/UI: server/routes/document-verification-mode.js, route index, src/components/DocumentVerificationMode.jsx, src/App.jsx and vite.config.js.
- Database: supabase/migrations/20261226160000_document_verification_mock_safety.sql.
- QA tooling: scripts/document-mock-fixtures.mjs; tests/document-verification-mock.test.js, document-verification-mock-api.test.js, document-verification-mock-db.test.js and document-verification-mode.browser.mjs; existing vendor SQL tests now include migration 1600.
- Configuration/docs: .env.example and this guide.
