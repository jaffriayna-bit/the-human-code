# Retryable deletion draft — static review

Date: 2026-12-20
Branch: `retention-deletion-plan`

## Added in this branch

- `privacy_deletion_jobs` migration draft with RLS enabled and direct client privileges revoked.
- Owner-only `admin_retention_retry` and `admin_retention_job_status` actions.
- Job creation captures validated Storage paths server-side; retry requests cannot supply or replace paths.
- Retry re-reads the saved job and resumes from its stored state.
- Storage objects are checked for existence before removal to support retry after a crash between removal and state persistence.
- Completed jobs return an already-completed result on repeated calls.
- Retry requires explicit confirmation.

## Static checks

The following source-level checks passed:
- New actions are in the admin allow-list.
- Retry and status actions require owner role.
- Storage paths are persisted when the job is created.
- Retry reads stored paths from the job record.
- Existence check occurs before each Storage removal.
- Database deletion resumes from `storage_removed`.
- Completed job retry reconciles the linked audit outcome before returning an already-completed response.
- If audit reconciliation fails, the response explicitly reports that the deletion is complete but audit reconciliation remains required.
- Failure handling checks whether job and audit failure metadata were persisted and exposes boolean persistence results plus a recovery-required flag.
- Retry requires explicit confirmation.
- Client-supplied Storage paths are not accepted by retry.
- A partial unique index permits only one unfinished job per record type/record ID.
- The delete endpoint checks for an existing unfinished job and returns its ID/state instead of creating another.
- If two requests race after the pre-check, the unique index prevents the second insert; the endpoint looks up and returns the existing job.

## Automated type check

- GitHub Actions run `50637946264` completed successfully.
- Job `deno-check` and step `Type-check Human Code Edge Function` both completed with `success`.
- Command: `deno check supabase/functions/human-code-api/index.ts`.

## Not verified

- Supabase schema migration execution.
- Actual Storage list/remove semantics and consistency.
- Concurrent execution and stale-lock recovery under real load (the unique index is a database-level safeguard, but runtime race behavior still needs staging verification).
- Foreign-key cascade behavior.
- Runtime behavior when audit/job state updates fail; source now exposes persistence failures and retries audit reconciliation for completed jobs, but these paths still require staging fault-injection tests.
- Authentication and owner/staff behavior with real test accounts.

## Important limitations

This remains a draft. The job claim uses a five-minute stale-processing threshold; concurrent and crash-recovery behavior must be tested in staging. If a process crashes while a job is marked processing, recovery waits for the stale threshold. Storage listing behavior for missing objects must be verified against the actual bucket.

The job and audit tables intentionally retain limited metadata after record deletion. Their own retention period and lawful basis must be documented before launch.

## Safety status

No production migration was applied, no Edge Function was deployed, no cleanup schedule was enabled, and no production data was changed or deleted.


## Additional privacy and project security review — 2026-12-20

### Retention and privacy notice
- The owner status transition to `conversation_completed` sets `conversation_completed_at`; this supports future retention calculations for newly completed conversations.
- Existing completed requests are not backfilled with guessed timestamps. The migration correctly leaves the new timestamp NULL until an owner-reviewed historical decision is made.
- The public `privacy.html` still states that a specific retention period and self-service deletion workflow have not been published. It also does not name all third-party processors or describe their data-processing roles. Do not silently change this public notice until the owner approves actual retention periods and processor disclosures are verified.
- The deletion audit and job tables retain metadata after the user record is deleted. Their retention period and lawful basis remain an owner decision.

### Current Supabase advisor warnings (read-only check)
- `public.user_roles` has RLS policies flagged for anonymous access, including `owner can manage roles` and `users can read own role`. Review the exact policy expressions and grants; do not assume the warning proves unauthenticated role escalation.
- Leaked password protection is disabled in Supabase Auth.
- `public.user_roles` has multiple permissive authenticated SELECT policies, flagged as a performance/policy-maintenance warning.
- No settings or policies were changed as part of this review.

### Remaining release blockers
- Review and, if appropriate, tighten the `user_roles` policies after inspecting their exact SQL and intended access model.
- Owner decision and implementation for deletion-job/audit metadata retention.
- Verify and disclose third-party processors and data flows in the public privacy notice.
- Staging runtime tests for Storage, FK cascades, concurrency, crash recovery, and audit-write failures.
- Owner approval of retention periods and historical completed-record handling.


