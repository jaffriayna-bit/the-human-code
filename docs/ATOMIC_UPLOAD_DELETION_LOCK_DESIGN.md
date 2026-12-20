# Atomic voice-upload and deletion coordination design

**Status:** Design proposal only — not implemented.  
**Scope:** `question_requests` deletion and the paid-session voice upload/commit flow.  
**Production safety:** No migration, Edge Function, Storage object, or production setting was changed while preparing this design.

## 1. Problem

The current voice upload flow issues a Supabase signed upload URL before a row is inserted into `voice_messages`. The URL remains valid for two hours. Deletion currently snapshots the request's audio paths and committed voice-message paths before processing Storage cleanup.

A database row lock taken only by the deletion endpoint is insufficient: Storage URL issuance and object upload happen outside the database transaction. A signed URL issued earlier can still create an object after deletion has started.

## 2. Proposed invariants

1. Every new request-scoped voice upload must first obtain a database lease.
2. Lease creation, voice-message commit, and deletion claim must serialize on the same `question_requests` parent row.
3. Once deletion is claimed, no new upload lease, voice commit, client text message, or owner text message may be accepted for that request.
4. Deletion must not remove the parent row while any upload lease could still authorize an object write.
5. The final Storage inventory must be collected only after all issued upload URLs have expired and a conservative in-flight grace period has elapsed.
6. The parent database row is deleted only after Storage cleanup is confirmed and a final reconciliation inventory is empty.
7. All RPCs are server-only, use the service-role Edge Function client, and are not callable by `anon` or `authenticated`.

## 3. Proposed database objects

### A. Parent deletion marker

Add nullable fields to `public.question_requests`:

- `deletion_requested_at timestamptz`
- `deletion_job_id uuid` (optional link to the active deletion job, if the final FK design is safe)

The marker is the authoritative write barrier. Do not use a frontend flag or an Edge Function in-memory lock.

### B. Upload lease table

Add `public.question_voice_upload_leases` with:

- `id uuid primary key`
- `request_id uuid not null references public.question_requests(id) on delete cascade`
- `storage_path text not null unique`
- `issued_at timestamptz not null default now()`
- `expires_at timestamptz not null`
- `committed_at timestamptz null`

Enable RLS and revoke all direct access from `PUBLIC`, `anon`, and `authenticated`; grant only the minimum required to `service_role`. Do not expose lease rows to clients. Retain uncommitted leases until they expire; deleting them early would erase evidence of a still-valid signed URL.

### C. Job state

Add a waiting phase such as `waiting_upload_expiry` to the deletion job state machine. The job records the latest relevant lease expiry and a `not_before` timestamp. A deletion request can be accepted immediately, but Storage removal must wait until the expiry barrier has passed.

## 4. Server-only database operations

Implement narrow Postgres RPCs, invoked only by the Edge Function's service-role client:

### `begin_question_voice_upload(request_id, storage_path)`

Within one transaction:

1. Lock the parent request row with `SELECT ... FOR UPDATE`.
2. Reject if the parent is missing, not `payment_confirmed`, or `deletion_requested_at` is not null.
3. Validate that the path is exactly `<request UUID>/<generated UUID>.<allowed audio extension>`.
4. Insert a lease whose expiry is at least two hours after issuance, plus a documented safety margin.
5. Return the lease ID and expiry.

Only after this RPC succeeds may the Edge Function call `createSignedUploadUrl`. If URL creation fails, leave the lease in place until expiry; this is conservative and safe. Never shorten the lease after a signing failure.

### `commit_question_voice_upload(request_id, lease_id, storage_path, sender, mime, duration)`

After the Edge Function confirms the object exists in Storage, this RPC:

1. Locks the same parent row with `SELECT ... FOR UPDATE`.
2. Rejects if deletion has been claimed or the request is no longer eligible.
3. Verifies the lease belongs to the request, matches the exact path, and has not expired.
4. Inserts the `voice_messages` row and marks the lease committed in the same transaction.
5. Returns the saved message.

This removes the gap between a deletion claim and the metadata insert. If commit wins the row lock first, the new voice row is visible to deletion's later inventory. If deletion wins first, commit is rejected.

### `claim_question_request_deletion(request_id, job_id)`

Within one transaction:

1. Lock the parent request row with `SELECT ... FOR UPDATE`.
2. Reject if another active deletion is already claimed.
3. Apply the product rule for active paid conversations. Default recommendation: block deletion while `status = 'payment_confirmed'`; owner must close/complete the session first, unless a separately audited emergency override is explicitly designed.
4. Set `deletion_requested_at` and link the active job.
5. Read the maximum unexpired lease expiry and return it.
6. New lease and commit RPCs now fail because they acquire the same parent lock and see the deletion marker.

