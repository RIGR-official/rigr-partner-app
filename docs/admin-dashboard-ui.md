# Admin dashboard UI

Implemented on `feat/admin-ui-changes` from the approved RIGR desktop/mobile mockup.

## Behaviour

- Keep the existing role-filtered queues, desktop sidebar and mobile navigation.
- Use a compact six-column queue strip on desktop and three-by-two selectors on mobile. The total pending badge is the sum of the visible permitted queues; unavailable counts are not converted into zero. Retry refreshes the count queries and held-content count.
- Present pending owners as a desktop table and concise mobile rows. Search matches business name, city, contact number and business type, including Hindi type labels. Review opens only that owner's existing detailed checks and decision controls. Back retains the search and restores focus.
- Preserve PAN/GST format checks, required-document checks, verification-attempt gating, original-document confirmation, correction notes, audit events, notifications and existing approval/rejection API payloads. Staff-created/legacy approvals retain their original path. An in-flight decision disables duplicate actions and navigation until it resolves.
- Fetch documents for the selected owner independently. A failed or potentially capped overview response shows Check documents/Unavailable rather than declaring files missing. Document counts describe uploaded records, not identity verification or approval. Real verification remains inside Review and on the server.
- Notification links open the requested owner's review. Failed decision requests retain the pending application and do not display success.
- Keep existing registration, staff, settings, document preview, machine and service actions. No authentication/MFA rules, permission policies, API contracts or database schema were changed. No new migration, environment setting or dependency is needed for this UI.

## Verification

- `npm test`: 312 passed, 9 skipped in the existing suite. No failing tests.
- `node tests/admin-dashboard.browser.mjs`: 23 browser scenario groups using the actual Admin/Owners components and isolated data. Covers approvals and correction, confirmation cancellation, duplicate submission, failed decisions, legacy/staff-created approval, invalid PAN/GST/missing proof, document errors and retry, capped document results, loading/empty/error counts, all staff roles plus signed-out/MFA/vendor gates, notification links, registration/staff/settings navigation, document preview, machine approval/correction, technician assignment, operator fulfilment and parking approval.
- English/Hindi rendered at 320, 360, 375, 390, 414, 768, 1024, 1280 and 1440px with long business names. Keyboard focus, normal-text contrast (at least 4.5:1 for the new overview actions/statuses), 200% text resizing, console errors and mobile navigation clearance checked. Desktop/mobile screenshots inspected against the approved direction.
- Production build and Git whitespace checks passed. The pre-existing bundle-size advisory remains.

The browser runner uses desktop Edge with viewport emulation and fixture-only database/API operations, not production mutations. It saves screenshots to a temporary directory by default; set `RIGR_SCREENSHOT_DIR` to keep them in a chosen directory. Physical Android/iOS devices, a production account approval and a formal screen-reader/automated accessibility certification have not been tested here. The nine skipped existing tests remain unverified by this run.

## Owner review details

- The approved owner review uses a company and applicant summary, expandable document readings and a separate decision panel. Desktop uses two columns; mobile stacks documents above the decision. Original files open independently of disclosure controls.
- Saved warnings expand automatically; extracted fields, additional PAN readings, registration comparisons and previous/current correction context stay accessible. Model/version and cache metadata are under Technical details. Bank account display is limited to the last four digits.
- Loading, unreadable, missing, replaced and unavailable states are distinct. Failed evidence requests offer retry. Late responses are discarded after changing owners or replacing files, and the existing verification-attempt gate remains in place.
- Review notes are multiline; Send back requires a reason. Approve retains the existing document requirements, format checks, original confirmation, audit and server decision calls. No extraction model or production verification policy was changed.
- Extended browser coverage includes second PAN readings, known/unknown flags, partial evidence failures, original-link failures, replaced-file and abandoned-review races, and expanded English/Hindi review layouts at all nine widths, including 200% text reflow.

## Machine request review

- Pending machines use searchable summary rows with business name, location, submission time and status. Review opens the selected machine; Other machines retains the existing nonpending/admin-created listing and its actions. Notification targets open the requested machine.
- The detailed view separates specifications, photos, ownership documents, admin file uploads and the decision panel. Desktop uses two columns; mobile stacks sections. Navigation icons and role gates are unchanged.
- Original photos and documents open through the existing authorized preview. Admin photo uploads retain the photo preparation path; RC/insurance/invoice files retain their original bytes and existing size/type rules. Uploading a file does not approve the machine. Required correction reasons, status writes, audit events, notifications and replacement-document approval/rejection remain in place.
- Photo/proof load failures have section-level retries. Busy uploads disable the local Back and machine decision buttons; decision failures leave the current status unchanged and allow retry.
- Added browser coverage exercises real UI upload handlers with fixture storage, document preview, failed/retried PDF upload, photo upload, replacement-document decisions and failed/busy machine decisions. Machine list/review layouts pass eight widths in English/Hindi, long content, 200% text reflow, desktop columns and navigation clearance. Storage and database services are mocked; production uploads and physical mobile devices were not tested.

## Machine media modals

Machine photos open in a native modal gallery with full-image contain rendering, previous/next buttons, keyboard arrows, touch swipe and an image counter. Escape/Close returns focus to the triggering control, and the page behind the modal is inert. Ownership images/PDFs open inside a modal, with an Open original fallback for browser-specific PDF support. All original URLs still come from the authorized doc-url endpoint; no storage access policies were changed. Loading, failure and retry are handled inside the viewer; responses after switching or closing are ignored. Browser coverage checks gallery navigation, swipe events, image fit, mobile/desktop modal bounds, keyboard closure/focus restoration and failed document-link retry. Physical-device PDF rendering and gestures remain untested.

## Admin sign-in refinement

- Add consistent decorative SVG shield, email, mobile, lock and arrow icons. Keep the existing header/brand markup, sign-in method labels and all authentication handlers. Scope the palette, form spacing, segmented control and footer changes to AdminAuthFrame so vendor sign-in stays unchanged. Recovery and authenticator steps share the same visual frame.
- Keep email/password handling, password visibility, mobile authorization, WhatsApp OTP, resend cooldown, password-attempt limits, recovery email verification, authenticator verification, password confirmation and return-to-login behavior. No authentication service, session policy, environment variable or migration changed.
- Browser tests exercise actual form components with isolated auth fixtures: failed/successful and busy email submission, invalid/unauthorized mobile rejection, OTP auto-verification and cooldown, failed recovery codes, successful recovery after both checks, mismatched passwords, navigation back and vendor-login link. English/Hindi layouts were checked at seven widths (320–1440px) and 200% text resizing. Physical mobile devices and live email/WhatsApp delivery were not tested.
