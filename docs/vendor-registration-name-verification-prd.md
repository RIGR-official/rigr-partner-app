# PRD | Vendor registration name verification and recovery

**Status** Implemented with subsequent product changes

**Authority policy update** Signing-authority proof is temporarily disabled pending the manager’s review. Do not require, extract or gate approval on this proof. Preserve existing files and representative/profile protections. This supersedes authority-proof requirements below.

**Approval policy update** Every business type, with or without GST, now receives an automatic first-submission decision. Failed checks return specific correction reasons. Corrected rejected applications go to staff. Entity and representative applicants require automated authority-content checks. This supersedes earlier manual-first rules below.

**Address policy update** GST certificate and registry addresses are no longer compared for approval. Active registry status, GSTIN/PAN linkage and name and bank consistency remain required. For non-GST, address proof and owner/business linkage remain required. Formatting differences are normalized and unresolved cross-document address differences go to the existing staff review. This update supersedes the original GST-address acceptance rows below.
**Priority** P0 for false rejection and recovery
**Scope** Self-service vendor registration, verification worker, staff review and applicant notifications

## 1. Problem and desired outcome

A proprietor can enter the same name that appears in the GST registry and bank title and still receive three mismatch messages. The verifier uses one extracted PAN name in several comparisons. A different word order or one misread character can break all three. The applicant cannot tell which document needs attention or whether a retry ran.

The local verifier reproduced this with synthetic data and a mocked active GST response. The affected production values and deployed migration versions remain unverified. Before rollout, an authorized reviewer should compare the affected attempt, document versions, extracted fields and available registry evidence in the restricted review environment. Record missing historical evidence as unknown.

**Success means** a single conflicting name with corroborating evidence reaches staff once, applicants see one clear next step, and genuinely inconsistent identities retain their existing safeguards.

**Out of scope** New identity providers, proof of bank control, changes to staff-created registrations, automatic reversal of past decisions, and approval based on approximate name similarity. Document consistency alone cannot establish identity or issuer authenticity.

## 2. Reproduction and release test

Use the same valid linked PAN and GSTIN, active GST record, matching address, readable documents, valid account number and IFSC throughout. Applicant and GST legal name are `Test Owner`. Business and GST trade name are `Example Services`. The composite bank title is `Example Services SOL PROP Test Owner`. The personal title is `Test Owner`.

| ID | Extracted PAN holder | Bank title | Current result | Required result |
| --- | --- | --- | --- | --- |
| R1 | Test Owner | Composite | Approve | Approve |
| R2 | Test Owner | Personal | Approve | Approve |
| R3 | Owner Test | Composite | Three reasons | Staff review |
| R4 | Owner Test | Personal | Two reasons | Staff review |
| R5 | Test 0wner | Composite | Three reasons | Staff review |
| R6 | Test 0wner | Personal | Two reasons | Staff review |

R3 through R6 must produce one review case with a PAN name conflict, no rejection notification and no account access. The zero in R5 and R6 is intentional. Run each against both typed and certificate-derived GSTINs.

## 3. Applicant and staff experience

| Stage | Required behavior |
| --- | --- |
| Business details | Label the applicant as the person applying. For a principal proprietor, ask for the full name printed on the PAN. Keep business name separate. For representatives, explain whose PAN and authority proof are required. |
| Upload | Show saved, processing, ready, needs replacement or temporarily unavailable for each file. Never present a successful upload as identity verification. Show the current file when replacing one. |
| Review | Show the saved applicant name, business, role, masked identifiers and attached document types. Link edits to the correct step. Wait for active uploads and required first-submission checks. |
| Temporary failure | Show “Your application is saved. Verification is temporarily unavailable. We’ll retry automatically.” Offer a retry only when scheduled retries exist or adjust the copy to the available action. |
| Staff review | Show “We need to check the name on your PAN against your other documents. Your application is with our review team. No further action is needed now.” Use general review copy for other review reasons. |
| Correction | Identify the affected field or document and one action per independent issue. Example — “We couldn’t read the account holder’s name. Upload a clearer bank document.” Keep unaffected uploads. |
| Returning applicant | Label the previous decision with its date. While editing, show “Previous decision” separately from current progress. Replace the active error when a new decision arrives. Refresh status after navigation, reload or a worker decision. |
| Staff queue | Show one case per submission, evidence sources, failed and dependent checks, extraction versions, prior decision and any re-read discrepancy. Allow authorized staff to inspect originals, record a reason, approve or request correction under existing controls. Block decisions on stale evidence. |

