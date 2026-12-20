# Retryable deletion workflow — implementation design

Status: draft design only. No production schema, data, or function has been changed.

## Why this is needed

The current draft removes Storage objects and then deletes the parent database row. These operations are not atomic. If Storage removal succeeds but the database delete fails, the parent row remains while its audio objects are gone. The current audit entry records failure but does not preserve a durable retry state.

## Proposed design

Add a service-role-only `privacy_deletion_jobs` table. Each owner-authorized deletion creates one durable job containing:
- record type and UUID;
- the validated Storage object paths captured at request time;
- state: `pending_storage`, `storage_removed`, or `deleted`; failures are represented by `last_error` and the linked audit outcome, while the job remains at its last durable phase;
- attempt count, last safe error code/message, created/updated timestamps;
- requesting owner ID.

Do not store question text, answers, tracking tokens, signed URLs, audio content, or payment information in the job.

### Execution sequence

1. Authenticate the caller and verify active owner role in the existing Edge Function.
2. Validate record type, UUID and all Storage paths using the existing strict path rules.
3. Create the durable job and audit entry before destructive work.
4. In `pending_storage`, remove only the captured validated objects. On success, persist `storage_removed`.
5. In `storage_removed`, delete the parent row. Existing foreign-key cascades remove related database rows.
6. Persist `deleted` and close the audit entry.
7. If a step fails, persist a bounded safe error in `last_error`, clear the processing lock, and mark the linked audit outcome `failed`. Keep the job at its last durable phase so the owner can retry from that phase.

## Important crash window

There is still a narrow failure window if Storage removal succeeds but the process crashes before it can persist `storage_removed`. A retry may attempt to remove already-absent objects. Before release, verify Supabase Storage removal behavior for missing objects in staging. If missing-object removal is not safely idempotent, the retry worker must first list/check object existence and remove only objects that remain. Do not assume this behavior without a staging test.

## API proposal

- `admin_retention_delete`: owner-only; requires explicit confirmation; creates and executes a job; returns job ID and state.
- `admin_retention_retry`: owner-only; requires explicit confirmation and a valid job UUID; resumes a failed/incomplete job.
- `admin_retention_job_status`: owner-only; returns job state, attempt count, timestamps and safe error summary only.

Staff accounts must receive 403 for all three actions. No public endpoint may read job details.

## Database safeguards

- Enable RLS on `privacy_deletion_jobs`.
- Revoke all direct privileges from PUBLIC, anon and authenticated.
- Grant required privileges only to service_role.
- Add checks for record_type and state.
- Store storage_paths as JSONB with strict validation in the Edge Function; never accept paths from the retry request body.
- Add an index on (state, updated_at) and record_id.
- Add a partial unique index on (record_type, record_id) where state is not `deleted`, so only one unfinished job can exist per parent record. The Edge Function pre-check gives a clear response; the unique index closes the race between concurrent requests.
- Keep the audit trail minimal; document the retention period and legal basis for deletion-job/audit metadata.

## Staging acceptance tests

1. Owner starts deletion; job and audit row are created.
2. Staff and unauthenticated callers cannot create, read, or retry jobs.
3. Storage failure leaves parent DB row intact and job retryable.
4. DB delete failure after Storage success leaves the job in `storage_removed` with a safe `last_error` and a failed audit outcome; retry resumes at the database phase.
5. Retry after DB failure deletes the parent row without requiring the original audio to be present.
6. Simulated crash after Storage removal but before state update; verify missing-object retry behavior.
7. Repeated retry after `deleted` is harmless and returns already-completed status.
8. Tampered job ID, record type or client-supplied paths cannot redirect deletion.
9. Job and audit rows contain no private content or bearer tokens.
10. Confirm FK cascades and Storage object counts using synthetic fixtures.

## Release boundary

This design is not implemented or deployed. The earlier draft endpoint remains non-atomic until this workflow is implemented and tested. Do not apply migrations, deploy functions, enable a scheduler, or delete production records without separate explicit approval.
