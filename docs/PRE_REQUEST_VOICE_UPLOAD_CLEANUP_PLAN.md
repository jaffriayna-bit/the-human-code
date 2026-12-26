# Pre-request Voice Upload Cleanup — Implementation Plan

Status: design only; not deployed or applied to Supabase.

## Current behavior

- `question_voice_prepare` creates a row in `question_inbox_upload_leases` before issuing a signed Storage upload URL.
- The lease expiry is set to 2 hours 5 minutes.
- `question_submit` attaches the lease and creates a request-scoped write lease in one database transaction.
- The inbox lease table has an expiry index for rows with no attached request and no consumed timestamp.
- There is currently no cleanup worker/action for expired unattached inbox uploads. A failed signed-URL creation can also leave a lease row without an object.

## Required safety rules

1. Never process a lease unless `attached_request_id IS NULL`, `consumed_at IS NULL`, and `expires_at < now()`.
2. Claim candidates atomically in PostgreSQL (for example, `FOR UPDATE SKIP LOCKED`) so two workers cannot clean the same lease concurrently.
3. Keep the claim/lock separate from the upload lease's expiry. Do not extend or shorten the signed URL validity.
4. Before Storage removal, verify the path is exactly one generated `question-inbox/<uuid>.<allowed-extension>` path and that it is not referenced by any `question_requests.question_audio_path` row.
5. Treat a missing Storage object as an idempotent success; treat Storage API errors as retryable and retain the lease row with an error/attempt record.
6. Delete the lease row only after the object is confirmed absent and the database re-check still proves it is unattached and unconsumed.
7. If an upload becomes attached between candidate discovery and deletion, abort cleanup. The database claim must serialize against `submit_question_request_with_audio` by locking the lease row.
8. Use bounded batches and pagination; do not list or delete the entire bucket.
9. Restrict execution to the service role and owner-authorized maintenance path. Do not expose arbitrary storage paths to clients.
10. Add observability: attempted, deleted, already-missing, skipped-attached, and failed counts, without logging audio content or signed URLs.

## Recommended implementation sequence

1. Add migration support for a cleanup claim state (or a separate cleanup-attempt table) and a service-role-only claim/finalize RPC pair.
2. Add an owner-only Edge Function maintenance action that claims a small batch, removes only claimed objects, then finalizes each row.
3. Add retry handling for transient Storage errors and a hard cap per invocation.
4. Add tests for: unexpired lease, expired missing object, expired existing object, attached lease, concurrent submission, concurrent cleanup, invalid path, Storage failure, and retry after partial success.
5. Run the migration in a disposable PostgreSQL/Supabase test project and verify constraints, function permissions, locking, and rollback before any production application.

## Important related review findings

- The current request deletion claim waits on uncommitted request-scoped write leases, but the pre-request inbox lease is not yet included in that worker path. The cleanup flow must therefore operate only on unattached inbox leases and must not overlap attached request deletion.
- Call-join leases currently last 2 hours 5 minutes while Daily meeting tokens are created for 1 hour. This is conservative for deletion safety but delays deletion longer than token expiry; align the lease with the actual token expiry plus a documented safety margin in a later reviewed change.
- The existing Deno check does not validate PostgreSQL syntax or runtime behavior.

## Release gate

Do not apply this migration or merge the draft PR until the cleanup flow is implemented, PostgreSQL validation passes, and the concurrency/retention tests above pass.


## Follow-up implementation review (24 December 2026)

The current Edge Function confirms the exact integration points:

- `question_voice_prepare` creates the inbox lease with `begin_question_inbox_upload`, then calls Storage `createSignedUploadUrl(path)`. If signed URL creation fails, the lease row remains until expiry; the cleanup worker must handle this case.
- `question_submit` commits the audio through `submit_question_request_with_audio`; the database transaction locks and consumes the lease while attaching the request. Cleanup must use the same row-level lock so it cannot race this submission.
- The existing retention deletion worker is an owner-triggered request/scan deletion flow, not a scheduled maintenance worker. Its `processDeletionJob` uses an application-level stale-processing timestamp claim and Storage inventory reconciliation. It should not be reused as an inbox-lease sweeper without a separate atomic SQL claim protocol.
- The existing admin action allowlist and owner-role guard are suitable integration patterns, but a maintenance action should be owner-only and must not be exposed to staff or anonymous callers.
- The request-deletion preview counts request audio and voice messages, while the actual transactional claim is responsible for accounting for active upload leases. Keep inbox cleanup separate from request deletion so an attached or consumed lease is never swept as an orphan.

