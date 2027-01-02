# January 2027 launch: owner and staff control plan

This is a planning and acceptance document only. It does not change production permissions, data, secrets, migrations, or deployment.

## Current production observation

A read-only query on 2 January 2027 found one active owner role in `public.user_roles`. This is a critical account-recovery dependency. Do not pause, demote, or delete the last active owner. A second owner must only be nominated by the project owner; never create one automatically.

## Owner permissions

Only the owner may:
- View private assessment/reflection records and export consented, de-identified research.
- Review, approve, reject, and update Talking with Ayna requests.
- Confirm payments and set private session instructions.
- Access private client text and voice messages.
- Start, join, inspect, and end paid audio calls.
- Invite staff and pause/reactivate staff accounts.
- Review service readiness, security events, and operational activity.

Owner protection:
- Never allow the last active owner to be paused, deleted, or demoted.
- Staff cannot assign or promote roles.
- Role changes require a narrowly scoped server-side action, explicit confirmation, and an audit event.
- Verify owner email recovery, MFA availability, recovery codes, and an emergency recovery procedure before launch.
- Test lockout and recovery without changing production roles.

## Staff permissions

Staff access must be least-privilege, explicit, attributable, and revocable.
- Staff must not access assessment/reflection records or research exports.
- Staff must not approve/reject questions, confirm payments, change session states, read private conversation messages/audio, or control calls.
- Pausing a staff account must immediately block server-side API access.
- Staff must not be able to assign or promote roles.

## Proposed staff task workflow

Do not grant staff broad access to private request or conversation tables. Implement a separate task system:
1. Owner creates and assigns a task to one staff account.
2. Task contains a task ID, assigned staff user ID, status, due date, safe instructions, and only minimum necessary client/request details.
3. Staff sees only tasks assigned to their own user ID.
4. Staff can mark a task in progress/completed and add a bounded operational note.
5. Owner can reassign, cancel, reopen, and audit tasks.
6. All task reads/writes are checked server-side and audited with actor, target, action, and timestamp.

## Owner control centre

Show pending questions and age, payment confirmation queue, active paid sessions/call state, staff roster and task counts, integration readiness, and recent security-sensitive events. Logs must never include story text, transcripts, audio, passwords, bearer tokens, or signed URLs.

## Required audit events

Record metadata only: staff invited/paused/reactivated; task created/assigned/reassigned/updated/cancelled; question approved/rejected; payment manually confirmed; session instructions changed; denied staff access; owner administrative actions. Each event includes actor user ID, action, target ID, timestamp, and safe metadata. Service-role writes only, RLS enabled.

## Launch acceptance checklist

### Identity and authorization
- [ ] Owner login, password reset, session expiry, recovery, and MFA readiness tested.
- [ ] Staff invitation, acceptance, login, pause, and reactivation tested.
- [ ] Direct API tests prove staff cannot read reflection records or research exports.
- [ ] Direct API tests prove staff cannot review questions, confirm payments, read/send private messages, access voice, or control calls.
- [ ] Paused staff is denied immediately by the Edge Function.
- [ ] Staff cannot promote itself or others; last active owner cannot be demoted/paused/deleted.

### Workflows
- [ ] Owner can review requests and invalid state transitions are rejected server-side.
- [ ] Payment confirmation is owner-only and records who confirmed it and when.
- [ ] Private session access is restricted to the intended client bearer token and owner.
- [ ] Daily audio calls tested for create/join/end/expiry/failure using test accounts.
- [ ] Staff tasks are scoped to assigned staff and audited.

### Privacy and reliability
- [ ] Every admin endpoint has an explicit server-side role check.
- [ ] RLS is enabled on all new tables; clients cannot bypass Edge Function authorization.
- [ ] Logs exclude story content, transcripts, audio, signed URLs, and tokens.
- [ ] Consent withdrawal and provider disclosures verified.
- [ ] Retention, deletion, backup handling, and support runbooks reviewed before launch.
- [ ] Integration evidence exists; static checks alone do not count as end-to-end tests.

## External dependencies

- Cloudflare Turnstile: replace the frontend placeholder site key and set matching Supabase Function secret and allowed hostnames. Never commit secrets.
- Daily.co: verify API key and test real call lifecycle.
- Supabase Auth: verify invite/reset templates and production redirect allowlist.
- Payment: Payoneer/manual confirmation is not automated; document and test owner confirmation and receipt handling.
- Privacy/legal: publish reviewed retention periods and deletion process.

## Release rule

Keep changes in draft PRs until CI and approved integration tests pass. Do not merge, deploy Edge Functions, apply migrations, or change secrets without explicit owner approval.