### Detailed `user_roles` policy inspection — read-only

The live database was inspected using read-only catalog queries. No policies, grants, functions, or settings were changed.

- RLS is enabled on `public.user_roles`; FORCE RLS is not enabled.
- The only two policies are:
  - `owner can manage roles`: `authenticated`, command `ALL`, both USING and WITH CHECK require `private.current_app_role() = 'owner'`.
  - `users can read own role`: `authenticated`, command `SELECT`, USING requires `user_id = auth.uid()`.
- The table has CRUD table grants for `authenticated`, but RLS still governs which rows/actions are permitted. No table grants were found for `anon` or `PUBLIC`.
- `private.current_app_role()` is SQL, STABLE, SECURITY DEFINER, owned by `postgres`, and uses an empty search_path. Its body only selects the active role for `auth.uid()` from `public.user_roles`.
- Function EXECUTE is granted to `authenticated`; the privilege check returned false for `anon` and `service_role`.
- Current role distribution query returned one active `owner` row and no other role rows.

#### Interpretation and caution

The Supabase advisor warning is consistent with Supabase anonymous Auth users receiving the `authenticated` database role: such a user may satisfy the `users can read own role` policy for their own row, but the inspected policy does not grant them access to other users' rows or permission to manage roles. The owner policy still requires the caller's active app role to be `owner`. This is a limited self-row exposure, not evidence from these checks of anonymous owner access or role escalation.

The multiple-permissive-SELECT warning is confirmed: an authenticated owner matches both SELECT policies. This is redundant policy evaluation for owners, not by itself proof of unauthorized access. Consider consolidating policies only after regression tests.

#### Recommended next checks (no changes made)

- Verify whether anonymous Auth sign-ins are intentionally enabled; if not needed, consider disabling them in a separately approved settings change.
- Test the policy matrix with synthetic accounts: anonymous Auth user, ordinary authenticated user, owner, and future staff account.
- Confirm the owner role-management UI and backend remain owner-only.
- Consider whether the authenticated user needs direct table SELECT at all; do not revoke grants until the app's role bootstrap and owner workflows are tested.


### Owner/staff access review and test preparation — 2026-12-20

- Edge Function admin actions first validate a bearer token with Supabase Auth, then require an active `owner` or `staff` row in `user_roles`.
- Retention preview/delete/retry/status, research export, staff invitation and staff activation changes each have explicit owner-only checks in the Edge Function.
- `admin_list` returns an empty reflection report list to staff; this is intended to prevent staff access to reflection records.
- Live catalog inspection confirms `user_roles.user_id` is the primary key, so a user cannot have duplicate role rows. The role CHECK constraint permits only `owner` and `staff`.
- A synthetic-account owner/staff/ordinary-user access test matrix and privacy-retention decision record were added to `docs/RETENTION_DELETION_TEST_PLAN.md`.
- These are source/catalog checks and test preparation only. No synthetic test accounts were created and no live access-control test requests were run.


### Anonymous Auth usage/configuration check — read-only

- The inspected frontend authentication files (`auth.js`, `app.js`, and the owner login block in `index.html`) use email/password sign-up and sign-in. No `signInAnonymously()` call or anonymous-session flow was found in those inspected files.
- A read-only aggregate query of `auth.users` returned two email-provider accounts and zero anonymous accounts at the time of inspection.
- This does **not** prove the Supabase Dashboard's **Enable Anonymous Sign-Ins** toggle is disabled. The available project connector did not expose the Auth configuration value, so the toggle remains unverified.
- Current security advisor still reports the anonymous-access policy warning and leaked-password protection disabled. Do not treat zero existing anonymous accounts as proof that anonymous sign-in cannot be created in future.
- Recommendation: verify the Auth → Providers → Anonymous Sign-Ins toggle directly in the Supabase Dashboard. If the app does not need anonymous sessions, the owner can decide whether to disable it in a separately approved settings change. Do not change it as part of this review.
- Supabase documentation confirms anonymous Auth users use the Postgres `authenticated` role, unlike requests made with the public anon key. Therefore the policy warning should be evaluated against the actual Auth toggle and the RLS policy expressions, not conflated with public anon-key access.


