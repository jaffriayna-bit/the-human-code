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
