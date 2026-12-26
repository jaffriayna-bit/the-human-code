# Inbox audio orphan cleanup — draft implementation status

Updated: 26 December 2026

## Current branch state

The branch contains a **draft-only** migration:

- `supabase/migrations/20261226_inbox_audio_orphan_cleanup.sql`

It defines:
- A restricted tombstone table with a unique lease and immutable storage path.
- A service-role-only claim RPC that locks the upload lease first and uses `FOR UPDATE SKIP LOCKED`.
- A submission RPC replacement that checks for any tombstone after locking the same upload lease row.
- A fenced finish RPC that rejects stale/expired claim tokens.
- Retryable failure state and recurring reconciliation: a successful exact-path absence observation marks a row `purged` temporarily, but schedules another check after 24 hours.

The draft uses a 24-hour quarantine after the existing upload lease expiry and a five-minute worker claim lease. These are conservative operational defaults, not proof that an in-flight upload cannot finish later.

## Not implemented

- No Edge Function action invokes the claim/finish RPCs.
- No Supabase Storage list/remove call exists for this cleanup flow.
- No scheduler, cron job, or background worker is enabled.
- No cleanup table or RPC has been deployed to Supabase.
- No production rows or Storage objects have been read, modified, or deleted.

## Validation

The branch adds an embedded PGlite test for SQL mechanics: claim creation, stale-token rejection, retryable error handling, token rotation, remove-then-missing observations, tombstone-based submission rejection, consumed-lease exclusion after parent deletion, and execute grants.

PGlite is a local embedded PostgreSQL-compatible engine. It does **not** establish:
- exact parity with the deployed Supabase schema/extensions/roles;
- concurrent behavior across independent database sessions;
- Supabase Storage API behavior, object versioning, or late in-flight uploads;
- RLS behavior in a real Supabase project.

## Required next release gates

1. Run all branch CI tests and fix failures.
2. Review this migration against the complete, ordered draft schema and confirm every referenced table/column/function.
3. Add independent-session concurrency tests for the submission-vs-claim race and multiple claimers.
4. Only when a genuinely free isolated Supabase-compatible database is available, validate grants, RLS, FK behavior, and advisors there. Do not create a paid Supabase branch/project.
5. Implement the worker only after the database protocol is validated. It must fetch the object path from the claimed row, remove only that exact path, treat API errors as retryable, and retain tombstones for recurring late-object checks.
6. Keep scheduler and production deployment disabled until explicit approval.

**Never describe a single successful Storage absence check as permanent erasure.** The tombstone is intentionally retained so a late object can be detected and removed in a later pass.