### Follow-up failure-path review

- Deletion job creation failure now checks whether the associated audit failure outcome could be persisted.
- The response exposes `audit_state_saved` and `recovery_required` rather than silently ignoring an audit-write failure.
- If the post-conflict lookup itself fails, the response explicitly reports that both the job creation and lookup need owner review.
- This is a source-level safeguard only. Fault-injection/runtime tests are still required to validate behavior under actual database failures.
- The job processor writes the audit outcome before marking the job `deleted`; if the final job update fails after audit says deleted, the job remains in `storage_removed` and a retry will re-run idempotent Storage checks and parent deletion, then reconcile the audit again. Confirm this behavior against actual FK and Storage semantics in staging.


### Repeatable source-level regression checks — 2026-12-20

Nine source/migration assertions were executed against the current branch files:

1. Owner-only guard present for retention actions — PASS.
2. Explicit confirmation required for deletion — PASS.
3. Explicit confirmation required for retry — PASS.
4. Retry loads the persisted job — PASS.
5. Partial unique index for unfinished jobs — PASS.
6. RLS enabled on deletion-job table — PASS.
7. Direct table access revoked from anon/authenticated roles — PASS.
8. Audit failure persistence is surfaced in the response — PASS.
9. Completed retry includes audit reconciliation — PASS.

Result: **9/9 source-level assertions passed**.

These checks inspect source text and migration definitions only. They do not execute the SQL migration, call the Edge Function, test Storage, or prove concurrency/crash behavior. Runtime integration and fault-injection tests remain release blockers.

### Additional concurrency and in-flight upload findings — 2026-12-20

A further source-level review found a release-blocking race that is not covered by the current unique-job index:

- The admin deletion action snapshots a question request's audio paths and voice-message paths before creating the job.
- Existing voice upload/commit endpoints accept uploads while a question request is in payment_confirmed status.
- The deletion action does not currently reject an active paid request or establish a shared lock with voice upload/commit.
- Therefore, a voice upload/commit can race with the deletion snapshot. An object created or committed after the path snapshot may not be in the job's saved storage_paths; the parent row may then be deleted and cascade the voice-message metadata, leaving an orphaned Storage object.
- Required fix before staging release: introduce a server-enforced deletion state/lock checked by voice prepare and commit, and atomically claim/close the parent record before taking the final Storage-path snapshot. The claim must be transactionally serialized with upload/commit, for example through a database RPC. Do not rely only on a client-side disabled button.
- Also test an upload URL issued before deletion but committed after deletion begins. The design must account for already-issued signed upload URLs as well as new prepare requests.

A smaller lock-recovery edge case also needs explicit handling: the claim predicate recovers a stale processing_started_at, but a malformed row with is_processing=true and processing_started_at IS NULL would not match either current claim condition. Add an explicit null-timestamp recovery branch or enforce a database constraint that makes this state impossible.

No code or production settings were changed for these findings. They are documented as blockers pending a reviewed design.
### Atomic upload/deletion design prepared — 2026-12-20

- Added `docs/ATOMIC_UPLOAD_DELETION_LOCK_DESIGN.md` as a design-only proposal.
- The proposal uses a shared parent-row transaction lock for upload lease creation, upload commit, and deletion claim.
- It explicitly accounts for signed upload URLs that remain valid for two hours, existing URLs during rollout, active paid-session handling, and a final paginated Storage inventory/reconciliation pass.
- It proposes a waiting state rather than holding an Edge Function open while signed URLs expire.
- It includes text-message/child-row write paths and a same-order row-locking rule.
- No application code, SQL migration, production database, Storage object, or project setting was changed. The race remains open until implementation and staging verification.

### Atomic request write-lease migration draft — static inspection

Added `supabase/migrations/20261221_atomic_request_write_leases.sql`. Ten source-level assertions passed:

1. Lease table RLS enabled.
2. Direct lease-table client access revoked.
3. Voice upload lease RPC locks parent request.
4. Voice commit RPC checks deletion marker.
5. Text-message RPC serializes on parent request.
6. Call-start lease RPC exists.
7. Deletion claim creates audit + job and marks parent within one transaction.
8. Active paid conversation deletion is blocked.
9. Deletion-claim RPC execution granted to service_role.
10. Design document maps current direct-write integration points.