The deletion job is created and the audit record linked in the same transaction as the claim, or the RPC must roll back the marker if job creation cannot complete. Avoid a two-step Edge-only sequence that can leave a marker without a recoverable job.

## 5. Deletion worker sequence

1. Owner confirms deletion. Edge Function calls the atomic claim RPC.
2. If any upload lease remains active, persist job state `waiting_upload_expiry`, return HTTP 202 with `not_before`, and do not delete any Storage object or parent row.
3. A later owner retry (or a separately approved scheduler) checks that all lease expiries plus the safety margin have passed.
4. Take a fresh inventory of the request folder in Storage, including pagination; union it with the question audio path and all committed `voice_messages.storage_path` values. Revalidate every path server-side.
5. Remove the objects. Treat a confirmed already-absent object as idempotent success; treat list/remove errors as retryable failures.
6. After the removal pass and in-flight grace period, list the request folder again. If any object remains, remove it and repeat reconciliation. Do not delete the parent while an object remains or Storage inventory is uncertain.
7. Only after two successful empty inventories separated by a short configured interval, and after the maximum signed URL expiry plus grace, advance to `storage_removed`.
8. Delete the parent row. Foreign-key cascades may remove voice-message and conversation metadata, so verify the actual FK graph in staging.
9. Mark the job and audit outcome complete. If audit persistence fails, preserve the job for reconciliation.

Do not sleep inside an Edge Function for two hours. Persist the wait time and return; retry later. If no scheduler is enabled, the owner must manually retry after `not_before`.

## 6. Existing signed URLs during rollout

A migration and Edge Function deploy cannot retroactively add leases to signed URLs already issued by the old code.

Before enabling request deletion with this guard:
- deploy the guarded upload/commit path first;
- record a rollout activation timestamp;
- block request deletion until at least two hours plus the safety margin have elapsed since the last possible legacy URL issuance;
- only then enable the guarded deletion path.

The rollout must be staged and observed. Do not assume all old tokens disappeared at the instant of deployment.

## 7. Other write paths

- `conversation_message_send` and `admin_conversation_message_send` should use the same parent-row serialization and reject writes after the deletion marker is set.
- Any future call-session or child-row creation endpoint must follow the same rule.
- The initial `question-inbox/` upload occurs before a `question_requests` row exists. `question_submit` already checks that the object exists before attaching its path. Keep this flow separate, and test deletion of the resulting attached path.
- Do not allow clients to submit lease IDs, storage paths for deletion, or expiry values as trusted data. The server generates and validates them.

## 8. Security and implementation notes

- Prefer default `SECURITY INVOKER` RPCs with explicit grants to `service_role`; do not introduce broad `SECURITY DEFINER` functions merely to bypass RLS.
- If a narrowly scoped `SECURITY DEFINER` function is unavoidable, keep it in a non-exposed schema, fix `search_path`, fully qualify objects, revoke EXECUTE from `PUBLIC`, `anon`, and `authenticated`, and test privileges.
- Use the same row-lock order in every RPC to avoid deadlocks: parent request first, then lease/job rows.
- Enforce lease path uniqueness and parent foreign keys.
- Ensure malformed processing locks cannot remain stuck: add a constraint for valid lock timestamp combinations or explicit null-timestamp recovery.
- Never log signed upload tokens, lookup tokens, raw audio paths if they can identify a person, or audio contents.

## 9. Required verification before merge

- SQL unit/integration tests for row-lock serialization and rollback.
- Parallel prepare-vs-delete test: only one wins; if prepare wins, deletion waits for lease expiry.
- Parallel commit-vs-delete test: committed row is included or commit is rejected.
- Previously issued signed URL upload attempt during deletion wait.
- Upload after URL expiry and grace is rejected by Storage.
- In-flight upload finishing near expiry is found by the second Storage inventory.
- Storage list pagination, remove failure, and already-absent object cases.
- Parent delete failure after Storage removal, and audit update failure after parent deletion.
- Active paid-session deletion is blocked or follows an explicitly approved emergency flow.
- Confirm text messages and all child-row write paths reject once deletion is claimed.
- Verify no orphan object remains after successful completion.
- Execute all tests in a paid-free local Supabase stack or an explicitly approved staging environment; do not run against production.

## 10. Decision

This design is a proposal, not an implementation. The current branch still has the race described above. Do not merge or deploy the deletion workflow until the design is implemented, reviewed, and verified in staging.


## 11. Exact current Edge Function integration points (verified against branch source)

The following names are the actual action names in `supabase/functions/human-code-api/index.ts`. Use these exact integration points; earlier shorthand names such as `voice_upload_prepare` are not current action names.

