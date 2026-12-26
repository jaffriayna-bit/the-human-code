# Pre-request voice upload orphan cleanup design

Status: design only — not deployed, not applied to any database.

## Why this is separate from request deletion

The Story / question voice flow first uploads to `question-inbox/<uuid>.<ext>`, before a `question_requests` row exists. The migration records these uploads in `question_inbox_upload_leases`. When a request is submitted, the lease is attached to that request and consumed. A request deletion job can then use the saved path.

An upload that is never submitted has no request row and is not included in a request deletion job. The current request-deletion worker inventories the request-ID folder, not the `question-inbox` prefix. Therefore an independent orphan reconciler is required.

## Non-negotiable safety rules

1. Never delete based only on `expires_at < now()`. An upload may have started before URL expiry and still be completing.
2. Never delete a lease that has `attached_request_id IS NOT NULL` or `consumed_at IS NOT NULL`. Attached files belong to the request lifecycle.
3. Never delete from SQL. Use the Supabase Storage API; SQL deletion of metadata does not remove the object. See [Supabase Delete Objects](https://supabase.com/docs/guides/storage/management/delete-objects).
4. Never infer an object's existence from a failed list call. Storage list errors are retryable failures, not proof of absence.
5. Keep a durable tombstone / reconciliation record after the first remove. A late in-flight upload may appear after an earlier empty check.
6. Use a claim token (fencing token) and conditional state transitions so a stale worker cannot finalize a newer worker's claim.
7. Do not expose these operations to browser roles. Only the service-role Edge Function worker may claim/reconcile leases.

## Proposed lifecycle (not yet implemented)

- `issued`: upload lease created before signed URL issuance.
- `attached`: submission transaction atomically attaches the lease to a request. This is not an orphan candidate.
- `quarantined`: lease is past expiry plus a conservative grace period; no deletion has happened yet. A worker claims it with a unique token and records the claim timestamp.
- `removal_attempted`: worker lists the exact path and removes it through Storage API if present. Any list/remove error leaves the record retryable.
- `reconciling`: keep the tombstone and re-list the exact path on later scheduled passes. If it reappears, remove it again. Do not treat a single missing result as final.
- `purged`: only after the configured multi-pass quiet period and final successful Storage listing confirms absence. Retain a minimal tombstone (path, lease id, final timestamps, outcome) for audit and late-object detection; do not reuse the path.

The grace and quiet-period durations must be selected from verified Storage signed-upload behavior and measured upload limits. Do not invent a short fixed delay and call it a guarantee. If the platform cannot provide a hard maximum in-flight upload duration, describe this as risk reduction with ongoing tombstone reconciliation, not an absolute guarantee.

## Claim and fencing requirements

- Candidate selection must lock the lease row (or use a single atomic SQL claim RPC) and require: unattached, unconsumed, expired beyond grace, and state eligible for claim.
- Claim writes a fresh random token, claim timestamp, and increments attempt count atomically.
- Every later update must match both lease id and current claim token.
- A stale worker whose token no longer matches must not delete metadata, mark purged, or overwrite a newer error.
- Concurrent workers must be unable to claim the same lease at the same time.
- Keep the lease row/tombstone until reconciliation is complete. Do not cascade-delete the lease row when the request is deleted if that row is needed for audit/reconciliation; confirm FK behavior before implementing.

## Required staging tests

| Test | Expected result |
|---|---|
| Unsubmitted lease, URL still valid | Not claimable |
| Unsubmitted lease, expired but inside grace | Not claimable |
| Unsubmitted lease beyond grace | Exactly one worker obtains claim token |
| Two workers claim concurrently | One token wins; other gets no claim |
| Lease attached during submission race | Claim is rejected or loses to atomic attachment; never delete attached audio |
| Upload finishes after first empty inventory | Tombstone is retained and later pass detects/removes late object |
| Storage list returns transient error | No purge state; retryable error recorded |
| Storage remove returns transient error | No purge state; retryable error recorded |
| Object already absent | Idempotent successful pass, but tombstone remains through quiet period |
| Stale worker resumes after reclaim | Old token cannot finalize or mutate the new claim |
| Same path is presented twice | Unique path constraint / tombstone prevents reuse |
| Large candidate batch | Bounded pagination and rate-limited Storage operations |

## Implementation gate

Before writing executable SQL or worker code:
- Verify current Supabase signed upload URL semantics and any maximum in-flight request duration.
- Decide whether the bucket has object versioning enabled; versioned deletes may create markers rather than erase prior versions.
- Review current table constraints, FK behavior, bucket name, and worker auth.
- Build a disposable staging project with synthetic audio only.
- Test concurrent attachment-vs-claim and concurrent worker claims against PostgreSQL.
- Verify Storage list/remove behavior with absent objects, transient errors, and late uploads.
- Run Supabase advisors and review grants/RLS before proposing any migration.

No production migration, scheduler, Storage deletion, or data change is authorized by this design document.


## Verified upload-method facts — 26 December 2026

Repository inspection confirms that this pre-request flow calls Supabase Storage `createSignedUploadUrl(path)` in the Edge Function and the browser uploads with `uploadToSignedUrl(path, token, blob, ...)`. It is a standard signed upload flow, not the TUS resumable-upload flow.

Supabase's current JavaScript reference says signed upload URLs are valid for **2 hours**: [createSignedUploadUrl reference](https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl). The migration's `begin_question_inbox_upload` currently records an expiry of **2 hours 5 minutes**, giving a five-minute margin beyond the documented token lifetime.

This verifies the URL validity window, but **does not establish a documented maximum for an upload request that began before expiry and completes after it**. Therefore:
- Keep the five-minute margin as an existing design parameter, not a proof of safety.
- Do not delete an object immediately at 2h5m.
- A staging test should begin a synthetic upload near token expiry and observe whether completion can occur after expiry, but one test cannot establish a platform-wide upper bound.
- Preserve tombstone-based repeated reconciliation; if no hard in-flight duration is documented, do not claim a mathematically guaranteed final purge time.

The separate Supabase TUS documentation says TUS upload URLs can be valid for up to 24 hours, but that flow is not what the current pre-request UI calls. Do not apply the TUS 24-hour value to this standard signed-upload path unless the implementation changes to TUS.

## Current verification blockers

- The connected project's metadata reports `ACTIVE_HEALTHY` in `ap-southeast-2`.
- Live SQL inspection of the project's schema and Storage bucket settings could not authenticate through the available read-only database connection. Bucket name, object versioning, live migration state, and live constraints remain unverified here.
- No signed URL was created and no synthetic object was uploaded or deleted during this review.
