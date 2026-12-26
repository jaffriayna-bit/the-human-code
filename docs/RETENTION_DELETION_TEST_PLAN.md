# Retention and deletion test plan (draft)

Status: preparation only. This plan has not been executed against production or a staging project.

## Safety boundary
- Do not deploy the Edge Function or apply the migration to production as part of these tests.
- Use a separate Supabase staging project and synthetic records only.
- Never use real participant answers, private questions, payment data, or voice recordings as test fixtures.
- Keep the deletion actions disabled until the schema migration exists in staging and all checks below pass.

## Test matrix

| Case | Setup / action | Expected result |
|---|---|---|
| Unauthenticated preview | Call `admin_retention_preview` without a bearer token | 401; no database or Storage changes |
| Invalid session | Use an expired/invalid bearer token | 401; no changes |
| Staff preview | Use an active staff account | 403; no changes |
| Staff delete | Use an active staff account with `confirm: true` | 403; no changes |
| Owner preview | Owner previews an existing scan | Dry-run response with counts; scan, answers and result remain |
| Owner preview question | Owner previews a question request with question audio and voice messages | Counts and number of audio objects reported; no changes |
| Missing record | Preview a non-existent UUID | 404; no changes |
| Invalid UUID / record type | Send malformed ID or unsupported type | 400; no changes |
| Delete without confirmation | Owner calls delete without `confirm: true` | 400; no changes |
| Unsafe audio path | Staging fixture contains path traversal or unexpected bucket path | 409; no files or rows deleted |
| Successful scan deletion | Owner confirms deletion of synthetic scan | Parent scan and FK-cascaded answers/results removed; unrelated scans remain |
| Successful question deletion | Owner confirms deletion of synthetic request with all audio types | Audio objects removed first; request and FK-cascaded messages/call/voice rows removed |
| Storage failure | Simulate Storage removal failure | Parent DB row retained; audit outcome marked failed |
| DB deletion failure | Simulate DB delete failure after Storage cleanup | Audit outcome marked failed; verify retry behavior and report missing audio cleanup |
| Audit failure | Simulate audit update failure | Response exposes audit update failure; investigate before release |
| Repeat request | Repeat preview after successful deletion | 404; no further changes |
| Completion timestamp | Complete a paid conversation through the existing owner status transition | `conversation_completed_at` is set once at transition |
| Historical completed rows | Inspect pre-migration completed requests | Timestamp remains NULL; no guessed backfill |

## Required staging checks before release
1. Apply the migration only to staging.
2. Confirm the audit table has RLS enabled and no anon/authenticated/PUBLIC privileges.
3. Confirm service-role operations can insert and update audit rows.
4. Deploy the branch Edge Function only to staging.
5. Run every test above with synthetic records and capture results.
6. Verify Storage object count and database row counts before and after each destructive test.
7. Check that the audit trail contains no question text, answer text, tracking tokens, or audio URLs.
8. Review the partial-failure case where Storage cleanup succeeds but database deletion fails; the current flow can leave a DB row whose audio has already been removed. Decide whether to implement a retryable staged deletion state before production.
9. Verify that research exports do not retain copies of deleted identifiable data outside the database.
10. Obtain explicit owner approval before any production migration, deployment, scheduled cleanup, or deletion.

## Known limitations in the current draft
- This is an owner-triggered single-record deletion path, not an automatic retention scheduler.
- The Storage removal and database delete are not one atomic transaction.
- A database delete failure after Storage cleanup can leave the request row without its audio. The audit row records failure, but an operational retry/reconciliation process is still needed.
- Existing completed requests have no reliable completion timestamp; they are intentionally not backfilled.
- The audit table is designed to retain minimal deletion metadata after the original record is removed. Confirm the applicable retention/legal basis for audit metadata before launch.


## Owner / staff access-control test matrix (pre-release)

These are test cases to execute only with synthetic test accounts in staging. They have not been run against production.

| Identity | Endpoint/action | Expected result | Data exposure / side effect |
|---|---|---|---|
| No bearer token | Any action in the admin allow-list | 401 | No data returned or changed |
| Invalid/expired token | Any admin action | 401 | No data returned or changed |
| Authenticated user with no `user_roles` row | Any admin action | 403 | No admin data |
| Inactive staff | Any admin action | 403 | No admin data |
| Active staff | `admin_retention_preview`, `admin_retention_delete`, `admin_retention_retry`, `admin_retention_job_status` | 403 | No deletion preview or mutation |
| Active staff | `admin_export_research` | 403 | No export |
| Active staff | `admin_invite_staff`, `admin_set_staff_active` | 403 | Cannot invite or change roles |
| Active staff | `admin_list` | 200 with empty reflection reports | Confirm no reflection answers/results are returned |
| Active owner | Owner-only retention actions | Allowed after required validation/confirmation | Only requested synthetic record is affected |
| Active owner | `admin_export_research` | Allowed | Only completed, consented research records; verify de-identification |
| Active owner | `admin_invite_staff` | Allowed | Creates staff invitation and staff role; verify rollback/recovery if role write fails |
| Active owner | `admin_set_staff_active` | Allowed | Only the target staff account is activated/deactivated |
| Deactivated staff after access change | Any admin action using a fresh request | 403 | Access denied immediately after role lookup |

