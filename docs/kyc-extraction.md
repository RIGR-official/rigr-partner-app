# Vendor document verification

See [GST verification order and cache](gst-verification-order.md) for the local-first gate and retry behavior.


Apply the Supabase migrations in timestamp order through **20261223130000_retain_gst_precheck_cache.sql** before deploying the updated server and React app. This includes the extraction table, business KYC, earlier recovery functions and notification workflow. Apply the forward migration once in an isolated environment first. The new backend reads additional extraction columns and the new staff page calls the reviewed-attempt RPC. Update the staff client with the migration to avoid legacy direct decisions being refused.

Configure the server in Vercel and on the local test server.

```dotenv
KYC_EXTRACTION_ENABLED=true
OPENAI_KYC_MODEL=gpt-5.4-mini
OPENAI_API_KEY=<server-only key>
GSTINAPI_KEY=<server-only GST verification key>
```

Each registration PDF, JPG, PNG or WebP file is limited to 1 MB. Selecting a file saves it in private Supabase Storage and starts authenticated OpenAI extraction. Extraction reads document type, visible fields and visible issues such as covered information, missing pages and explicit specimen markings. The prompt applies checks appropriate to the document type. Missing fields remain null. The response to the browser has processing status only. Private extraction results are bound to the file path and extraction version, so a replacement requires fresh results.

GST verification runs only after extraction and basic local document checks pass. The form does not start GST prechecks during uploads or data entry; old prepare requests are harmless no-ops. If the GSTIN input is blank, the backend derives it from the completed certificate extraction before the local gate and GSTINAPI lookup. Selected response fields are cached privately for 24 hours per owner, PAN and GSTIN. The response is retained after a final decision until expiry, and the worker removes expired rows. Cached registration status may therefore be up to 24 hours old. The complete raw provider payload is not retained. Apply 20261223130000_retain_gst_precheck_cache.sql to stop the decision RPC deleting this cache. For non-GST registration the app compares PAN, bank proof and address proof. PAN and bank details are compared across documents, without a PAN or bank API. This workflow checks consistency and visible document quality. Issuer authenticity and bank account control require independent evidence.

Every business type, with or without GST, receives an automatic approve-or-reject decision on its first completed submission. All required document checks must pass. Unresolved names or uncertain bank digits after one reread return specific correction reasons. Service outages retain retry behavior. Corrected rejected applications enter staff review and cannot automatically approve. Staff-created registrations retain their existing path.

An automated correction records the reasons and creates one in-app notification. The existing push and optional WhatsApp templates run only for the transaction that created the correction. Changed applications go to staff. An unchanged historical automated rejection matching the two or three known name messages can request review once. Staff denials, additional blockers and unknown historical evidence are excluded. Never reset a profile to draft to force a retry.

## GST and non-GST address policy

GST registration relies on an active registry result, GSTIN and embedded PAN consistency, legal/trade names, PAN evidence and bank ownership. Neither a missing registry address nor a difference from the certificate address is an approval gate. Optional address-proof uploads are excluded from GST evidence checks.

For non-GST registration, a readable address proof identifying the PAN holder or business remains required. When bank proof also explicitly supplies an account-holder address, normalized addresses are compared with common abbreviation handling. Formatting differences are normalized. Unresolved differences return a correction reason on first submission. Corrected resubmissions go to staff. Non-GST cases with all checks passing approve automatically.

Apply 20261222143000_gst_registry_without_address_gate.sql before using the revised pending recheck. Following successful OTP verification or an authenticated verification request, a pending case held solely for ADDRESS_REVIEW reruns all current checks. Approval requires the unchanged original snapshot, active GST and passing PAN, GST and bank documents. Staff decisions and other review reasons remain pending.

## Signing authority temporarily paused

Signing-authority uploads and approval prerequisites are paused pending the manager’s decision. Company, LLP, partnership and authorized-proprietor applicants do not need this document. New registration and staff approval paths do not check its contents. Previously uploaded files and historical reports are preserved and excluded from automatic extraction and approval blockers. Principal-proprietor personal-name checks remain separate from entity PAN and business-name checks.

Apply 20261223123000_pause_signing_authority_requirement.sql before using the updated approval flow. It pauses only the authority-file prerequisite, preserves profile-edit guards, retains PAN/GST/bank/address requirements, and keeps corrected rejected applications in staff review. Applicant authority is not verified while this requirement is paused.

## PAN holder name## PAN holder name

PAN extraction registration-pan-v4 uses the labelled Name block, or the upper personal-name block on older unlabelled cards. It preserves the full holder name across wrapped lines while excluding the separate father-name block. Dedicated holder lines populate holder_name instead of accepting the generic combined name field. Parent names are not stored or compared. Ambiguous holder blocks remain uncertain. The version bump invalidates older cached PAN readings on a new extraction.

