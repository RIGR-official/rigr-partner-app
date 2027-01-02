# Parking capacity rollout

Apply `supabase/migrations/20270102160000_parking_capacity.sql` to the intended Supabase environment before deploying the parking screens. `supabase/schema.sql` includes the same definitions for a fresh installation. The migration is rerunnable and does not rewrite bookings, reduce yard capacity, or change existing RLS permissions.

## Database behavior

Every approved request uses one slot on every date in its inclusive stay. Only approved requests count. Boundary events calculate peak simultaneous daily occupancy; there is no row-per-day expansion and no dependency on the staff queue's loaded page. An approved-yard/date change is checked again without counting that request twice.

The approval trigger locks and writes the yard row before reading occupancy. The write is intentional even when the slot total is unchanged: concurrent repeatable-read transactions otherwise retain their previous occupancy snapshot after waiting on a row lock. At read committed, a waiting approval sees the first committed reservation; at repeatable read it must retry after the write conflict. Capacity reductions use the same yard row and cannot invalidate current/future approvals. A database error rolls back the complete statement, including multi-row approvals.

Capacity conflicts use SQLSTATE `PT409` (HTTP 409 through PostgREST); malformed reservations use `22023`/`PT400`. The staff queue translates the returned message and keeps the request pending and its note intact. Notifications and success audit events follow only a confirmed update. There is no client-side success fallback if the database rejects a decision.

Legacy city-only requests remain visible. Staff select an active listed yard in the existing queue before approval. The request's existing dates must fit that yard's maximum stay. Declining and existing cancellation eligibility are unchanged. Pending requests remain requests for review, not temporary capacity holds.

## Review existing data

After applying the migration, check for invalid legacy reservations as a database administrator:

```sql
select id, owner_id, location_id, from_date, to_date
from public.parking_requests
where status = 'approved' and (
  location_id is null or from_date is null or to_date is null
  or not isfinite(from_date) or not isfinite(to_date)
  or to_date < from_date
);
```

Resolve any invalid legacy dates before running this read-only report for yards whose current or future approvals exceed capacity:

```sql
with occupancy as materialized (
  select id, name, slots,
    public.parking_peak_occupancy(id, current_date, 'infinity'::date) as peak_approved
  from public.parking_locations
)
select * from occupancy where peak_approved > slots order by name, id;

```

No automatic cancellation or backfill is included. Historical overbooking does not block unrelated current dates; unchanged approved records remain editable for notes. New approvals and changes to their reservation dates/yard must satisfy the guard.

## Verification

1. Run `node --test tests/parking-capacity.test.js tests/parking-capacity-db.test.js tests/parking-capacity-demo.test.js tests/benefit-cancellation.test.js`.
2. Run `node tests/parking-capacity.browser.mjs` and the existing parking-booking browser check.
3. Run the repository functional suite and production build.
4. The optional real PostgreSQL race test uses `RIGR_PARKING_PG_URL` pointing only to a disposable loopback database named `rigr_parking_test`. It refuses an existing parking schema and removes only the fixtures it created. CI runs this against a separate PostgreSQL service; an embedded PGlite run alone is not a multi-connection concurrency test.

This work does not apply production migrations or deploy the application. Capacity enforcement becomes active in a deployed database only after the migration is installed.