## 4. Verification requirements

### 4.1 Establish the evidence

1. Read the authenticated saved profile and current document references together. Validate business type, role, PAN type, required fields, alias and required documents before deciding. Preserve existing file size, format, ownership, rate and attempt limits.
2. Use the GST flow when a GSTIN or GST certificate is present. A missing or unreadable certificate GSTIN cannot silently select the non-GST flow. Require PAN, bank and GST proof for GST registration. For non-GST require PAN, bank and address proof. Require authority proof for every role except a principal sole proprietor.
3. Bind each extraction to owner, document ID, path, content hash and extraction version. Ignore late results after replacement. Resolve conflicting active documents of the same required kind explicitly before deciding. Never select an arbitrary first record.
4. Validate entered PAN, printed PAN, GSTIN checksum, certificate GSTIN and embedded PAN independently. Validate GST status and duplicate registration rules. Scope registry cache to owner, PAN and GSTIN with the existing ten-minute expiry. Refresh expired or incomplete records.
5. Use the registry legal name for the GST legal comparison. Keep the certificate legal name as supporting evidence. A clear certificate versus registry conflict requires review when identifiers agree. Never replace missing registry evidence with a guessed name.
6. Classify each value as present, missing, uncertain or unavailable. A readable document can contain an incorrect field. A missing field cannot produce a name mismatch. Distinguish unreadable originals from unavailable extraction services.

### 4.2 Compare names by source

| Comparison | Rule |
| --- | --- |
| Personal names | Preserve Unicode normalization, case folding, punctuation separators and whitespace handling. Retain word order, repeated tokens, initials, numbers and meaningful marks for exact approval. Empty normalized keys never match. |
| Review candidates | Record reordered tokens, honorifics, initials, missing middle names, possible OCR substitutions and different scripts as possible explanations only. Never expand initials, guess transliterations or substitute digits for approval. Unknown differences stay unresolved. |
| Business names | Preserve supported M/s, ampersand, Pvt/Ltd and LLP formatting rules. Preserve legal form and meaningful words. A substring, dropped word or similar spelling cannot establish ownership. |
| Applicant | Compare the applicant to PAN only for a principal proprietor. Independently compare that applicant to the GST legal name so agreement survives a PAN extraction error. |
| Bank | Check a standalone title against each permitted source separately. For a composite title, preserve the complete original and compare both business and person. Record which component disagrees. |
| Entity | Company, LLP and partnership PAN and bank must identify the entity. A director, partner or authorized person's personal name cannot substitute for the entity. |

Recognize existing explicit `PROP`, `SOL PROP`, `SOLE PROP` and `PROPRIETOR` separators with supported punctuation and spacing. For automatic approval require the existing business-first order, exactly one separator, exact permitted business and exact PAN person. A title with both exact components in reverse order or an unfamiliar explicit label may go to review. A joint holder, different business, unrelated person or unlabelled concatenation fails the ownership check. Do not strip extra words to manufacture a match.

### 4.3 Resolve a disputed PAN name

For a principal proprietor with active GST, require matching entered, printed and embedded PAN numbers, matching GSTINs where supplied, and a business matching the registry legal or trade name. Evaluate the following independently.

- The applicant agrees exactly with the registry legal name.
- The bank identifies that person, a permitted exact business title, or an explicit composite with both the correct business and that person.
- Other required checks pass or independently qualify for staff review.

When all three conditions hold and the PAN holder name differs or is uncertain, set `PAN_NAME_CONFLICT` and queue staff review. This includes a completely different extracted name, which staff must verify against the original. An absent name on a visibly incomplete or obscured card requires correction. A missing extraction on an otherwise legible card with corroboration goes to staff if a targeted read cannot resolve it.