| Current action/helper | Required coordination |
|---|---|
| `voice_prepare` | Acquire an upload lease before creating a signed URL |
| `admin_voice_prepare` | Same lease flow; retain owner-only authorization |
| `voice_commit` | Verify Storage object, then commit lease + `voice_messages` row atomically |
| `admin_voice_commit` | Same atomic commit flow; retain owner-only authorization |
| `conversation_message_send` | Serialize client message insert with deletion claim |
| `admin_conversation_message_send` | Serialize owner message insert with deletion claim; retain owner-only authorization |
| `admin_question_update` | Lock parent row and reject status changes after deletion marker |
| `admin_retention_preview` / `admin_retention_delete` | Preview remains read-only; delete must atomically claim parent and create job/audit |
| `admin_retention_retry` | Respect `waiting_upload_expiry`; do not remove Storage before `not_before` |
| `admin_retention_job_status` | Return waiting state and `not_before` without exposing signed tokens |
| `question_voice_prepare` | Separate pre-request `question-inbox/` upload; it has no parent request row yet and is not covered by a request-scoped lease |

### Implementation constraints from current source

- The shared helper is currently named `prepareVoiceUpload`; it creates the signed URL after generating a request-scoped path.
- The shared helper `commitVoiceUpload` currently verifies object existence and inserts `voice_messages` directly. Replace the insert with the lease-aware commit RPC; do not leave a direct insert fallback.
- The client and owner text-message actions currently insert directly into `conversation_messages`. Both must use a common transaction/RPC or the deletion marker can race with text writes.
- `admin_question_update` currently reads and updates status in separate statements. It must use the same parent-row serialization, otherwise it could transition a request while deletion is being claimed.
- The existing deletion branch currently reads the parent and voice paths, then creates the audit row and deletion job in separate requests. Replace this with one transaction/RPC that locks the parent, checks status, creates audit + job, and sets the deletion marker together. If any insert fails, the whole transaction must roll back.
- `question_voice_prepare` creates a signed URL under `question-inbox/` before a request exists. Keep it separate; `question_submit` must continue validating the uploaded object before attaching it to a request. Test the submit-vs-cleanup lifecycle separately.

### Recommended implementation order

1. Draft the schema and RPC migration only; do not apply it.
2. Review SQL function privileges, transaction rollback, RLS, constraints, and lock order.
3. Update the four voice prepare/commit actions and helpers to use the RPCs.
4. Update both message-send actions and `admin_question_update` to use the same lock.
5. Change deletion creation to the atomic claim RPC and add the waiting state.
6. Add Deno unit tests with a mocked Supabase client plus local Postgres concurrency tests.
7. Run local integration tests, then staging tests only if an approved free/paid environment is available.
8. Keep PR draft until every race and rollback test passes.

This exact-source mapping was added after inspecting the current branch. It does not mean these code changes have been implemented.


### Additional current write path discovered: live call creation

A follow-up scan of every direct write to `question_requests`, `voice_messages`, and `conversation_messages` found another request-scoped write path:

- `startAudioCall(request, initiator)` updates `question_requests.daily_room_name` and `daily_room_url`, then upserts `question_call_sessions`.
- It is reached by `call_start` and `admin_call_start`.
- Both actions must serialize against the same parent-row deletion marker. A call must not create/update Daily room metadata or a call-session row after deletion has been claimed.
- Recommended sequence: acquire a transactionally serialized call-start lease/claim on the parent before creating the external Daily room; then finalize the room/session only if the claim remains valid. If deletion wins, do not create the room. If call start wins, deletion must wait for the call-start operation to finish and then include the call session in its final DB cascade/reconciliation.
- External Daily room creation cannot be rolled back by a Postgres transaction. If the DB finalize step fails after room creation, explicitly delete/expire the orphan room or record a retryable cleanup task. Do not leave external rooms untracked.

The current write-path inventory now includes: voice prepare/commit, client/owner text-message sends, owner question status updates, and client/owner live call start. All must be covered by the same deletion coordination policy.


## 12. Draft migration artifact

A dependent draft migration has been added:

`supabase/migrations/20261221_atomic_request_write_leases.sql`

It currently defines:
- Request deletion marker and deletion-job `not_before` field.
- `waiting_upload_expiry` job state.
- Private write-lease table for voice uploads and call-start operations.
- Service-role-only RPCs for voice lease issuance, voice commit, text message send, call-start lease/finalization, deletion claim, and serialized owner status transition.
- Active paid conversations are blocked from deletion by the claim RPC.
- RPC EXECUTE privileges are revoked from PUBLIC/anon/authenticated and granted to service_role.