**Scope limitation:** These are textual assertions over the draft SQL and design only. PostgreSQL has not compiled or executed this migration; RPC grants, lock behavior, transaction rollback, schema compatibility, and concurrency remain unverified. The Edge Function still uses its old direct-write paths and has not yet been updated to call these RPCs. Do not apply the migration or enable deletion until that integration and local concurrency tests are complete.


### Edge integration preparation — 2026-12-20

A further review confirmed the current Edge Function still uses direct database writes for voice-message insertion, conversation-message insertion, call-session creation, owner request status updates, and deletion-job creation. These paths have **not** yet been switched to the new RPCs.

One migration-level improvement was made: the atomic deletion-claim RPC now snapshots the request's question-audio path and committed voice-message paths while holding the parent-row lock, and records a waiting state when an uncommitted lease has a future expiry.

**Still unresolved before Edge integration can be considered complete:**
- Voice prepare must call the lease RPC before signed URL creation and return the lease ID to the client.
- Voice commit must receive/verify that lease ID and call the commit RPC; existing frontend payload compatibility must be checked.
- Call start must acquire a lease before Daily room creation and finalize through the RPC, with compensating cleanup if finalization fails.
- Both text-message actions and owner status update must use their corresponding RPCs.
- The deletion action must use the atomic claim RPC instead of the current separate audit/job inserts.
- The deletion worker must enforce `not_before`, use a fresh paginated Storage inventory, perform final reconciliation, and recover waiting jobs safely.
- Legacy signed URLs issued before guarded deployment need a rollout grace period.
- The migration has not been applied or compiled against PostgreSQL. All integration remains draft-only.

No production function, migration, or database was deployed or changed.


## Pull-request CI recheck — 24 December 2026

- Current PR head at the time of this check: `85ddf249f090c167703667e2841bf39ad69798e9`.
- GitHub Actions run **#82** for this head completed with conclusion **success**.
- Workflow: `Edge Function type check`; job: `deno-check`.
- This confirms the current Edge Function entrypoint passes the configured Deno type-check workflow at this PR head.
- It does **not** execute either SQL migration, validate PostgreSQL syntax/locking, exercise Supabase Storage, or prove retry/concurrency behavior.
- The PR currently changes 13 files, including the app frontend, Edge Function, two retention/deletion migrations, and the three upload/write-lease migration files. All remain branch-only review changes.

### Current release boundary

The PR is still open and draft. The connected Supabase project metadata reports `ACTIVE_HEALTHY`, but the latest project issue-check response marked security, performance, and health checks unavailable because the project was reported hibernated. Therefore this recheck does not establish a clean live security/advisor result.

No migration was applied, no Edge Function deployed, no scheduled cleanup enabled, and no production records or Storage objects changed by this CI recheck.


## Request-body parser regression CI — 24 December 2026

- PR head: `dd5418d62159059a47c0630dbb8619bd788d8e04`.
- GitHub Actions run **#97** (run ID `51648554141`) completed successfully.
- Deno Edge Function type-check: **success**.
- Bounded JSON request parser test step: **success**.
- The test suite now covers valid JSON, malformed JSON, invalid UTF-8, declared oversize, streamed oversize without Content-Length, malformed Content-Length, exact configured byte limit, and a body whose actual streamed size exceeds an understated Content-Length.
- This is automated Deno-level verification of the parser only. It does not execute the Edge Function in Supabase, verify gateway/proxy body limits, or test audio upload end-to-end.
- The atomic upload/deletion migration remains draft-only and has not been applied to staging or production.


### Stale deletion-job claim recovery follow-up — 25 December 2026

- Static review identified a malformed/recoverability edge case: a job with `is_processing = true` and `processing_started_at IS NULL` would not match the previous stale-claim filter.
- Updated the claim filter to also match `processing_started_at IS NULL`, so such a job can be reclaimed instead of remaining stuck.
- Source check for the new NULL-timestamp branch: **PASS**.
- This is a branch-only Edge Function change. It does not change database state or prove concurrent claim safety under load.
- The five-minute stale-claim threshold and concurrent retry behavior still require staging tests against the real schema and PostgREST update semantics.