### Required concurrency protocol before implementation

1. SQL claim function selects only rows where `expires_at < now()`, `attached_request_id IS NULL`, and `consumed_at IS NULL`, using `FOR UPDATE SKIP LOCKED` and a bounded batch size.
2. Claim state must be persisted before returning paths to the Edge Function. A claim lease/expiry is needed so a crashed worker does not strand rows indefinitely.
3. Submission and cleanup must serialize on the same lease row. Submission must reject a lease currently claimed for cleanup; cleanup must re-check all eligibility predicates after acquiring the row lock.
4. Before Storage removal, verify the exact `question-inbox/<uuid>.<allowed-extension>` path and verify no `question_requests.question_audio_path` references it.
5. Storage object-not-found is treated as already cleaned; transient Storage errors release/expire the claim for retry. Do not delete the database lease row until Storage absence is confirmed and the reference/eligibility check is repeated.
6. Batch results contain only aggregate counts and opaque lease IDs; never return or log audio, signed upload tokens, or signed URLs.

### Current release status

This remains a design/review note only. No cleanup SQL, Edge Function action, scheduled trigger, or database change has been added. The current project has not been PostgreSQL-validated. Do not merge or deploy until concurrency tests cover prepare-vs-cleanup, submit-vs-cleanup, worker-crash recovery, Storage failure/retry, and idempotent repeated execution.


## SQL protocol design (review draft, not executable migration)

Inspection of the current migration confirms that `question_inbox_upload_leases` has no cleanup state, and `submit_question_request_with_audio` locks the lease row before attaching it. The following is the proposed contract for the next schema change.

### 1. Add fenced cleanup-claim fields

Add nullable fields to `question_inbox_upload_leases`:

- `cleanup_claim_token uuid`
- `cleanup_claim_expires_at timestamptz`
- `cleanup_attempt_count integer not null default 0`
- `cleanup_last_error text null` (short, sanitized operational category only; no signed URLs or audio data)

Add a partial index over `expires_at` for unattached, unconsumed rows that are eligible for cleanup. Keep RLS enabled and direct table access revoked from `public`, `anon`, and `authenticated`; grant only the trusted service role the table access needed by the Edge Function.

### 2. Claim RPC contract

An owner-authorized Edge Function calls a service-role-only RPC with a small bounded batch size. In one transaction, the RPC:

- selects rows with `expires_at < now()`, no attachment, no consumption, and no `question_requests.question_audio_path` reference;
- locks candidates with `FOR UPDATE SKIP LOCKED`;
- assigns a fresh random claim token, a short claim expiry, and increments the attempt count;
- returns only lease ID, storage path, and claim token to the trusted Edge Function.

The RPC must clamp the requested batch size to a conservative maximum (for example, 25) rather than trusting caller input. It must never claim a row with an active claim unless that claim has expired. Reclaiming an expired claim replaces its token, which fences the old worker from finalizing the row.

### 3. Submission must reject cleanup-claimed leases

Update `submit_question_request_with_audio` to keep its existing `SELECT ... FOR UPDATE` and reject a lease whenever `cleanup_claim_token IS NOT NULL`. This is deliberately conservative: even an expired claim blocks submission until a cleanup worker either releases it or completes it. The worker's reclaim path can replace an expired token, but no user submission can race cleanup.

The lock establishes the ordering:
- If submission locks and attaches first, the cleanup claimant later sees `attached_request_id` / `consumed_at` and skips it.
- If cleanup claims first, submission later sees the claim token and fails safely without creating a request.

### 4. Storage removal and finalization

For each claimed lease, the worker must:

1. Revalidate the exact inbox path format and claim token.
2. Re-check that the lease is still expired, unattached, unconsumed, and not referenced by any request.
3. Attempt removal of the single object. Treat a confirmed missing object as success; treat other Storage errors as retryable.
4. Re-check the lease and request reference after Storage removal.
5. Call a finalize RPC that deletes the lease row only when the claim token still matches and all eligibility predicates still hold.

If Storage removal fails, call a release/failure RPC conditioned on the same claim token. Clear the claim, preserve the lease row, and store only a sanitized error category. If the Edge Function crashes, the claim becomes reclaimable after its expiry. Finalization and failure updates must be conditional on the current token so a stale worker cannot overwrite a newer worker's state.

### 5. RPC privilege boundary

All claim, finalize, and failure/release functions should be `SECURITY INVOKER`, use an empty `search_path`, and be executable only by `service_role`. Do not introduce a `SECURITY DEFINER` function in the exposed `public` schema for this worker. The Edge Function must separately enforce the existing owner-only role check before invoking the RPCs.

