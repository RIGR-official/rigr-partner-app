# Machine uploads saved as drafts

Machine editing uploads photos and ownership documents in the background once a machine draft exists. The original approved layout, corner photo removal, bounded photo pool and photo-quality settings are retained. RC, insurance and invoice bytes are not compressed.

## Lifecycle

- Waiting/preparing/uploading is local work, not a successful save. Keep the page open until **Saved to draft** appears.
- A successful upload requires both storage upload and the associated database row to be confirmed. Saved drafts survive reopening the machine form and do not appear in staff review cards or live listing previews.
- Successful files remain saved when another upload fails. Errors and Retry stay inside the relevant section. Failed files can be retried or removed; review/save is blocked while an unresolved upload remains.
- Save draft/Save changes saves machine details; it does not submit file drafts. Existing live-machine detail-change review rules remain in place.
- **Send for review** confirms the action, saves details, then calls `submit_machine_draft`. The server verifies ownership, promotes saved file drafts, checks completeness and submits in one transaction. Incomplete submissions roll back all promotions. Repeating a completed request does not reupload files.
- Approved photos remain locked. Replacement ownership drafts use separate rows; the approved original remains until a reviewer approves the replacement. Removing a draft cannot remove the approved original.
- Existing staff creation retains its explicit Save/approval workflow, saved draft reuse and per-file retry. Explicit staff approval of a live revision also locks its newly approved photos and promotes its replacement proof.
- There is no IndexedDB/localStorage file copy, service-worker upload or guarantee that an in-progress browser request finishes after the page/browser closes. Confirmed server drafts are durable.

## Deployment

Apply `supabase/migrations/20261225120000_machine_background_drafts.sql` to the target Supabase database **before deploying/testing this frontend**. It introduces `is_draft`, excludes drafts from readiness, protects approved originals and adds the owner-checked submission RPC. Existing rows default to non-draft and are not removed or rewritten. The migration is prepared here; it has not been applied to production.

The schema snapshot includes the same definitions. Any other application sharing these tables should explicitly write `is_draft: true` for background draft uploads and use the submission RPC; file row changes no longer automatically submit machines.

## Verification

- `node --test tests/machine-background-drafts.test.js`: executes the actual migration with PostgreSQL in PGlite; covers incomplete rollback, permissions, draft deletion, duplicate draft cleanup, approved-file preservation, explicit submission, repeat submission and staff approval.
- `node tests/machine-upload-feedback.browser.mjs`: real React components and photo preparation in Edge, with isolated network/database fixtures; covers automatic background uploads, form remount, cancellation, explicit submission, storage/row failures, partial retries, deletion rollback, limits, locked photos, staff creation, English/Hindi and 320/390/768/1280px widths.
- `npm test` and `npm run build`: broader regression suite and production bundle.

No production account or document bucket is mutated by these tests.