## Printed account holder versus payee

Bank reader registration-bank-v7 inspects the lower-right printed account title, often For followed by the owner or business name above the signing area. It excludes handwritten Pay/Payee/To recipients and role-only labels. A different payee is not a competing holder name. Other layouts are supported through explicit account-holder labels. A missing or uncertain holder gets one focused read of the original, without supplying expected names. Only a confident printed-account-title result clears that uncertainty; a payee, unknown source or unavailable read does not. Older cached bank versions are refreshed on a new draft submission.

## Bank account titles

Compare the known full owner and business identities, not the entire printed title as one string. Bank-only formatting includes leading FOR and M/s., honorifics, proprietor role labels and either order of a complete owner/business pair. A complete known business plus complete known person may match without a PROP label. Standalone personal bank titles may reorder the same full name words. Initials are not expanded, meaningful business words and legal forms are retained, and extra owners or unmatched identity words fail. A wrong PAN document remains a separate correction and must not create a bank mismatch when the trade name already matches. These rules check consistency, not bank-account control.

## Account number confidence

Bank extraction version registration-bank-v7 performs one focused account-number read when the first reading is uncertain. A confident 6–34 digit result clears that field's uncertainty and preserves leading zeros. The focused request receives the original document without the first candidate number. A failed or ambiguous reread preserves uncertainty and returns a correction reason on first submission with BANK_ACCOUNT_UNCERTAIN. Corrected resubmissions go to staff. Independent document, IFSC and ownership failures still require correction. Cached results are versioned so repeated submissions do not repeat the focused read. This checks transcription and format only.

Apply 20261222141000_bank_account_uncertainty_review.sql before running this backend version. It extends the decision RPC to permit this staff-review reason and preserves existing safeguards. It does not update applicant records.

## Rollout and monitoring

- KYC_NAME_RECOVERY defaults to true. Set it to false to stop the historical name exception independently.
- Compare synthetic cases R1–R6 with the historical outcomes in the [PRD](vendor-registration-name-verification-prd.md). For shadow checks call checkVendorRegistration with isolated fixtures and a supplied registry lookup. It performs no writes. Avoid replaying production submissions through the committing API.
- Before expansion, check staff queue capacity and compare per-policy outcome counts, repeat rejections, staff decisions, review age and second-read counts in restricted verification reports. Investigate any disputed auto-approval, repeated notification or stale decision before expanding. Keep raw evidence out of logs. Do not remove tables or previous attempts when pausing.

## Storage filenames

New registration and staff KYC uploads use account-id/document-kind-UUID plus a content-derived extension. The original filename is stored only in original_name for display. The file header determines the stored MIME type, so missing or misleading filename extensions do not break previews. Keys stay short regardless of the original name. Existing saved objects are preserved.

Dots inside legacy filenames, including consecutive dots, are valid. Shared path validation rejects actual dot-directory segments, empty segments, encoded separators, backslashes, control characters and foreign owner prefixes. This applies to extraction, stored-document recovery and staff previews. Migration 20261223113000_storage_document_path_segments.sql aligns the signing-authority database constraint with this rule. Existing cheque filenames require no database update.

## Extraction recovery and errors

Upload cards retain the safe extraction error message. Provider request limits, authentication errors, timeouts, unavailable services and invalid responses have distinct codes. Raw provider bodies, document text and credentials are excluded from responses and logs. A failed bank upload check is retried once by the final submission endpoint if its extraction is missing or stale. Requests for the same owner, document, path and version share one in-process extraction job. Cached results avoid subsequent model calls. Quota failures preserve HTTP 429, and provider Retry-After is forwarded when available. Other failed document checks stop submission with their specific error. No automatic retry loop runs in the browser.

## Regression checks

Run npm test and npm run test:registration-ui. The latter uses installed Edge by default. Set RIGR_BROWSER to a Playwright channel such as chrome for another installed browser. The browser harness blocks external requests. The vendor database test uses the installed PGlite package automatically. The other optional database suites use RIGR_PGLITE_MODULE pointing to node_modules/@electric-sql/pglite/dist/index.js as an absolute path.

The backend applies these rules to self-service registration. Staff-created registrations retain their existing controls. Run the verification suites with `node --test tests/vendor-verification.test.js tests/gst-verification.test.js tests/kyc-extraction.test.js`. Set `RIGR_PGLITE_MODULE` to a local PGlite installation to run the isolated migration tests in `tests/vendor-verification-db.test.js`.

Digital signature notices and DigiLocker issuance claims do not create an independent digital-verification requirement. The retired `unverified_digital_original` flag is excluded from new extraction schemas and ignored in saved extraction results. Other visual issues, GST registry status, identifiers and name checks still apply. Historical decisions are not changed automatically. No database migration or environment change is required for this removal.

