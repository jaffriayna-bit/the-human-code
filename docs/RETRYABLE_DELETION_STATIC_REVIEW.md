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