### 6. Tests required before merge

- Expired unattached lease is claimed once; concurrent claimant skips it.
- Unexpired lease is not claimed.
- Attached/consumed lease is never claimed.
- Existing request path reference blocks claim and finalization.
- Submit wins row lock: cleanup skips attached lease.
- Cleanup wins row lock: submission rejects claimed lease and creates no request.
- Expired worker claim is reclaimable with a new token; old token cannot finalize or release it.
- Storage missing-object result is idempotent success; transient Storage failure retains the lease for retry.
- Batch size is clamped; repeated runs are bounded and safe.

This design is not yet SQL or a deployable implementation. A real migration must be generated through the Supabase CLI workflow, then tested against a disposable PostgreSQL database before the branch is considered merge-ready.


## Edge Function integration findings (24 December 2026)

The current `human-code-api/index.ts` confirms:

- `question_voice_prepare` generates a UUID-based `question-inbox/<uuid>.<extension>` path, calls `begin_question_inbox_upload`, then calls `createSignedUploadUrl(path)`. If Storage URL creation returns an error, the handler throws and leaves the pre-request lease for later expiry cleanup.
- `question_submit` validates the path, MIME, duration and lease UUID, checks that the object exists in Storage, then calls `submit_question_request_with_audio`. The SQL function locks the lease row and atomically attaches/consumes it.
- The cleanup action should be added beside the existing owner-only `admin_retention_*` actions, but should have its own narrowly scoped action name and response schema. Do not piggyback on request-deletion jobs.
- The prepare handler currently returns the lease expiry to the client, but the actual signed-upload token expiry is not explicitly configured in this call. Do not assume it is exactly equal to the database lease duration; verify the Supabase Storage API's current default/limits before changing either window.

### Recommended implementation order

1. Create a local disposable Supabase/Postgres environment and generate the migration through the Supabase CLI workflow. Do not invent a migration filename or apply anything to the connected production project.
2. Add claim-token columns and service-role-only `SECURITY INVOKER` RPCs for claim, release/failure, and finalize. Keep all RPC search paths empty and revoke execution from public roles.
3. Update `submit_question_request_with_audio` to reject a lease with an active cleanup claim while retaining its existing row lock.
4. Add an owner-only Edge Function maintenance action with a hard-coded/constrained batch limit, strict path validation, per-object Storage removal, and token-fenced RPC calls.
5. Add tests for SQL concurrency and Edge Function Storage behavior, including missing objects and transient failures.
6. Run the migration and tests only in the disposable environment; inspect SQL and security advisors; run relevant Deno checks and GitHub Actions on the branch.
7. Only after all gates pass, prepare a reviewable PR update. Production migration, function deployment, and PR merge remain separate actions requiring explicit approval.

No executable SQL or Edge Function change is included in this follow-up note.


## Verified Storage upload timing caveat (24 December 2026)

Current Supabase Storage documentation confirms that `createSignedUploadUrl()` upload URLs are valid for **2 hours**. The current database inbox lease is **2 hours 5 minutes**, so it has a 5-minute nominal margin. However, Supabase's current Upload FAQ explicitly says a signed upload may still complete after token expiry when the final request was initiated and verified before expiry.

Consequences:

- The 5-minute lease margin is **not** proof that no upload can still be in flight when a lease becomes eligible.
- Do not immediately delete a lease row merely because the Storage object is absent during the first cleanup attempt.
- A missing-object result must leave a minimal tombstone/reconciliation record, with a later recheck after a documented quarantine interval. Do not let the first missing-object observation finalize the lease.
- The quarantine interval must be selected only after verifying the app's maximum audio size, upload method, network/retry behavior, and any applicable Storage request-duration limits. Current docs establish the 2-hour token validity and the in-flight completion caveat, but do not establish a universal maximum completion delay.
- If no defensible maximum in-flight completion window can be established, keep missing-object leases in a retryable tombstone state rather than claiming deterministic cleanup. A later sweep must still detect and remove an object that appeared after an earlier absence check.

References reviewed:
- Supabase JavaScript `createSignedUploadUrl` reference: signed upload URLs are valid for 2 hours.
- Supabase Storage Upload FAQ (updated 29 November 2026): a signed upload can complete after expiry if its final request was initiated and verified before expiry.

This timing caveat is a release blocker for the cleanup worker. It supersedes any earlier assumption that the 2h5m lease expiry alone makes an absent object safe to forget.
