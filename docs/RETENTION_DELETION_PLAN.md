# THE HUMAN CODE — Retention and deletion implementation plan

**Status:** Draft for owner review. Not deployed; no production data or settings changed.

## Confirmed current state
- The inspected application tables do not currently expose `deleted_at`, `retention_until`, or `expires_at` columns.
- The inspected Edge Function does not contain a retention cleanup or deletion action.
- No database triggers were found in the inspected public/private schemas.
- The attempted check of `cron.job` could not run because that relation was not present. This does not prove that no scheduler exists elsewhere.
- Deleting a `question_requests` row cascades to its conversation messages, call sessions, and voice-message metadata. Supabase Storage objects require a separate deletion step.
- Deleting a `scans` row cascades to scan answers and scan results.
- Research export is currently designed to omit direct identifiers, but the underlying collection remains pseudonymous rather than anonymous.

## Proposed retention schedule — owner approval required
These are operational proposals, not legal requirements:
- Incomplete reflections: 30 days after last activity.
- Unpaid or rejected question requests: 30 days after last activity.
- Voice recordings and related audio objects: 30 days after the associated request is closed, subject to any longer period the owner approves.
- Paid private conversations: 90 days after the conversation is marked complete.
- Completed reflections, including research-consented records: 12 months, then review and delete unless a documented, lawful research retention basis is approved.
- De-identified research exports: 12 months, then review and delete. Export files stored outside the database must be handled separately.

## Required implementation safeguards
1. Add explicit retention timestamps or a clear, testable age rule; do not infer a closure date from unrelated fields.
2. Implement an owner-only deletion workflow with a dry-run preview and counts before any destructive operation.
3. Delete Storage objects first or in a retry-safe sequence, then delete database rows; record failures without logging question text, answers, tokens, or audio content.
4. Ensure cascaded rows are included in the preview and result summary.
5. Keep only a minimal deletion audit record (time, category, count, outcome); never copy deleted user content into the audit log.
6. Make cleanup idempotent, bounded per run, and protected against concurrent execution.
7. Exclude records under an active dispute, legal hold, or unresolved paid service obligation until reviewed.
8. Keep research consent optional. Consent must not silently extend retention indefinitely; any distinct research retention basis and period must be explained to participants.
9. Update the public Privacy Notice only after the owner approves the actual schedule and the implemented behavior matches it.
10. Test with synthetic records in a non-production project before considering production rollout.

## Open owner decisions
- Approve or change each proposed retention period.
- Decide whether completed, consented research records may be retained beyond 12 months, and on what documented basis.
- Confirm how the owner will receive and verify deletion requests.
- Confirm whether paid conversation records should be deleted 90 days after completion or a different period.

## Rollout boundary
This document is preparation only. No database migration, Edge Function deployment, GitHub Pages deployment, or deletion of existing records is authorized by this draft.
