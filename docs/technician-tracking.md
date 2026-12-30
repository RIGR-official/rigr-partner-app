# Technician tracking

The same request detail is used by Admin → Technician requests and Vendor → Benefits → Your requests → Track request. The existing header, navigation, account approval and staff MFA remain in place.

## Workflow and responsibility

| Stage | Who changes it | Requirements |
| --- | --- | --- |
| Requested → Assigned | Admin/Super Admin with MFA | Technician name; phone optional |
| Assigned → Scheduled | Admin/Super Admin with MFA | Future start/end window; assigned technician required |
| Scheduled → On site | Admin/Super Admin with MFA | Admin confirms the actual arrival; database records server time |
| On site → Awaiting vendor confirmation | Admin/Super Admin with MFA | Resolved outcome and public work summary |
| On site → On site | Admin/Super Admin with MFA | Parts required, another visit, or unable to repair; public summary required |
| Awaiting confirmation → On site | Requesting vendor | Explanation of the remaining problem; optional rating/comment saved too |
| Awaiting confirmation → Closed | Requesting vendor | Explicit resolution confirmation; rating/comment optional |
| Closed → feedback saved | Requesting vendor | Once only, rating 1–5 or comment; confirmed requests only |

Admin can reschedule a follow-up from On site. Previous windows and work summaries remain in the immutable event history. Reassignment clears the previous appointment. A vendor can cancel before arrival; an admin can decline before arrival with a reason. Neither admins nor timers silently confirm resolution. Negative feedback can accompany a needs-help update; earlier submitted feedback remains in the event history if the vendor later rates a follow-up visit. Old `visited` and `closed` records remain historical; no confirmation or visit timestamps are fabricated. Historical visited requests do not prevent a new service request for that machine; every new active tracking stage does.

## Data and security

- `update_technician_request` is the only authenticated mutation path. It checks the current profile, MFA for admins, request ownership, stage, optimistic `tracking_version`, and a caller-generated command UUID. Retrying a committed command returns the saved request without a duplicate event/notification.
- Concurrent changes fail with a visible error and reload the latest request; the user reviews the new stage before submitting again.
- `technician_request_updates` is append-only to clients. Public messages and visit events are visible to the requesting vendor and authorized admins. `visibility='staff'` notes are excluded by database RLS and the vendor query.
- Messages/notes are limited to 2000 characters and 20 per actor/request/minute. Feedback comments are limited to 1000 characters.
- Attachments: up to three JPG/PNG/WebP/PDF files per update, each non-empty and at most 5 MB. The private `technician-request-files` bucket uses request/actor/UUID paths and storage RLS. Vendors cannot read staff-note files. Referenced evidence cannot be removed by clients. Uploads are not compressed. Successfully uploaded files are reused during a retry while that form stays open; unsubmitted uploads remain private.
- Admin attachment views still use `doc-url`: admin/super-admin MFA, a matching saved attachment, 60-second signed URL, and `view_document` audit. KYC/moderator roles do not gain technician access. Vendor URLs use the existing Storage RLS signing path.
- Stage changes, events, audit records, generic in-app notifications and entries in the existing phone-push outbox commit together. Private note text and public message bodies are never copied into notification previews. Push delivery uses the existing outbox worker and subscription settings.
- Notification expiry does not delete technician service history. Existing request/profile deletion relationships remain unchanged.
- Admins record updates in this release. No technician login, GPS tracking, billing, quotation approval, automatic closure or new response-time promise is introduced.

## Deployment

1. Review and back up the target database as for a normal schema release.
2. Apply `supabase/migrations/20261229170000_technician_tracking.sql` in the intended Supabase project. It adds columns, event table/indexes, RPC, private bucket/RLS, Realtime publication and cancellation compatibility. It is repeatable and does not rewrite historical statuses.
3. Deploy the backend (`doc-url`) and frontend together with the migration. The migration deliberately revokes legacy direct technician UPDATE permissions: do not leave the old admin technician UI running during the cutover. Use a coordinated release/short maintenance window for that queue.
4. Keep the existing notification-outbox worker running for phone notifications. No new environment variable or external extraction/verification API is required.
5. Verify an approved vendor and an admin with MFA can complete the flow. KYC/moderator accounts must remain unable to open technician requests.

This change does not apply SQL to production automatically. Without the migration, tracking updates fail closed and display a migration-required error.

## Tests

- `node --test tests/technician-tracking.test.js tests/technician-document-access.test.js`
- `node tests/technician-tracking.browser.mjs`
- `node tests/admin-dashboard.browser.mjs`
- `node tests/parking-booking.browser.mjs`
- `npm test`
- `npm run build`

The dedicated browser suite runs the real admin/vendor React screens against the migration in isolated PGlite PostgreSQL. It does not call production Supabase, OpenAI, GST or WhatsApp APIs. Touch checks use browser emulation; physical devices should be included in release QA.
