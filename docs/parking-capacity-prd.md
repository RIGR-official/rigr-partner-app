# Parking capacity checks

## Goal and current failure

Prevent approved parking stays from exceeding a RIGR yard's slot count on any date. This is the parking-capacity item from the feature audit, implemented in a separate PR.

The current booking form checks dates and maximum stay, and staff approve with a direct `parking_requests` update. Neither the database nor the demo adapter checks approved occupancy. Two staff sessions can approve the last slot independently. Counting every request that overlaps a whole stay would also be wrong: separate bookings on separate days can share one slot.

## Product rules

- One approved request occupies one slot at its assigned yard on every calendar date from `from_date` through `to_date`, inclusive. A same-day stay uses one slot for that day.
- Only `approved` requests occupy slots. `requested`, `declined` and `cancelled` requests do not reserve capacity. Owners may still submit requests for staff review when a yard is full; submitting a request is not a reservation.
- Approval succeeds only if there is a free slot on **every** requested date. Different yards have independent capacity. Updating an approved booking's dates or yard must pass the same check and exclude that booking's previous record from the count.
- Approval requires an assigned, active yard with positive capacity, valid finite dates, and a stay within that yard's configured maximum. Existing city-only requests remain readable and can be declined; staff must assign an active listed yard before approving them.
- Existing owner cancellation permissions remain unchanged. If an approved booking is released or removed by an already-authorized operation, its space becomes available; this feature does not introduce a new owner right to cancel approved stays.
- A capacity reduction cannot make current or future approved occupancy exceed the new slot count. Closing a yard prevents new approvals but does not silently cancel existing approvals.
- Simultaneous approvals and capacity changes must serialize at the yard, including requests made outside the normal screen. A browser-only check is insufficient.
- A failed approval leaves the request pending, preserves the staff note, displays an actionable error on that request, and sends no approval notification or audit-success event.

## Scope

1. A rerunnable SQL migration and matching fresh-install schema definitions enforce these rules at the database boundary. Use date-boundary events to calculate peak daily occupancy without expanding long stays into one row per day. Index approved requests by yard and dates.
2. The yard record acts as the transaction mutex. Approval also writes a new yard-row version so repeatable-read transactions cannot use a stale occupancy snapshot after a concurrent approval. Keep the occupancy helper internal; do not expose other owners' booking details.
3. Mirror booking/date/capacity behavior in the local demo adapter, including all-or-nothing batch writes.
4. Reuse the current parking staff queue. Show capacity errors inline, let staff choose a listed yard for legacy city requests, and explain that approval performs the capacity check. Add matching Hindi copy and a short owner-facing explanation that pending requests do not reserve a slot.
5. Add functional database tests, shared/demo tests and isolated browser coverage for failed and successful approval paths.

## Acceptance scenarios

- A one-slot yard accepts its first approval and rejects a second booking sharing any occupied date.
- Start/end dates are inclusive. Bookings on the day after a stay ends do not overlap.
- With two slots, a long stay can be approved alongside several non-overlapping short stays; peak daily occupancy, not total overlapping records, determines the outcome.
- A stay is rejected if even one date is full. Pending/declined/cancelled bookings and other yards do not consume its capacity.
- Editing an approved request does not count itself twice. Moving it to a full yard or extending it into a full date fails atomically.
- Multiple affected rows in one write cannot collectively exceed capacity. A failed write leaves every affected request unchanged.
- Two attempts for the last slot cannot both commit. Capacity reduction cannot race an approval to produce overbooking.
- Invalid date ranges, inactive/missing yards and excessive stays fail with a clear error. A legacy city request needs an assigned yard before approval; declining it continues to work.
- Staff can retry or decline after a conflict; notes remain intact, and only a confirmed successful decision reconciles queues or notifies the owner.
- Existing English/Hindi booking, map links, request history and cancellation behavior continue to work.

## Not included

Payment, paid parking, waitlist prioritization, temporary holds for pending requests, assigning numbered physical bays, booking quantities, automatic cancellations, new owner cancellation eligibility, ERPNext, or other missing/partial audit features. No parking UI redesign is required.

## Existing data and rollout

Do not alter or cancel historical records. Existing inconsistencies remain available for staff review; new approvals and reservation-changing updates must satisfy the guard. The deployment note will include a read-only occupancy check so staff can resolve pre-existing overbooking deliberately.

Apply the migration to the intended Supabase environment before deploying the updated screens. This PR does not apply production migrations, deploy, or merge itself. Keep all existing RLS and staff/owner authorization rules.

## Validation and delivery

Run focused database/demo/queue tests, existing parking and cancellation browser checks, the relevant local functional suite, and the production build. Use only disposable local fixtures, with no external providers. Record any unavailable real multi-connection concurrency check explicitly rather than treating an embedded database as proof of a race test.

Deliver the PRD, migration, implementation, tests and rollout notes together in the dedicated parking-capacity PR. Update the PR description with actual validation results before marking it ready for review.
