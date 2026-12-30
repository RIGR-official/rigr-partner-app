# Community vendor profiles for admin follow-up

Status — Proposed, ready for product review

Branch — `feat/admin-community-vendor-profile`

Starting point — Latest fetched `origin/main`, commit `230dedbc6911afbc604e5f4d4b99a29137872abf`

## 1. Purpose and agreed scope

An admin reading any Community post or reply should be able to open its author's vendor profile, understand the vendor's business and equipment, and contact them about their requirement or problem.

This applies to ordinary conversations as well as reported, held, and blocked content that the admin is already authorized to see. Moderation is one entry point into the same vendor profile.

The requested experience includes the vendor's complete saved business profile, machines across all states, and direct Call and WhatsApp actions. The admin should return to the exact conversation after reviewing the vendor.

This PRD comes before implementation. The current branch introduces this document only.

### Product assumptions for this version

- Admin and Super Admin receive full access. Moderator, Expert, KYC-only staff, and vendor roles retain their existing permissions. Extending those roles requires an explicit product decision.
- The profile is a read-only support view. Existing approval, suspension, deletion, and equipment-management actions remain in their current workflows.
- Full vendor data means the saved business, registration, contact, documents, and equipment information described below. Technical credentials and unrelated users' information have no place in this view.
- All saved machine states are visible to authorized admins, with status labels. The default view includes every location.
- Contact actions open the admin's phone or WhatsApp application. The admin decides whether to place the call or send a message.

## 2. Current architecture and gaps

Community threads and replies in `src/pages/Community.jsx` already carry `author_id`. The visible identity is normally a community alias. The author name and avatar currently have no admin profile action.

The Flagged chat view in `src/pages/admin/Queues.jsx` resolves business name and phone for reported, held, and blocked records. Its owner lookup requests only basic identity fields and cannot supply a complete vendor profile.

`OwnerApplicationDetails.jsx` already presents business classification, appropriate PAN label, GSTIN, applicant details, registered and contact mobiles, email, community name, service areas, preferences, and saved declaration history. Reuse its presentation and data formatting where applicable.

`equipment` stores `owner_id`, `state`, `city`, machine details, monthly rate, review status, availability, and owner/admin disable flags. Photos and ownership proofs live in separate tables. State selection can use the shared Indian state and union territory list.

Private document previews already use a short-lived signed-link service with staff verification and document-view logging. The implementation must preserve this flow when it makes documents available from the new profile.

Existing pages demonstrate reusable pieces, but this feature still needs an admin-only author entry point, a vendor-specific detail route, complete equipment pagination, contact actions, and tests for access and conversation return.

## 3. User journeys

### Ordinary community conversation

1. An admin opens any Community room, thread, or nested reply.
2. The admin selects the sender's alias or avatar. Both controls identify the same author and have an accessible label such as “View vendor profile for SampleVendor”.
3. The profile opens with the selected author's business identity, available contact actions, and source-message context.
4. The admin reviews business details and machines, optionally filtering by operating location or machine type.
5. Call or WhatsApp opens for the explicitly selected phone number.
6. Back to conversation restores the room, thread, relevant message, and previous reading position.

### Moderation context

The same profile action appears for message authors in Reported, Held, and Blocked records. A reporter's identity is separately labeled. Selecting the author always opens the author, rather than the reporter or a tagged participant.

A blocked submission may never have become a published message. Its moderation event can still identify the vendor through the saved author ID. Show the available event context and time. A missing conversation link should not stop an authorized profile lookup.

### Direct and returning access

An authorized admin can refresh or directly open a vendor-profile URL. The page resolves the vendor independently of the Community author cache. When no valid conversation origin is available, provide a normal Back action and a Community destination.

## 4. Interface specification

### Entry points

- Thread cards, opening post author, thread detail author, top-level replies, and nested replies.
- All existing Community rooms and room-specific thread/message tables.
- Author entries in the admin's reported, held, and blocked queues.
- A deleted message may retain an author in a saved report. Use that saved ID only when the admin is authorized to access the report.

Use a text-style link or button for the author and the existing avatar. Preserve reply, translation, helpful, photo, and message-menu interactions. Each action must work by keyboard without turning the whole message into a clickable area.

### Profile structure

Use a full-page detail route, provisionally `/admin/vendors/:vendorId`, that can be authorized for both Admin and Super Admin independently of the Super Admin-only Staff tab.

At the top, show a Back to conversation action when a valid origin exists, followed by the business name, community alias, vendor account status, applicant name, Call, and WhatsApp.

Keep the page compact through three sections or tabs.

| Area | Required contents |
| --- | --- |
| Overview | Business type, applicant name and role, city, declared service areas, contact details, account status, registration/review dates, and source conversation summary |
| Machines | Complete vendor inventory, counts, location/type/status filters, availability, photos, and links to saved machine details |
| Registration and documents | Business PAN and GSTIN, saved registration uploads, document state, declaration history, registration source, review outcome, and recorded preferences |

