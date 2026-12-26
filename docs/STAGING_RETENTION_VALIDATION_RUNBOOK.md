# Staging retention and audio-cleanup validation runbook

**Status:** preparation document only. No staging Supabase project is currently connected, and no staging migration or Storage operation has been run.

## Environment inventory (checked 26 December 2026)

- Connected Supabase projects list contains one project: `THE HUMAN CODE`.
- Existing project ref: `ebygvxayxgugnbplqbnt`; status `ACTIVE_HEALTHY`; region `ap-southeast-2`.
- No separate staging project was returned by the connected account.
- The existing project is the live project and must not be used as a destructive test environment.
- The current draft migration chain in the branch is:
  1. `20261219_retention_deletion_foundation.sql`
  2. `20261220_retryable_deletion_jobs.sql`
  3. `20261221_atomic_request_write_leases.sql`
- All three are review artifacts in this branch. Their presence in GitHub does not prove they have been applied to any database.

## Stage 0 — create an isolated project

This step requires the project owner to create a separate Supabase project from the Supabase Dashboard. Do not create it automatically or reuse the production project.

1. Give it an unmistakable name such as `THE HUMAN CODE — STAGING`.
2. Use a separate database password and separate project API keys. Never copy production secrets into staging.
3. Use synthetic test identities and generated audio clips only. Do not import production users, private questions, payment records, research responses, or audio.
4. Keep public sign-up, payments, external call integrations, scheduled jobs, and real email delivery disabled unless a specific test requires a safe sandbox.
5. Configure a private voice bucket with the intended MIME and size limits. Record the exact bucket ID and settings for the test report.
6. Keep service-role credentials only in the staging Edge Function secret store. Never place them in GitHub, browser code, logs, or this document.

**Stop condition:** if a separate project cannot be created, do not run destructive tests against the existing project.

## Stage 1 — baseline and migration checks

Before applying any migration, capture a staging-only baseline:

- Project ref and region.
- PostgreSQL version.
- Bucket ID, privacy setting, file size limit, allowed MIME types, and any versioning/lifecycle configuration.
- Existing relevant tables, constraints, indexes, foreign keys, RLS flags, and grants.
- Existing migration history.

Apply the three draft migrations to staging only, in timestamp order. Stop on any error; do not manually skip a failed migration or edit migration history to make it appear successful.

After application, verify:
- Every expected table, column, function, index, and check constraint exists.
- The request write-lease and pre-request inbox lease tables have RLS enabled.
- `PUBLIC`, `anon`, and `authenticated` have no direct access to lease/job/audit tables or server-only RPCs.
- The Edge Function service-role client can perform only the intended server-side operations.
- Foreign-key cascade behavior is understood, especially whether deleting a request would erase lease evidence needed for reconciliation.

## Stage 2 — upload and lease behavior

Use generated, non-identifiable audio fixtures (1–5 seconds; supported formats only). Give every test a unique UUID path.

1. Issue a pre-request signed upload URL and verify its lease is recorded before upload.
2. Confirm the documented signed URL validity window and compare it with the database expiry.
3. Start an upload near expiry using a controllable test client; record start and completion timestamps. This is an observation, not proof of a universal maximum in-flight duration.
4. Verify a valid lease cannot be claimed for orphan cleanup while its token is still valid or while it remains inside the configured grace period.
5. Submit a request with the matching lease and verify attachment and consumption happen atomically.
6. Race submission against orphan claim. Exactly one safe outcome is allowed: attachment wins and cleanup cannot claim; or cleanup claim wins and submission is rejected. Never allow an attached object to be removed.
7. Attempt a second submission with the same lease. It must be rejected.
8. Attempt path, MIME, duration, and lease-ID mismatches. Each must be rejected without attaching another object's path.

## Stage 3 — concurrency and retry behavior

Run each race repeatedly with independent database sessions and record transaction outcomes:

- Two workers claim the same orphan lease simultaneously: only one current claim token may win.
- A stale worker resumes after its token has been replaced: it must not finalize or overwrite the newer worker's state.
- Two request-deletion workers claim the same request: only one active job/claim may proceed.
- Voice upload lease creation races with request deletion: the shared parent-row lock and deletion marker must prevent a post-claim lease.
- Voice commit races with request deletion: either commit wins and deletion sees its path, or deletion wins and commit is rejected.
- Call-start/call-join lease creation races with deletion: deletion must wait for the lease expiry or reject while active according to the product rule.
- Transient Storage list/remove errors: job remains retryable; errors are not treated as missing objects.
- Storage remove succeeds but the worker crashes before state update: retry is safe and idempotent.
- Object is absent: confirm the exact Storage API behavior in staging; do not assume an absent-object remove is successful.
- A late object appears after an earlier empty listing: retained tombstone detects and removes it on a later pass.

## Stage 4 — deletion acceptance checks

For each synthetic request, record database row counts and Storage object counts before and after:

- Successful request deletion with question-inbox audio, request-folder audio, and voice messages.
- Active call or paid conversation blocks deletion according to the chosen rule.
- Storage failure retains the parent row and durable job.
- Database deletion failure after Storage cleanup resumes from the persisted `storage_removed` phase.
- Repeated retry after completion is harmless.
- Audit records contain only minimal metadata and no question text, transcripts, signed URLs, tokens, or audio.
- Request deletion does not accidentally remove unrelated objects or another request's data.

## Evidence required for sign-off

Attach to the PR (without secrets or personal data):
- Staging project ref (not its keys), region, DB version, and migration history.
- Schema/grant/RLS verification output.
- A test-results table with pass/fail, timestamp, and synthetic fixture IDs.
- Concurrency test outcomes and worker claim-token traces.
- Storage object-count reconciliation before/after.
- Safe error summaries for intentionally injected failures.
- A list of unresolved risks and the explicit owner decision for each.

## Release gate

No production action is implied by staging success. Production migration, Edge Function deployment, scheduler activation, bucket-policy changes, and deletion of any real records or objects each require separate explicit owner approval. Do not merge the draft PR or publish the branch as part of this runbook.
