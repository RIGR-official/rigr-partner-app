# Benefits backend update

Parking capacity enforcement additionally requires `supabase/migrations/20270102160000_parking_capacity.sql` before deploying its updated queue. See [parking capacity rollout](parking-capacity-rollout.md) for approved-only daily occupancy rules, existing-data checks and validation.

Apply `supabase/migrations/20261224130000_benefit_cancellation_status.sql` to the intended Supabase project before deploying these cancellation changes. It updates operator/technician status constraints, replaces the existing cancellation RPC, and adds owner/created-at/id indexes for request history. Existing RPC permissions and eligible statuses are preserved.

Future operator, technician and parking cancellations are stored as `cancelled`. Historical `closed` records remain unchanged because completed services cannot reliably be distinguished from older cancellations. No historical status is inferred or rewritten.

The requests page uses owner-scoped keyset pagination, 25 rows per service, with Load more and retry controls. Equipment name/registration and parking-location name are joined to request records. The fallback supports older/demo data and requests without linked equipment. Inactive locations remain resolvable on history; the application page still lists active locations only.

Custom machine cities already use the equipment.city text column. No city migration is needed. The client saves the entered name rather than the Other option.

Validation: `node --test tests/benefit-cancellation.test.js` executes the actual migration in local PGlite and checks owner isolation, missing authentication, eligibility, repeated cancellation, preserved completed statuses and indexes. Isolated component browser checks cover 55 same-timestamp requests across three pages, existing service forms and English/Hindi layouts. Production build passes. The migration has not been applied to production by this work.
