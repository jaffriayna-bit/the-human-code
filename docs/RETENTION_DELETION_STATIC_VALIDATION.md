# Draft static validation results

Date: 2026-12-20
Branch: `retention-deletion-plan`

## Result

Static source checks passed against the draft Edge Function and migration. This is not a runtime integration test and does not establish production readiness.

### Source checks

- New preview/delete actions are in the admin allow-list.
- Both actions require the owner role.
- Preview branch contains no delete operation before returning.
- Delete action requires explicit `confirm: true`.
- Storage cleanup is ordered before parent-row deletion.
- A deletion audit row is created before destructive work.
- Conversation completion timestamp is written on the completion transition.
- Audit table has RLS enabled.
- PUBLIC, anon and authenticated direct privileges are revoked from the audit table.
- No scheduled cleanup was added.

### Storage path validation cases

| Case | Expected | Static test |
|---|---:|---:|
| Request-folder UUID audio path | Accept | Pass |
| question-inbox UUID audio path | Accept | Pass |
| Path traversal | Reject | Pass |
| Absolute path | Reject | Pass |
| Unexpected folder | Reject | Pass |
| Unsupported extension | Reject | Pass |
| Extra path segment | Reject | Pass |
| Non-UUID inbox filename | Reject | Pass |

## Not tested

- TypeScript compilation / Deno type-check.
- Supabase Edge Function runtime behavior.
- Real Supabase Storage behavior.
- RLS and service-role permissions after migration.
- Foreign-key cascade behavior against a staging database.
- Partial failure/retry behavior under real network or database errors.
- Authentication behavior with real owner/staff test accounts.

## Release blockers

1. A staging database is required for integration tests. Creating a Supabase development branch requested cost confirmation, so no branch was created.
2. Storage deletion and database deletion are not atomic. If Storage cleanup succeeds and the database delete fails, the record can remain without its audio. A robust staged/retryable deletion workflow is needed before production.
3. The migration and Edge Function have not been applied or deployed.
4. No production records have been changed or deleted.

## Conclusion

Static validation passed. Runtime validation remains pending. Do not deploy or run deletion actions in production based on these checks alone.