### Database policy checks

- Anonymous (unauthenticated) SQL role cannot select, insert, update, or delete `public.user_roles`.
- Authenticated ordinary user can select only their own role row and cannot insert/update/delete role rows.
- Authenticated staff can select their own role row but cannot change any role row.
- Authenticated owner can manage role rows according to the owner policy.
- `private.current_app_role()` returns a role only for the active authenticated user's own row.
- Verify duplicate role rows are impossible for a single `user_id`; confirm the unique constraint/index before relying on `maybeSingle()`.
- Verify owner cannot deactivate or demote their own only owner account accidentally; require a tested recovery procedure before enabling staff administration broadly.

## Privacy-retention owner decision record (must be completed before public launch)

Do not invent or publish a retention duration until the owner has chosen it and the data flows/legal basis have been checked.

| Data category | Current known handling | Owner decision still required |
|---|---|---|
| Reflection answers/results | Stored in Supabase; export only includes completed reflections with explicit research consent | Retention period, deletion request handling, backups |
| Question text and tracking token | Stored for owner review and tracking | Retention period and secure deletion process |
| Voice-message audio | Stored in private Supabase Storage | Retention period, deletion timing, backup behavior |
| Call/session metadata | Stored for paid private session workflow | Retention period and purpose |
| Research export files | Export is de-identified at export, not anonymous at collection | Where files are stored, access, retention and deletion |
| Deletion job/audit metadata | Minimal metadata remains after parent record deletion | Retention period, lawful basis, access and eventual purge |
| Third-party processor data | AI and infrastructure providers may process request data depending on feature | Verify provider, fields sent, purpose, region, retention and applicable terms before disclosure |

Before changing `privacy.html`, verify the live data flow and provider contracts, then publish accurate contact details, purposes, recipients, retention periods, rights/request process, and any required legal disclosures. Do not promise deletion from backups or third-party systems unless the process is verified.


## Anonymous Auth configuration verification checklist

- Inspect Supabase Dashboard → Authentication → Sign In / Providers → Anonymous Sign-Ins.
- Record whether **Enable Anonymous Sign-Ins** is enabled or disabled; do not toggle it during this review.
- If enabled, verify CAPTCHA/Turnstile and abuse-rate-limit configuration before public release.
- Use a synthetic anonymous account in staging to verify its JWT has `is_anonymous: true` and that it cannot read or modify `user_roles` or call any owner/staff Edge Function.
- Confirm normal email/password members, owner, and future staff still work as expected.
- If anonymous sign-in is disabled, confirm normal email/password signup/login still works; do not assume disabling anonymous sign-in changes the public anon API key behavior.
- Record evidence and date. Do not store test credentials or tokens in the repository.

## Additional concurrency tests — required before staging release

| Case | Setup / action | Expected result |
|---|---|---|
| Upload prepare races with deletion | Start voice prepare while owner deletion claims the same request | Exactly one operation wins; once deletion is claimed, no new upload URL is issued |
| Previously issued upload URL | Obtain signed upload URL, then start deletion, then attempt upload and commit | Deletion accounts for the already-issued URL; no untracked orphan object remains |
| Voice commit races with deletion | Commit an uploaded object while owner deletion begins | Database claim/lock serializes operations; committed path is included in deletion job or commit is rejected |
| Active paid conversation deletion | Owner attempts deletion while request is payment_confirmed | Deletion is blocked until conversation is explicitly closed or a reviewed emergency path is used |
| Malformed processing lock | Job has is_processing=true and processing_started_at=NULL | Job is recoverable or rejected by a database constraint; never stuck indefinitely |
| New upload after path snapshot | Attempt voice upload after deletion has captured its storage paths | Upload is rejected by server-side deletion state; no orphaned object remains |

**Release blocker:** Current code snapshots Storage paths before job creation but does not share a database-enforced claim with voice upload/commit. A server-side atomic state/lock or RPC is required before relying on the saved path list.
## Atomic upload/deletion design follow-up

Design proposal: `docs/ATOMIC_UPLOAD_DELETION_LOCK_DESIGN.md`.

