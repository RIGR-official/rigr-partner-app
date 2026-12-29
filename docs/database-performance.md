# Database operation performance

The December 2026 audit found repeated overlapping reads, list downloads used only for counts, sequential account cleanup requests, and missing indexes on common ownership/file lookups. The live dataset was small, so network round trips dominated single-query response time. No production mutation or DDL was executed during this work.

## Code changes

- The shared Supabase adapter coalesces identical concurrent reads across the app. Each subscriber receives an independent result. Completed responses are not cached. A retry more than two seconds later does not join a stalled old request. Writes, realtime events, RPCs and authentication changes invalidate overlapping reads.
- Queue badges use exact HEAD counts instead of downloading every matching ID. RLS remains enforced by Supabase.
- Owner and machine lookup queries select only the fields rendered by request cards. Other query contracts retain their existing fields.
- Writes still return confirmed database rows. Optional returning projections support smaller mutation responses where callers need only an ID.
- Technician, operator and parking decisions reconcile confirmed rows immediately, with background refresh. Failed writes never produce success state. Older reads cannot overwrite newer results.
- Realtime burst reconciliation waits 80 ms instead of up to 650 ms.
- Account cleanup uses bounded parallel batches, preserving message-before-thread and database-before-Auth ordering. Overlapping filters on the same table remain sequential. A failed batch settles before the next phase is skipped. No automatic deletion retry was added.
- Storage cleanup paginates folder listings and removes at most 1000 objects per request.

## Measured results

Controlled fixture transport with 40 ms nominal latency per request, measured on the development computer. These are not production latency promises.

| Operation | Before | After |
| --- | --- | --- |
| Eight identical simultaneous reads | 8 requests, 53 ms | 1 request, 49 ms |
| Five counts with 1001 records each | 15 requests, 151 ms | 5 HEAD requests, 51 ms |
| Independent account cleanup stages | 16 sequential requests, 764 ms | 16 bounded parallel requests, 300 ms |
| Confirmed save becomes visible | 2 round trips, 100 ms | 1 round trip, 51 ms |

Live read-only GET/HEAD measurements, three alternating rounds after connection warm-up:

| Lookup | Before payload | After payload | Median time before / after |
| --- | --- | --- | --- |
| Profile lookup | 5804 bytes | 1212 bytes | 356 / 369 ms |
| Machine lookup | 1851 bytes | 280 bytes | 351 / 331 ms |
| Pending count | 96 bytes | 0 bytes | 350 / 345 ms |

The profile read did not become faster in this small sample, despite a 79% smaller response. Machine lookup payload fell by 85%. Network variance remains significant. Fewer sequential requests and lower transferred data are the reliable gains. Actual deletion speed was tested only with isolated fixtures.

## Database migration pending deployment

The CLI-generated migration is supabase/migrations/20261229063952_query_performance_indexes.sql. It adds indexes only and does not alter RLS, grants or vendor records. The consolidated schema includes the same indexes. It was verified twice in an isolated Postgres engine, including a 10000-row equipment lookup that changes from a sequential scan to an indexed plan.

This migration has **not been applied to production**. Review and apply through the normal Supabase migration process. The script uses short lock/statement limits and ordinary CREATE INDEX for transaction compatibility. On a large live table, plan a quiet deployment or use a separately reviewed concurrent-index rollout. Indexes add write/storage overhead, so avoid indiscriminate indexing.

The live advisor also reported repeated per-row auth evaluations and overlapping policies. Those policies were deliberately left unchanged. Any policy refactor needs a separate role-by-role authorization test, following the [RLS performance guidance](https://supabase.com/docs/guides/database/postgres/row-level-security#call-functions-with-select).

## Verification

- npm test
- node tests/database-adapter.browser.mjs
- node tests/remove-user-auth.browser.mjs
- node tests/admin-dashboard.browser.mjs
- npm run build
- node scripts/benchmark-database-operations.mjs
- node scripts/benchmark-database-reads.mjs --live-readonly

The last command performs only GET/HEAD reads using server-side environment settings and outputs aggregate timings and byte counts, never vendor records or credentials. No new environment variables are required.

Advisor references: [unindexed foreign keys](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys) and [per-row auth evaluation](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan).
