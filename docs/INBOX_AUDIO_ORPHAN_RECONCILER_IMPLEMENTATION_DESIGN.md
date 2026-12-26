# Pre-request inbox audio orphan reconciler — implementation design

Status: design only. No migration, worker, scheduler, or Storage operation is implemented by this document.

## Scope and current flow

The pre-request audio flow is:

1. Edge Function action `question_voice_prepare` creates a UUID path under `question-inbox/`.
2. Service-role RPC `begin_question_inbox_upload` inserts a row in `question_inbox_upload_leases`.
3. Edge Function creates a standard signed upload URL with `createSignedUploadUrl`.
4. Browser uploads with `uploadToSignedUrl`.
5. `question_submit` checks the exact object exists, then calls `submit_question_request_with_audio`.
6. The submission RPC locks the lease row, checks it is not expired/attached/consumed, creates the request, and sets `attached_request_id` and `consumed_at`.

The inbox lease table currently has a unique `storage_path`, `expires_at`, nullable `attached_request_id`, and nullable `consumed_at`. Its request foreign key uses `ON DELETE SET NULL`; therefore an attached lease can later have a null request id after parent deletion. **The orphan candidate predicate must always require both `attached_request_id IS NULL` and `consumed_at IS NULL`. Never use the request id alone to decide that a lease is unattached.**

The Edge Function currently uses the standard signed upload flow, not TUS. Supabase's current standard-upload guide says signed upload URLs are created server-side and used by `uploadToSignedUrl`. The documented signed URL lifetime is two hours. The existing database lease is two hours and five minutes. That five-minute margin is not a documented maximum for an upload request that began before token expiry and finishes later.

References:
- Supabase standard uploads: https://supabase.com/docs/guides/storage/uploads/standard-uploads
- Supabase signed upload URL JS reference: https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl
- Supabase Storage delete objects: https://supabase.com/docs/guides/storage/management/delete-objects
- Current code: `supabase/functions/human-code-api/index.ts`, actions `question_voice_prepare` and `question_submit`.
- Current schema/RPC: `supabase/migrations/20261221_atomic_request_write_leases.sql`.

## Required database model

Use a dedicated cleanup/tombstone table rather than deleting or repurposing the upload lease row. Exact SQL and column types must be finalized only after applying the existing draft migrations to isolated staging and inspecting the real schema.

Required logical fields:

- Stable cleanup id and unique `lease_id` reference.
- Exact immutable `storage_path`; unique and never reused.
- State: `quarantined`, `removal_pending`, `reconciling`, `purged`, or `retryable_error`.
- `not_before` / quarantine end.
- Claim token (fresh random UUID), claim timestamp, lease/claim expiry, and attempt count.
- Last error code/message (redacted; never store signed URL tokens or audio contents).
- Last successful exact-path inventory timestamp and whether the object was present.
- First and latest successful missing observations, last removal timestamp, and terminal timestamp.
- Created/updated timestamps.

Use a restrictive foreign key to the inbox lease (not cascade delete). Keep the original lease and a minimal tombstone after object removal. Do not store audio bytes, signed URL tokens, request text, user identity, or unnecessary metadata in the cleanup record.

## State and worker protocol

### 1. Candidate quarantine

An atomic service-role-only claim RPC must lock the inbox lease row and require all of the following:

- `expires_at` is older than a conservative quarantine cutoff.
- `attached_request_id IS NULL`.
- `consumed_at IS NULL`.
- No active cleanup claim already exists for this lease.
- No prior terminal record exists for a different path/lease identity.

Create or claim exactly one cleanup tombstone using `FOR UPDATE SKIP LOCKED` (or an equivalent atomic claim). Return the exact path and a fresh claim token. Every subsequent mutation must include both cleanup id and claim token. A stale worker with an old token must be unable to update state or mark the record purged.

### 2. Serialize against submission

The submission RPC and cleanup-claim RPC must lock the same `question_inbox_upload_leases` row in the same lock order.

- If submission wins the row lock, it attaches and consumes the lease; cleanup then sees the attached/consumed values and refuses to claim.
- If cleanup wins and creates a cleanup claim, submission must detect that claim while holding the lease row lock and reject attachment.
- Do not rely on the Edge Function's object-existence list as a concurrency control. It is only an early user-facing check; the database transaction is the authority.
- The cleanup worker must never clear an active claim merely because an Edge Function request timed out. Recover claims only after a documented claim timeout and a new fenced token.

Because the lease is already expired when it becomes an orphan candidate, rejecting a late submission is consistent with the existing submission RPC's expiry rule.

### 3. Storage reconciliation

The worker uses the Supabase Storage API, never SQL, to remove the object.

For each claimed tombstone:

1. List only the exact filename in `question-inbox/` (or use an exact-path metadata lookup if verified for the deployed Storage API).
2. If present, call Storage remove for that exact path.
3. Treat list/remove errors, timeouts, rate limits, and ambiguous responses as retryable. An error is never evidence of absence.
4. Record a successful observation only after a successful Storage response.
5. Re-list the exact path on later scheduled passes. If it reappears, remove it again and restart the quiet-observation interval.
6. If absent, record a missing observation but retain the tombstone. A single missing observation is not sufficient for finalization.