Bank reader registration-bank-v8 retries the IFSC once from the original document when missing, uncertain (even if format-valid), empty or malformed. Only a confident format-valid reread replaces the value and clears IFSC uncertainty. Unresolved values receive a reading-specific correction message. A focused provider failure propagates as a retryable service error and is not saved as a document rejection. Older bank versions refresh on draft submission; corrected rejected submissions still go to staff.

If the initial uncertain IFSC and the focused reread are both structurally plausible but differ, retain unresolved IFSC uncertainty rather than silently selecting the latest candidate. Live testing on a user-authorized sideways scanned bank PDF demonstrated inconsistent confident model readings; the retry fix must not be described as guaranteeing correct extraction for that layout. Private live-test inputs and diagnostics are excluded from Git.

Bank reader registration-bank-v9 replaces the bank instructions with explicit orientation, document location, field-by-field transcription, label attribution and character rechecking. Same-model live comparison on an authorized original sideways PDF and its full-page 3500-pixel JPEG render used two runs per format. All four IFSC readings were wrong and not marked uncertain; final holder extraction was correct in all four. Rendering preserved orientation and page margins. This experiment does not validate a prompt-only fix or rendering alone as a solution. No production image-preprocessing pipeline is introduced by this prompt change. Live inputs and diagnostic JSON remain private and excluded from Git.

Automatic preprocessing (upright-pages-v1) now applies to PAN, GST, bank, address and any enabled authority extraction. Original uploads are retained. PDF.js renders each page up to a 3500-pixel long edge; sharp honors EXIF, crops outer page margins with padding, then rotates the pixels. The same model selects among four already-rotated previews rather than calculating a direction. Portrait pages stay portrait. If orientation is uncertain, keep the page orientation unchanged. No document text is reconstructed or overwritten. Extraction and focused rereads receive the same ordered prepared images.

The private extracted JSON includes preprocessing.version and per-page page/rotation/orientationCertain/cropped metadata. Model/cache versions include upright-pages-v1; a draft with saved stale evidence refreshes it through the normal extraction quota. New missing PAN/GST/address evidence still requires its upload check. Existing staff resubmission and final decision rules remain.

KYC_PREPROCESSING_ENABLED defaults true; set false to roll back. It adds one real orientation request per page (four low-resolution candidate previews), plus rendering time. Node 26 (matching the local test runtime) is selected for Vercel, with explicit PDF worker/font/CMap/WASM assets and a 300-second function budget. Keep optional native dependencies enabled during installation. No database migration is required. The original 1 MB upload limit still applies; rendering is bounded to 20 PDF pages, 40 MP decoded images and 12 MB total prepared JPEG data. Oversized, locked or broken documents receive explicit preparation errors; no pages are silently dropped.

Validation: four final real-API runs on the authorized original sideways cheque PDF and sideways JPEG (two per format) automatically selected 90 degrees and read both IFSC and account title correctly with no uncertainty or visual issues. An earlier single-view orientation experiment selected the wrong direction once, so the final implementation uses four visible candidates. These observations do not guarantee recognition for other document layouts. Geometry tests cover portrait preservation, quarter-turns, EXIF, PNG/JPEG/WEBP, multi-page PDFs, crop padding, preparation failures and integration across registration categories; policy regressions with placeholder bytes explicitly disable preprocessing. Private inputs and diagnostics remain excluded from Git.

Final checks: 286 automated tests passed with all PGlite database suites enabled and no skips; registration browser regression passed; production build passed. Serverless file tracing found the local native image/canvas dependencies; the Vercel configuration explicitly includes PDF resource files. This is not a live Linux function execution test. Rotation supports right-angle/EXIF corrections; arbitrary skew, perspective distortion and blurred characters are not repaired.

Bank reader registration-bank-v10 checks contradictory coverage flags. When the sole visual issue is covered_fields but all three required fields were extracted confidently with valid identifier formats, one independent bank-field visibility request rereads the same prepared images without expected values. Clear coverage only if holder title, full account number (including leading zeros) and IFSC are all readable and agree with the primary extraction. Otherwise retain the issue and save bank_visibility.fields/unconfirmed_fields for a field-specific correction message. Missing/uncertain primary fields and other visual failures are never cleared by this review. Provider failures remain retryable errors. This check adds at most one request in this contradictory case; normal extractions are unchanged. No database migration is needed and historical decisions are not rewritten.

A read-only diagnosis of the user-authorized production rejection found all required bank fields extracted and no uncertainty, with covered_fields as its sole blocker. A real API replay using that exact saved evidence and byte-identical original PDF confirmed all three fields and cleared coverage locally. Private bank proof and diagnostic results are excluded from Git.
