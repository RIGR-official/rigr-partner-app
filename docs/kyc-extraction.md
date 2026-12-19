# Vendor document extraction

Apply `supabase/migrations/20261219140000_kyc_document_extraction.sql` before enabling extraction. Configure these server environment variables locally and in Vercel:

```dotenv
KYC_EXTRACTION_ENABLED=true
OPENAI_KYC_MODEL=gpt-5.4-mini
OPENAI_API_KEY=<server-only key>
GSTINAPI_KEY=<server-only GST verification key>
```

Restart the local server or redeploy after configuration changes. Extraction is disabled by default so installations without the migration keep manual registration working.

On final submission, uploaded PAN, GST, bank and address documents are processed through authenticated `/api/extract-kyc` requests, two at a time. Files must belong to the current registering vendor, match an allowed file signature, and be at most 5 MB. The backend downloads private files and sends them directly to OpenAI with `store: false`. Missing fields remain null. Unchanged bytes and model reuse the stored result. A PostgreSQL limiter permits at most 12 new extraction attempts per vendor per hour.

Extracted fields and advisory checks are stored in `kyc_document_extractions`; only the server can write them, and only MFA-authenticated review staff can read them. Staff can open **Document extraction checks** in Owner approvals. Replacement documents without matching results require manual review.

PAN numbers are compared to the registration PAN. PAN-holder names are deliberately not compared to business trade names. GST documents are compared to the entered GSTIN and its embedded PAN. Live GST checks remain in `/api/verify-kyc` and reject inactive registrations. Extraction failures and all uncertain, bank, address and identity checks remain manual; no extraction result automatically approves an account.

Standalone PAN verification is **not connected yet**. A PAN verification provider, documented response contract and server key are required. A matching PAN inside a GSTIN is not independent identity verification. Bank verification is also pending a provider. Do not label these checks as verified.

No real vendor documents are uploaded by the tests. Run the KYC tests with `node --test tests/kyc-extraction.test.js`; set `RIGR_PGLITE_MODULE` to an installed PGlite module to run the isolated database policy and rate-limit test.