Keep sensitive registration content behind the relevant section so it does not crowd the contact workflow. Use the existing authorized document-view process when the admin opens an upload. Parsed fields that the existing application deliberately keeps private or minimizes should retain those handling rules.

Profile-level scope includes all available saved registration fields exposed by the existing admin detail view. Missing values display “Not provided”. Show distinct registered and contact mobiles when both exist. Document failures are local to the document section.

### Equipment across states

The initial machine list is scoped only to the selected vendor, with All states and All statuses selected. It must include machines outside the current Community room, the source message's location, and the vendor's declared service areas.

Each machine card shows its identifying name, type, year and capacity when saved, state/city, review status, current availability, monthly rate when saved, and an available photo. Opening machine details exposes saved registration/serial numbers, document dates, photos, ownership proofs, and review notes through existing admin-authorized views.

Supported status displays include Draft, Pending review, Live, Rejected, and any disabled state derived from the current owner/admin flags. Availability uses the existing shared availability logic. A disabled or unapproved machine must never be presented as ready for hire solely because its stored `available` field is true.

Filters include state/union territory, city, machine type, review status, and availability. Keep these in one expandable Filters control. The state filter uses `equipment.state`; service-area declarations describe where the vendor operates and remain a separate field.

Older machines with no state remain in All states and in “State not provided”. Preserve their saved city. Never infer a state from a city name or hide those machines. Show unknown saved location values as recorded until explicitly corrected through an existing workflow.

Machine totals cover all pages, independently of the visible page. Show filtered and total counts without treating an incomplete response as complete. Fetch the selected machine's gallery and documents on demand.

### Contact actions

Prefer a valid business/contact mobile when available and otherwise use the valid registered mobile. Display the selected number next to the actions. If two different valid numbers exist, allow the admin to choose and label their purpose clearly.

Call uses a normalized `tel:` destination. WhatsApp uses the normalized international number and safely encoded text. The profile cannot determine whether the phone number has WhatsApp installed or registered.

WhatsApp may prefill a short editable message identifying RIGR and referring generally to the Community enquiry. Do not prefill PAN, GSTIN, documents, bank information, private report text, or a blocked message. Opening the app never automatically sends anything.

Missing or invalid phone values show a clear unavailable state. A saved email remains visible and can have a normal email link. Desktop users can copy the number when a calling application is unavailable. Contact remains possible if machine data fails.

### Source context and return navigation

Keep the original room, thread/message ID, existing query filters, pagination position, and scroll position. An unsent reply should remain recoverable when the admin returns. Prefer keeping the conversation mounted through an existing routing pattern or explicitly preserve its draft with suitable user/session scoping.

Treat navigation origin as internal route data. Reject external or malformed return URLs. A stale, deleted, or inaccessible origin has a clear fallback rather than an endless redirect. Profile refresh must not require the originating message to remain loaded.

## 5. Authorization and data access

The UI and server must authorize Admin/Super Admin access independently. A hidden author button alone is insufficient. Verify session validity and the existing required staff verification level before returning private profile fields or signed document links.

The requested subject must be an owner/vendor account. A staff, expert, missing, or deleted author gets the appropriate unavailable state. Changing the URL's vendor ID must never reveal unrelated privileged accounts.

Keep the ordinary Community author payload limited to its existing public fields. Fetch the selected private profile only after an authorized admin opens it. Never attach phone, PAN, email, or private document data to every Community message for all readers.

Use the selected vendor ID consistently for profile, alias, equipment, documents, and declarations. Photos and proofs must belong to equipment owned by that vendor. Every query and any private endpoint must apply the same authorization boundary.

Audit profile opens and private-document views through the established audit mechanism. A contact event records that a Call or WhatsApp link was opened. It cannot assert that a call connected or a message was delivered. Audit metadata should contain identifiers and action type rather than duplicating document contents or phone numbers unnecessarily.

Expiration or loss of staff access removes private content and returns to the existing authentication/recovery flow. Do not retain private profile responses in publicly shared or persistent browser caches. Role changes must be rechecked through the current session infrastructure.

## 6. Loading, errors, and concurrent changes

| Situation | Required behavior |
| --- | --- |
| Initial open | Show a compact profile loading state, preserve the back destination, and avoid flashing another vendor's details |
| Vendor has no machines | Show “No machines added yet” with the profile and contact actions still usable |
| Machine filter finds nothing | Show a clear-filter action and preserve the full inventory count |
| Profile missing/deleted | Show “Vendor profile unavailable” and return navigation without inventing identity fields |
| Profile request fails | Provide a retry for that profile and preserve the Community origin |
| A later inventory page fails | Mark inventory incomplete, retain loaded items, and allow retry without claiming a complete total |
| Alias missing | Display a neutral community-name fallback while retaining the actual author ID for authorized lookup |
| Photos/documents fail | Use placeholders or section-specific retry; keep business data and contact actions available |
| Admin rapidly switches authors | Cancel or disregard the previous request so vendor A's response cannot overwrite vendor B |
| Vendor changes data during review | Refresh current data through the existing read/realtime patterns and reflect changed availability/status |
| Account becomes suspended or rejected | Display the status clearly; viewing/contacting does not itself approve the account or make equipment available |
| Contact permission or session expires | Stop private reads and contact actions until the authorized session is restored |
| Long names, many states, or many machines | Wrap meaningful text, paginate inventory, and prevent horizontal overflow |
| Clicking an alias that resembles another vendor | Resolve by immutable author ID, never by matching the display name |