When the PAN and registry agree but the applicant or bank differs, a recognizable personal-name variation may go to review with independent corroboration. A clearly unrelated applicant or account requires correction. If the applicant and PAN agree but the registry legal name differs, require staff review for linked identifiers and corroborating bank evidence. Never silently choose a majority name.

**Optional targeted read.** For a disputed or uncertain PAN field, allow at most one fresh extraction per owner, content hash and extraction version. Bypass the cached value only for that field check, preserve both observations and deduplicate concurrent requests. Do not send expected names to the extractor. A new reading cannot clear a recorded conflict automatically. If disabled, unavailable or quota-limited, continue the eligible review without requiring another upload. Never block recovery on a second model call.

### 4.4 Decision precedence

Apply the first applicable outcome. Retain all independently established reasons. Skip dependent comparisons when their source is missing or disputed.

| Order | Condition | Outcome |
| --- | --- | --- |
| 1 | Unauthorized, stale snapshot, pending, approved, suspended or rate limited | Enforce existing access and state controls. Return current status or safe error without a new decision. |
| 2 | Missing required input, proof or unresolved upload | Return incomplete with the affected step. No rejection attempt. |
| 3 | Previously rejected | Follow section 5. Never auto-approve a resubmission. |
| 4 | Confirmed independent blocker such as mismatched PAN numbers, invalid GSTIN, inactive GST, duplicate, wrong document, invalid bank details or altered proof | Preserve existing correction or blocking policy. No automatic approval or review exception that bypasses the blocker. |
| 5 | Required first-pass service, current extraction or registry response unavailable | Save for retry or return recoverable unavailability. No permanent rejection from missing service data. |
| 6 | Independent ownership conflict, materially different premises or uncorroborated missing evidence | Request correction for each independent cause. |
| 7 | Corroborated name conflict, ambiguous supported evidence, less detailed registry address, required authority or non-GST | Queue staff review with specific reasons. |
| 8 | All existing automatic checks pass for a principal GST proprietor, with no unresolved evidence | Approve once. |

If an independent blocker coexists with a name conflict, show the actionable blocker and retain the disputed evidence for staff. Never report a bank mismatch solely because the PAN person failed when both bank components agree with the registry and applicant.

## 5. Resubmission, recovery and concurrency

- **Changed rejected application.** Preserve the existing staff-review route after required inputs are complete. Include replacement results when available. Flag pending or failed checks for staff and prevent staff approval until required blockers are resolved. A replacement extraction outage must not prevent entry to the queue.
- **Unchanged historical rejection.** Offer “Request staff review” once for eligible automated name-only rejections, including the two- and three-message patterns above. Require matching owner, latest rejection, current application fingerprint and absence of independent blockers. Use structured codes going forward. For legacy text, recognize only known full reason sets in a versioned migration or adapter. Unknown, mixed, staff-issued or unverifiable decisions use existing correction or support paths. Preserve existing PAN/address and bank-field recheck exceptions.
- **Unchanged unrelated rejection.** Explain what must change. Do not create an attempt, send a notification or repeat model calls. For a fresh staff denial, show the staff instruction and prevent reopening the same case through the automated exception.
- **Atomic transition.** Verify the snapshot and eligibility server-side inside the decision transaction. Use the source attempt and application fingerprint to deduplicate a review request. One concurrent winner creates the case. Other callers receive the current result. A new file path, changed role or profile edit invalidates older work.
- **Retries.** Use bounded worker retries with backoff and a visible next action when exhausted. Explicit retry and worker retry must share the same decision path. Stop stale jobs on replacement, changed ownership or terminal decisions. Signing out alone must not cancel server-side verification. Do not count service failures as applicant rejections.
- **Notifications.** Emit one event per committed decision. Pending review must never send rejection copy. Deduplicate in-app, push and WhatsApp delivery per event and channel. Keep previous decisions in history. Refresh the active banner from the latest persisted state.