This is a draft artifact only. It has not been applied, compiled by PostgreSQL, or exercised with concurrent transactions. The Edge Function still needs to call these RPCs; current direct-write paths remain unchanged until that work is completed and reviewed.

## 13. Implementation status after branch integration review (2026-12-20)

The draft Edge Function now calls the request-scoped RPCs for:
- voice_prepare and admin_voice_prepare via begin_question_voice_upload;
- voice_commit and admin_voice_commit via commit_question_voice_upload;
- client and owner conversation messages via send_question_conversation_message;
- call_start and admin_call_start via begin_question_call_start and finish_question_call_start;
- owner status transitions via update_question_request_status;
- question-request deletion creation via claim_question_request_deletion.

The deletion worker now respects waiting_upload_expiry, returns HTTP 202 before not_before, and performs paginated Storage inventory/reconciliation before deleting the parent row. The Deno type check passed for commit 7e3ab3d602e0d18401bfff2e93ab1707b5242234.

### Remaining pre-request audio race — release blocker

The separate question_voice_prepare action still creates a signed upload URL under question-inbox/ before a question_requests parent row exists. question_submit checks that the object exists and then inserts the request row directly. A still-valid pre-request signed URL can therefore upload or overwrite the object after submission and even after a later deletion claim. The request-scoped lease table cannot cover this period because there is no parent request ID when the URL is issued.

Before enabling request deletion, implement a separate pre-request upload lease lifecycle:
1. Create a server-generated question_inbox_upload_leases row before issuing each question-inbox/ signed upload URL. Store exact path, expiry, and unclaimed/attached state; do not trust client-supplied expiry.
2. Change question_submit to call a server-only RPC that locks and validates the pre-request lease, creates the request row, attaches the exact audio path, and carries the lease expiry into request-scoped deletion coordination atomically.
3. Make repeated submission/lease attachment idempotent or explicitly reject reused leases.
4. Ensure abandoned pre-request uploads have a separate expiry/cleanup policy. Do not let an unclaimed upload lease become a permanent orphan.
5. Test submit-vs-upload, submit-vs-delete, lease reuse, expiry, and Storage reconciliation races.

Until this is implemented, request-scoped audio deletion is not race-safe for requests submitted with an initial voice question.

### Schema compatibility check (read-only)

The current live project's public table metadata was inspected without applying changes. It confirms the current columns referenced by the draft RPCs exist on question_requests, voice_messages, conversation_messages, and question_call_sessions, including the unique question_call_sessions.request_id key and the fields used by the status RPC. The live project does not yet contain the new draft lease table, deletion marker, completion timestamp, or deletion-job table from these un-applied migrations. This metadata check is not a PostgreSQL compile test and does not validate the migration's constraints, function bodies, grants, or runtime behavior.

### Updated release status

The request-scoped paths are integrated in draft source, but the pre-request voice upload path remains unguarded. The SQL migrations remain unapplied. No production function or frontend was deployed, and no production records or Storage objects were changed. Keep the PR draft and do not enable deletion until the pre-request lease lifecycle and local/staging concurrency tests are complete.

## 14. Pre-request upload lease implementation (draft branch)

The draft migration and Edge Function now include a separate pre-request upload lease lifecycle:

- question_voice_prepare calls begin_question_inbox_upload before creating a signed Storage upload URL.
- The lease stores the exact server-generated path, MIME type, duration, and a two-hour-five-minute expiry.
- app.js now sends the returned lease ID with question_submit.
- question_submit verifies that the uploaded object exists, then calls submit_question_request_with_audio.
- The submission RPC locks the lease, checks exact path/MIME/duration and expiry, rejects reuse, creates the question_requests row, marks the inbox lease attached, and creates a request-scoped uncommitted voice lease in the same transaction.
- The request-scoped deletion claim therefore waits until the original signed upload URL has expired, even after the initial audio has been attached to the request.

A fresh Deno check passed on commit 06b755f0f5d28682d5254a0fd950c2054d8f4455.

### Remaining limitations

- The pre-request lease lifecycle has not been compiled or exercised by PostgreSQL.
- There is not yet a cleanup worker for abandoned, unattached question-inbox objects and expired lease rows.
- The migration needs local tests for one-time attachment, wrong-path and wrong-metadata rejection, expired lease rejection, and concurrent submit attempts.
- Storage behavior for an already-issued signed upload URL and overwrite attempts must be tested in a local or approved staging environment.
- Existing legacy question-inbox signed URLs issued before guarded deployment still require a rollout grace period.
- No migration has been applied, and no production Edge Function, frontend, database record, or Storage object has been changed.

Keep the PR draft. Do not enable request deletion until the above tests and the separate abandoned-inbox cleanup policy are completed.
