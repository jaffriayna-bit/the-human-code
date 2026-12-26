# Inbox audio orphan cleanup — SQL/RPC contract

Status: implementation contract only; no executable migration or worker is included here. This contract is based on the current draft schema and Edge Function source on `retention-deletion-plan`.

## Existing database facts

- `question_inbox_upload_leases.id` is the upload lease identity.
- `storage_path` is unique and records the pre-request object path.
- `expires_at` gates the existing submission RPC.
- `attached_request_id` references `question_requests(id)` with `ON DELETE SET NULL`.
- `consumed_at` is set when the lease is attached to a request.
- `submit_question_request_with_audio` locks the inbox lease row `FOR UPDATE`, then validates attachment and expiry, inserts the request, and marks the lease attached/consumed.
- Current submission RPC does not yet inspect an orphan cleanup record.

The `consumed_at IS NULL` condition is essential. After a submitted request is deleted, `attached_request_id` may become null due to `ON DELETE SET NULL`, but `consumed_at` remains populated. Such a lease must never be reclassified as an unsubmitted orphan.

## Required cleanup table invariants

Proposed table: `question_inbox_audio_cleanup` (name subject to schema review in staging).

- One row per `lease_id`; unique constraint on `lease_id`.
- Immutable `storage_path`, unique constraint on path.
- FK to `question_inbox_upload_leases(id)` with `ON DELETE RESTRICT`.
- State enum/check constraint: `quarantined`, `removal_pending`, `reconciling`, `retryable_error`, `purged`.
- `not_before`, `claim_token`, `claim_expires_at`, `attempt_count`, `last_error_code`, `last_observed_missing_at`, `last_removed_at`, `last_reconciled_at`, `created_at`, `updated_at`.
- RLS enabled; revoke all from `PUBLIC`, `anon`, and `authenticated`; grant only the service role the required table/RPC access.
- No signed upload token, access token, story text, or audio bytes in this table.

Do not add a trigger that silently deletes Storage objects. Storage I/O must remain an explicit Edge Function worker operation with retryable outcomes.

## RPC contract and mandatory lock order

### `claim_question_inbox_audio_orphans(batch_size)`

Service-role-only. For each candidate, in a single transaction:

1. Select an eligible `question_inbox_upload_leases` row using `FOR UPDATE SKIP LOCKED`.
2. Require `expires_at <= now() - quarantine_interval`, `attached_request_id IS NULL`, and `consumed_at IS NULL`.
3. While still holding that lease-row lock, insert or reclaim its cleanup row.
4. Return cleanup id, exact storage path, and a fresh claim token.
5. A reclaim after worker timeout rotates the token; stale workers cannot finalize or change state.

No cleanup claim may be created from a path supplied by the caller. The path must come from the locked lease row.

### Submission RPC change

In `submit_question_request_with_audio`:

1. Keep the existing `SELECT ... FOR UPDATE` on the inbox lease row.
2. After the lease row is locked and before inserting `question_requests`, check whether a cleanup tombstone/claim exists for that lease.
3. If any cleanup row exists (including quarantined or terminal tombstones), reject attachment. This prevents a late submission from racing a cleanup claim or reusing a path already tracked by cleanup.
4. Only when no cleanup record exists may submission continue to insert the request and set `attached_request_id` / `consumed_at`.

### Why the lock order closes the race

Both transactions must lock the same upload lease row first.

- **Submission wins:** it locks the lease, sees no cleanup record, attaches/consumes the lease and commits. Cleanup waits, then sees non-null `consumed_at` and/or `attached_request_id` and cannot claim it.
- **Cleanup wins:** it locks the lease, verifies unattached/unconsumed/expired state, inserts the cleanup record, and commits. Submission waits, then locks the lease and sees the cleanup record, so it rejects attachment.
- **Worker retry:** the claim token is checked on every state transition. A stale worker cannot overwrite a newer claim or mark an object purged.

Never lock the cleanup row first and then the lease row in one RPC while the other RPC locks the lease first; inconsistent lock order risks deadlocks.

## Edge Function worker contract

The worker receives only a cleanup id and claim token, not an arbitrary bucket path. It fetches the path from the claimed database row, then:

1. Lists/checks the exact object in Storage.
2. Removes only that exact path if present.
3. Treats list/remove errors as retryable, never as proof of absence.
4. Rechecks the exact path on later runs.
5. Records observations and transitions only when the claim token still matches.
6. Keeps the tombstone for recurring late-object detection; never drops it just because one list returned no object.

The worker must not recursively remove the `question-inbox/` prefix.

## Required acceptance criteria

- Two independent cleanup claimers cannot claim the same lease at once.
- A submission and cleanup claim racing on the same lease produce exactly one winner.
- A lease with `consumed_at IS NOT NULL` is never claimed, even if its parent request was deleted and `attached_request_id` is null.
- A stale claim token cannot update or finalize a cleanup row.
- Storage list/remove errors never cause a terminal/purged state.
- A late object appearing after an earlier successful removal is detected by a later reconciliation.
- Anonymous/authenticated browser roles cannot call claim/finalize RPCs or read/write cleanup rows.
- No production database or Storage object is used in tests.

## Release gate

This is not ready for executable SQL until a separate staging database exists and all current migrations have been applied there in order. Inspect the actual schema and function definitions in that staging database, implement both sides of the shared lock protocol together, run concurrency tests with independent DB sessions, run Supabase security/performance advisors, and verify the Edge Function worker's Storage behavior. Keep the scheduler disabled until explicit release approval.
