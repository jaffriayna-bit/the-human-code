# Edge Function ↔ atomic retention RPC integration audit

**Review date:** 26 December 2026  
**Branch:** `retention-deletion-plan`  
**Status:** static source review only. No migration execution, staging request, or production change occurred.

## Verified integration map

The current Edge Function source calls the draft RPCs in these paths:

| Flow | Edge action/helper | RPC | Static status |
|---|---|---|---|
| Paid-session voice upload preparation | `voice_prepare`, `admin_voice_prepare` → `prepareVoiceUpload` | `begin_question_voice_upload` | Integrated |
| Paid-session voice commit | `voice_commit`, `admin_voice_commit` → `commitVoiceUpload` | `commit_question_voice_upload` | Integrated |
| Conversation text message | `conversation_message_send`, `admin_conversation_message_send` | `send_question_conversation_message` | Integrated |
| Audio call start | `startAudioCall` | `begin_question_call_start`, `finish_question_call_start` | Integrated |
| Audio call join | `joinAudioCall` | `begin_question_call_join` | Integrated |
| Owner status transition | `admin_question_update` | `update_question_request_status` | Integrated |
| New question with optional inbox audio | `question_voice_prepare`, `question_submit` | `begin_question_inbox_upload`, `submit_question_request_with_audio` | Integrated |
| Paid question-request deletion claim | `admin_retention_delete` | `claim_question_request_deletion` | Integrated |
| Deletion job retry | `admin_retention_retry` | Existing job processor | Integrated |

This table confirms source call sites only. It does not prove that the SQL functions compile, exist in a deployed database, or have correct runtime privileges.

## Deletion worker behavior verified in source

- The worker refuses to proceed before `not_before` for jobs in `waiting_upload_expiry`.
- It validates saved paths before Storage operations.
- It inventories the request-ID folder with pagination.
- It removes saved paths and objects found in the request folder.
- It performs another inventory/removal pass and a final empty-folder check before advancing to `storage_removed`.
- It then deletes the parent database row, updates the audit, and marks the job deleted.
- Failures are persisted to the job and audit when possible; the response exposes whether those writes succeeded.
- The stale claim predicate includes false processing state, null processing timestamp, and timestamps older than five minutes.

## Remaining blockers and precise limitations

### 1. Pre-request inbox objects are not covered by folder reconciliation

The deletion claim snapshots the attached question audio path from `question_requests.question_audio_path`. That path can be under `question-inbox/`, and the worker's saved-path removal supports that prefix.

However, the worker's fresh paginated inventory and second/final reconciliation scan only the request-ID folder. It does not rescan `question-inbox/` for a late-arriving object. Therefore a signed upload that completes after the saved inbox path was checked/removed can escape that request's folder reconciliation. The separate tombstone-based orphan reconciler remains required; do not describe the current worker as fully reconciling the inbox prefix.

### 2. The orphan reconciler is design-only

There is no executable claim/reconciliation RPC or scheduled worker for unattached rows in `question_inbox_upload_leases`. Expired unsubmitted uploads can remain in Storage until this separate process exists. Do not enable a broad bucket cleanup.

### 3. Call-start concurrency needs runtime coverage

The helper checks for an existing ringing/active call before it obtains the call-start lease. The SQL lease acquisition serializes against deletion, but the migration does not enforce a unique active call-start lease. Two simultaneous call-start requests can potentially both pass the initial check and create separate Daily rooms before either finalizes the single `question_call_sessions` row. This needs a staging race test and likely a database-enforced single active call-start lease / idempotency design before release.

### 4. Migration and provider behavior remain unverified

- The migration files are present in GitHub only; no staging project is connected.
- The connected account currently lists only the existing `THE HUMAN CODE` project; it must not be used for destructive staging tests.
- Live SQL inspection previously failed authentication, so deployed schema, bucket settings, constraints, and migration history remain unverified.
- Supabase Storage list/remove behavior for absent objects, late uploads, and transient errors has not been tested against this project's bucket.

## Required next implementation/test work

1. Create a separate staging Supabase project with synthetic data and a private test bucket.
2. Add an atomic single-call-start lease rule (or idempotency key) and test two simultaneous call-start requests.
3. Implement the separate orphan lease claim, quarantine, tombstone, and repeated Storage reconciliation worker.
4. Test a pre-request upload completing after request deletion's first saved-path removal; verify the orphan reconciler catches it.
5. Run all migrations in order on staging, then test RPC privileges, parent-row lock races, Storage errors, and retry/crash paths.
6. Keep production deployment, migration, scheduler activation, and deletion disabled until the owner separately approves each action.

## Safety boundary

This audit made no application-code changes, did not execute SQL, did not create a staging project, and did not access or delete Storage objects. The draft PR must remain unmerged until blockers are resolved and staging evidence is attached.
