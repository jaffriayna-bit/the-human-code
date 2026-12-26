# Inbox audio orphan cleanup — concurrency acceptance plan

Status: planned, not executed. The embedded PGlite suite uses one database connection and cannot prove multi-session locking.

## Required real PostgreSQL tests

Run only against a disposable isolated database with the complete ordered schema and service-role grants. Do not point tests at production.

### 1. Submission wins the upload-lease lock
- Session A begins a transaction and invokes `submit_question_request_with_audio` for a valid, unexpired lease.
- Pause A after the lease row is locked but before commit.
- Session B invokes `claim_question_inbox_audio_orphans`.
- Verify B skips/blocks on that lease and does not create a cleanup tombstone.
- Commit A; verify the lease has `attached_request_id` and `consumed_at`, and subsequent cleanup claims exclude it.

### 2. Cleanup claim wins the upload-lease lock
- Use an expired, unattached, unconsumed lease.
- Session A invokes `claim_question_inbox_audio_orphans` and holds its transaction open after it creates the tombstone.
- Session B attempts submission using the same lease.
- Commit A; verify B then sees the tombstone and rejects submission with the quarantine error.
- Verify no request row or voice-upload write lease was created by B.

### 3. Multiple cleanup workers
- Seed more eligible leases than one worker batch.
- Start two claim RPCs in separate sessions at the same time.
- Verify no lease/path is returned to both workers while a claim is live.
- Verify each claimed row has a distinct claim token and only one current token is accepted by finish.

### 4. Expired worker fencing
- Worker A claims a row and pauses.
- Let its five-minute claim expire; worker B reclaims it.
- Verify A's finish RPC returns false and B's token is the only accepted token.
- Verify the worker must re-read the authoritative path from the claim result and cannot submit a caller-chosen path.

### 5. Late Storage upload reconciliation
- Start a signed upload request before its signed URL expires, but delay completion until after a cleanup pass has observed absence.
- Complete the upload.
- Advance to the next scheduled reconciliation and verify the retained tombstone makes the path eligible for another exact-path check/removal.
- Treat Storage list/remove failures as retryable; never mark an error response as absence.

## Pass criteria

- The same upload lease row is the first lock acquired by both submission and cleanup claim paths.
- No request can attach a lease after a cleanup tombstone has been committed.
- No consumed lease is ever selected as an orphan, including after parent request deletion sets `attached_request_id` to NULL.
- Two workers cannot hold valid claims for the same cleanup row simultaneously.
- Stale/expired claim tokens cannot update cleanup state.
- Tombstones remain available for recurring reconciliation; one absence observation is not proof of permanent erasure.

## Current limits

The current PGlite test covers SQL mechanics and several state transitions, but not independent-session concurrency, real Supabase RLS/roles, or Storage semantics. Do not deploy the migration or enable a worker/scheduler until these gates are met.