## 6. Data, diagnostics and privacy

Extend the restricted verification report with a schema version, policy version, attempt reference, extraction versions, cache use, read count, comparison outcomes, dependencies, stable reason codes, chosen outcome and prior attempt reference. Example for R3:

```json
{
  "schemaVersion": 2,
  "outcome": "manual",
  "reasonCodes": ["PAN_NAME_CONFLICT"],
  "comparisons": {
    "applicant_pan": "different_order",
    "applicant_registry": "exact",
    "pan_registry": "different_order",
    "bank_business": "exact",
    "bank_person_registry": "exact",
    "bank_person_pan": "dependent_conflict"
  }
}
```

Separate `reasonCodes` from localized applicant copy. Other codes should distinguish uncertain PAN, missing evidence, applicant mismatch, registry conflict, bank person mismatch, bank business mismatch, ambiguous title, service unavailable and unchanged submission. The API returns only safe status, actions and user-facing reasons. The database validates allowed transitions independently of client-supplied fields.

Keep raw values and re-read observations in restricted evidence storage under existing retention rules. Restrict and audit staff access. Exclude names, PAN, GSTIN, bank details, document paths, raw OCR text, reversible name keys and provider payloads from analytics, routine logs, external notifications and client diagnostics. Test cross-owner isolation.

## 7. Acceptance matrix

Run R1–R6 plus every row below. Parameterized rows require a separate test for each listed variant. Assume all unrelated checks pass.

| ID | Scenario | Required outcome |
| --- | --- | --- |
| A01 | Case, whitespace, punctuation or compatible Unicode normalization only | Existing exact matches pass |
| A02 | Reordered personal name, honorific, initial, missing middle name, OCR substitution or script variation with corroboration | Review, no fuzzy approval |
| A03 | Empty, punctuation-only or uncertain name without corroboration | Specific missing or uncertain field correction |
| A04 | Different applicant with agreeing PAN and registry, no recognized variation | Applicant correction only |
| A05 | PAN and applicant agree, linked registry differs, bank corroborates | Registry conflict review |
| A06 | Certificate legal name conflicts with active registry despite matching IDs | Review with source labels |
| A07 | Father's name extracted as holder, applicant and bank agree with registry | PAN conflict review, original visible to staff |
| A08 | Supported proprietor separators, exact components, M/s and valid business abbreviations | Existing exact matches pass |
| A09 | Reverse explicit title or unfamiliar explicit label with both components verified | Review |
| A10 | Different business, unrelated person, joint holder, extra words or no ownership label in composite | Bank correction, no automatic approval |
| A11 | Bank-only initial or likely personal OCR difference with other evidence exact | Review, unrelated name still fails |
| A12 | Business word removed, extra trade word, changed legal form or abbreviated business initial | Preserve ownership failure |
| A13 | Incorrect PAN format/type, printed PAN mismatch, invalid checksum, inconsistent GSTIN or embedded PAN mismatch | Specific blocker even with identical names |
| A14 | Inactive, invalid or duplicate GST registration | Existing blocker, no review bypass |
| A15 | Wrong document, sample, visibly altered, obscured, oversized, unsupported or missing page | Existing specific document handling |
| A16 | Missing or invalid account number, masked account or invalid IFSC | Field-specific correction, preserve supported IFSC recovery |
| A17 | Address abbreviation, less detailed registry, changed plot, floor or PIN | Exact pass, review, or correction respectively |
| A18 | No GST, matching PAN and bank with valid address proof | Staff review |
| A19 | No GST, business-only bank without owner-to-business proof | Request linkage evidence |
| A20 | Authorized proprietor, director, partner or designated partner | Require authority proof, then staff review if checks pass |
| A21 | Company, LLP or firm with personal bank, wrong entity PAN or mismatched legal form | Block the specific entity mismatch |
| A22 | GST upload with blank typed GSTIN and unreadable certificate GSTIN | GST correction, no non-GST fallback |
| A23 | GST removed while entered GSTIN remains, or role changes mid-upload | Recompute requirements and invalidate stale results |
| A24 | Timeout, malformed response, provider outage, missing current extraction or expired precheck | Recoverable retry or refresh, no false rejection |
| A25 | Repeated upload, stale extraction, wrong version, duplicate active files or late worker | Only current unambiguous evidence can decide |
| A26 | Cached bad PAN read, repeated retries, conflicting second read or quota exhausted | At most one targeted read, one review, no automatic approval |
| A27 | Eligible legacy two- or three-reason rejection, unchanged | One user-requested review, preserve history |
| A28 | Unknown legacy, unrelated unchanged, staff rejection or mixed blocker | No name-only exception |
| A29 | Changed rejected application with extraction unavailable | Staff queue with pending evidence, no automatic approval |
| A30 | Double-click, browser refresh, two tabs, worker and user race | One committed outcome, one case and one event per channel |
| A31 | Reload during editing, pending review, staff decision or exhausted retry | Accurate current status, dated history, actionable copy |
| A32 | Cross-owner access, direct client outcome request or stale staff action | Deny without leaking evidence or changing state |
| A33 | Prior PAN/address and account number/IFSC recovery cases | Existing eligible review paths remain available |
| A34 | Conflicting PAN name plus independent bank or identifier blocker | Show independent cause, suppress dependent duplicates |
| A35 | Suspended, already approved, pending, incomplete or throttled profile | Preserve status and limits, no new attempt |