Avoid a full-screen animation for each profile or filter request. Use existing skeletons or inline status feedback. Honor reduced motion, keyboard navigation, focus visibility, screen-reader labels, and adequate touch targets.

## 7. Engineering plan

1. Add the dedicated protected vendor-detail route under the existing routing/auth architecture. Make the role and staff-verification checks explicit for this route.
2. Introduce a reusable admin-only author action that accepts an author ID and a validated Community/moderation origin.
3. Reuse `OwnerApplicationDetails`, existing phone normalization, state lists, machine-availability rules, galleries, private document previews, and paginated read patterns.
4. Load the selected profile directly by ID. Implement vendor-scoped machine pagination and filtering that reaches every saved machine. Fetch independent page sections separately and disregard stale responses.
5. Add Call, WhatsApp, copy-number, audit events, loading/error states, and stable return navigation.
6. Verify existing backend/RLS access for the exact roles and fields. If a dedicated staff endpoint is needed, return only the intended profile and machine data with server authorization. A schema or policy migration is required only if the existing access model cannot support this safely.
7. Add English/Hindi copy for new labels and states, and validate the UI against real rendered mobile and desktop layouts.

No new persisted vendor fields are required by the product scope. The existing machine `state` and `city` fields and vendor service-area fields are sufficient. No new workflow for editing, contacting automatically, broadcasting, assigning leads, or changing moderation decisions is required.

## 8. Acceptance and release checks

| ID | Scenario | Acceptance |
| --- | --- | --- |
| A1 | Ordinary post and every reply depth | Admin opens the correct sender's full vendor profile |
| A2 | Each Community room/table | Author lookup works consistently across room-specific data |
| A3 | Reported, held, and blocked records | Correct author opens; reporter and tagged users are distinct |
| A4 | Vendor, Moderator, Expert, KYC-only staff, signed-out user | No new private profile/contact access through UI, direct route, or data request |
| A5 | Admin and Super Admin | Required verified session grants profile access independently of the Staff tab |
| A6 | Same alias-like labels on different records | Vendor ID determines the profile and all dependent queries |
| A7 | Vendor has equipment in several states | All inventory is reachable regardless of source room or declared service coverage |
| A8 | Inventory exceeds normal API row/page limits | Every page is fetched or reachable, totals stay honest, and later-page errors are visible |
| A9 | Missing or custom machine locations | Machines remain visible with an accurate unknown/custom location treatment |
| A10 | Draft, pending, live, rejected, unavailable, disabled equipment | Saved status and effective availability appear accurately |
| A11 | Two valid phone numbers, one invalid, or none | Selection/fallback works and unavailable actions are explained |
| A12 | Call and WhatsApp | Correct normalized target opens only on the admin's click; message stays editable |
| A13 | Private documents and machine proofs | Current authorized signed-link and view-logging behavior applies |
| A14 | Navigation back, refresh, and deep link | Profile and conversation return work without losing the reading position or draft |
| A15 | Author switches, network failure, and role/session expiry | No stale vendor content or continued unauthorized private display |
| A16 | Missing/deleted vendor or source message | Clear unavailable/fallback behavior and usable navigation |
| A17 | English/Hindi at 320, 390, 768, and 1440 px | Readable content, reachable actions, no horizontal overflow |
| A18 | Keyboard and screen reader | Author control, profile sections, filters, contact actions, and return navigation are accessible |
| A19 | Repeated profile opens or query changes | No unintended approval, suspension, equipment mutation, call, or message send |

Run targeted authorization and vendor-scoping tests, contact-link and pagination checks, actual Community-to-profile browser journeys, responsive inspection, and the production build. Tests must exercise the normal entry points and the deployed access boundary.

Release through a focused PR after product review of this PRD. Include any required migration and deployment order if authorization work introduces one. Use synthetic accounts and documents for QA; live contact actions need deliberate tester-controlled numbers.

## 9. Decisions for product review

The following defaults allow implementation to proceed without expanding the feature implicitly.

- Full profile/contact access is for Admin and Super Admin.
- Overview and Machines are readily visible; registration documents remain available in their dedicated section.
- Machines default to every state and every saved review status.
- Call and WhatsApp use the selected business/contact number with the registered mobile as fallback.
- The initial release provides direct contact and read-only review. A separate CRM, outbound campaign system, contact-outcome tracker, or admin profile editor would require its own scope.

Confirm these defaults during PRD review before implementation begins. This document does not authorize contacting any live vendor.
