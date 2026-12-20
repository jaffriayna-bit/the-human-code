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