Implementation order once separately approved:
1. Add request deletion marker and upload lease schema in a new draft migration.
2. Add service-role-only RPCs for lease creation, upload commit, and deletion claim; use a consistent parent-row lock order.
3. Update every request-scoped upload/commit and message-write path to use the RPC/state barrier.
4. Deploy guarded upload issuance/commit before enabling deletion; wait out the maximum lifetime of legacy signed upload URLs plus safety margin.
5. Add a deletion waiting state and retryable worker that inventories Storage only after lease expiry; paginate listings and perform final reconciliation.
6. Run the parallel prepare/delete, commit/delete, pre-issued URL, expiry, message-write, Storage-failure, and rollback tests in local/staging.
7. Only then consider merge/deployment approval.

Do not implement by adding only an `is_deleting` frontend flag or by locking the row only inside the deletion Edge Function. Every server write path must share the same database-enforced lock.

## Pre-request voice-upload lease cleanup tests — added 25 December 2026

The current migration stores first-step question audio under `question-inbox/<uuid>.<ext>` before a `question_requests` row exists. Submission attaches the lease to the new request and copies its expiry into a request write lease. The deletion worker's saved-path cleanup permits the `question-inbox` folder, while its fresh folder inventory scans the request-ID folder. Therefore the attached inbox path must remain in the job's saved path snapshot and must be tested explicitly.

| Case | Setup / action | Expected result |
|---|---|---|
| Submitted inbox audio then delete | Prepare and upload synthetic audio under `question-inbox/`; submit using its lease; claim deletion before lease expiry | Job includes the exact inbox path and waits until the copied write-lease expiry |
| Inbox object removal | After `not_before`, retry deletion | Saved `question-inbox/` path is safely existence-checked and removed; request row is not deleted before Storage cleanup succeeds |
| Missing inbox object | Remove the synthetic inbox object before retry | Missing object is treated idempotently; job can proceed only after the final request-folder reconciliation succeeds |
| Unsubmitted expired inbox upload | Prepare an upload but never submit it; allow its lease to expire | No request row is created; verify a future orphan-cleanup worker can reconcile and remove the object without deleting a still-valid upload |
| Inbox path mismatch | Submit a path or metadata that differs from the registered lease | RPC rejects the submission; no request is created and no unrelated path is attached |
| Two submissions using one lease | Submit the same lease concurrently from two synthetic requests | Row lock and consumed/attached checks allow at most one request to attach the upload |

**Static review note:** the current request-deletion job does not independently sweep unattached rows from `question_inbox_upload_leases`. That requires a separate, lease-aware orphan cleanup process. Do not enable a broad bucket cleanup or delete unsubmitted audio until expiry, storage reconciliation, and race tests are implemented.


## Single active call-start lease guard — added 26 December 2026

Draft migration: `20261226_single_active_call_start_lease.sql`. These tests are mandatory in an isolated staging project after all preceding migrations are applied in order.

| Case | Setup / action | Expected result |
|---|---|---|
| Two simultaneous starts | Use one synthetic `payment_confirmed` request; invoke `begin_question_call_start` from two independent DB sessions at the same time | Exactly one receives a lease; the other is rejected as already in progress. Exactly one uncommitted `call_start` lease exists |
| Unique-index backstop | In staging, attempt a second uncommitted `call_start` lease for the same request through a controlled SQL test | Unique index rejects the duplicate even if an application-level check is bypassed |
| Different requests | Start calls simultaneously for two different synthetic requests | Both can acquire their own leases; the guard is scoped to request_id |
| Successful finalization | Acquire a lease, create a synthetic/mock room, call `finish_question_call_start` | Session is created/updated and the lease receives `committed_at`; a later start is governed by the active-session check and can be exercised after ending the session |
| Abandoned start | Acquire a lease and do not finalize it | A second start is blocked while the lease is live; no second external Daily room is created |
| Expired lease recovery | Set an unfinished lease expiry into the past in staging, then call begin again | Old lease is closed by setting `committed_at`; one new lease is issued |
| Finalize expired lease | Attempt `finish_question_call_start` with an expired lease | RPC rejects finalization; Edge Function compensating cleanup removes any room it created, or records a cleanup failure for operator review |
| Start versus deletion | Run call-start acquisition and deletion claim concurrently for the same synthetic request | Parent-row locking serializes the operations; only the operation permitted by the committed request state succeeds |
| Room creation succeeds, finalization fails | Mock Daily room creation success, then force RPC finalization failure | Edge Function attempts Daily room deletion; verify no untracked room remains and capture failure handling |

**Important limitation:** the lease is deliberately fail-closed. A failed or abandoned call start may block a retry until its 2h5m lease expires. This avoids issuing a duplicate external room while the earlier attempt's outcome is uncertain. Validate that operational trade-off before release; do not shorten the expiry without testing provider/network behavior.

**Not yet tested:** all cases above are test specifications only. The migration has not been applied to staging, no synthetic call was created, and no Daily room was created or deleted.