## 8. Engineering delivery and release gates

| Area | Implementation surface | Deliverable |
| --- | --- | --- |
| Matching | [Name matching](../server/_vendorKycMatching.js), [verification](../server/_vendorVerification.js) | Pure comparison results, source dependencies, precedence and reason codes |
| Evidence | [Extraction](../server/_kycExtraction.js), [stored extraction](../server/_storedKycExtraction.js), [GST](../server/_gstVerification.js) | Version binding, optional targeted read and registry cache safeguards |
| State | [API](../server/routes/verify-kyc.js), [worker](../server/routes/notification-worker.js), [current RPC](../supabase/migrations/20261222135000_vendor_bank_extraction_recheck.sql) | New forward migration, atomic review eligibility, idempotency and compatible responses |
| UX | [Registration](../src/pages/Register.jsx), [uploads](../src/components/RegistrationDocuments.jsx), staff review and notifications | Current state, safe copy, review action and staff evidence |
| QA | [Verifier tests](../tests/vendor-verification.test.js), [database tests](../tests/vendor-verification-db.test.js), frontend and worker tests | Synthetic fixtures, database transitions, recovery, concurrency and privacy coverage |

1. **Baseline.** Measure unique affected submissions, repeat attempts, staff overturns, queue volume and time to decision. Confirm production schema and existing staff capacity. Record baseline gaps.
2. **Build and verify.** Deploy backward-compatible storage and RPC support before enabling new decisions. Run matching, extraction, GST, database, worker and UI tests. Require isolated database tests to execute in CI. Review changed expectations explicitly, especially existing tests that reject near-name variants.
3. **Shadow.** Compare old and proposed outcomes without writing new decisions, triggering extra model reads or sending messages. Investigate every proposed new automatic approval. The feature must introduce zero new automatic approvals for disputed names.
4. **Pilot.** Enable new submissions for a small cohort, then expand after KYC operations confirms queue capacity. Enable historical recovery separately after validating eligibility counts. No bulk status changes or unsolicited notifications.
5. **Monitor and roll back.** Track the share of completed submissions with dependent triple errors, repeat rejections per applicant, review volume and age, staff resolution, duplicate events, retries and extra reads. Pause expansion for any unsafe approval, duplicate decision, evidence leak or agreed queue limit breach. Disable new routing and recovery independently, preserve audit history and finish queued reviews.

**Release criteria** All reproduction and acceptance cases pass. No corroborated single-source conflict generates three applicant errors. No disputed name receives automatic approval. No eligible retry produces duplicate cases or decisions. Product and operations must agree on queue capacity, review turnaround and escalation ownership before pilot. These are proposed requirements, pending operational sign-off.