Do not recursively delete the entire `question-inbox/` prefix. Do not trust a folder listing that omits an object after a transient error. Bound page sizes, retry with backoff, and cap per-run work.

### 4. Tombstone retention and late uploads

Supabase documents the two-hour signed URL validity for this standard flow, but the reviewed documentation does not establish a hard maximum for a request that started before token expiry and completes after it. Therefore a finite quiet period cannot currently be described as an absolute proof that an object will never appear later.

Required conservative behavior:

- Keep a minimal tombstone for every processed lease, including those marked `purged`.
- Continue a low-frequency exact-path reconciliation for tombstones after the initial quiet period (for example, a scheduled daily audit), rather than deleting the tombstone row.
- If a late object appears, transition back to `removal_pending`, remove it, and restart the quiet-observation interval.
- Never reuse UUID paths.
- State clearly in operational documentation that this is repeated risk-reduction and late-object detection, not a mathematical guarantee of finality unless Supabase documents a hard in-flight upper bound or the upload protocol is changed to provide one.

### 5. Retry, fencing, and observability

- Use bounded batches and `SKIP LOCKED` so multiple workers can safely operate.
- Every state write checks the current claim token.
- A worker crash leaves a recoverable claim; a later worker may reclaim only after claim expiry and must rotate the token.
- Storage failures leave the tombstone retryable and preserve the last successful observation.
- Never log signed upload tokens, access tokens, audio data, full request content, or unnecessary user identifiers.
- Record counters for claimed, removed, absent, retried, reappeared, and stale-token-rejected items. Logs should contain cleanup ids, not private content.

## Required staging acceptance tests

| Scenario | Expected behavior |
|---|---|
| Live signed URL | Lease is not claimable before expiry plus quarantine |
| Expired lease within quarantine | No claim |
| Expired unattached lease after quarantine | Exactly one tombstone claim is issued |
| Two workers claim same lease | One current claim token; the other gets no work |
| Submit wins against claim | Lease becomes attached/consumed; cleanup cannot claim |
| Cleanup claim wins against submit | Submission RPC rejects attachment while cleanup claim exists |
| Parent request later deleted | `consumed_at` remains set; `ON DELETE SET NULL` does not make lease an orphan |
| Upload finishes after first remove/missing observation | Later reconciliation finds and removes the object; tombstone remains |
| Storage list error | No absent observation and no purge transition |
| Storage remove error | Retryable state; no purge transition |
| Object absent on successful list | Record missing observation; keep tombstone through quiet period and ongoing audit |
| Object reappears after `purged` | Reopen cleanup, remove it, restart quiet interval |
| Stale worker resumes | Old token cannot change state or mark purged |
| Duplicate path or lease registration | Unique constraints reject it |
| Batch pagination / rate limit | Bounded work; retry without skipping candidates |
| Versioned bucket | Verify actual delete/version behavior and ensure old versions are not mistakenly described as erased |

## Implementation gates

Before executable SQL or worker code is written:

1. Create a separate disposable Supabase staging project. Do not use production as destructive staging.
2. Apply all draft migrations in order and inspect actual table definitions, grants, RLS, FK behavior, bucket name, bucket versioning, and Storage API behavior.
3. Confirm the current Supabase documentation for signed URL expiry and delete/list semantics; do not assume a maximum in-flight duration.
4. Implement and test the shared lease-row lock protocol in submission and cleanup claim.
5. Implement a service-role-only worker action and a scheduler only after staging tests pass.
6. Run security/performance advisors and verify the worker cannot be called by browser roles.
7. Keep the worker and scheduler disabled until explicit release approval.

No migration, Edge Function, scheduler, Storage deletion, or production data change is authorized by this design.


## Critical integration gap confirmed by source review (26 December 2026)

The current `submit_question_request_with_audio` RPC locks the `question_inbox_upload_leases` row with `FOR UPDATE`, then checks `consumed_at`, `attached_request_id`, path, metadata, and expiry. It does **not** yet check for an active orphan-cleanup tombstone/claim.

Therefore the serialization protocol described above is a required future code change, not a property of the current branch:

1. Add the cleanup/tombstone table and its unique lease/path constraints.
2. Change `submit_question_request_with_audio` so that, after it locks the inbox lease row, it also checks for a cleanup tombstone/active claim for that lease and rejects attachment if cleanup has begun.
3. Implement the cleanup-claim RPC so that it locks the same inbox lease row first, in the same lock order, then checks unattached/unconsumed state and creates/claims the tombstone in the same transaction.
4. Keep all RPCs service-role-only and test the two race orderings using two independent staging database sessions.

Until both RPC changes are present and tested, the cleanup worker must remain unimplemented/disabled. A Storage list-before-delete check is not a substitute for this database serialization.
