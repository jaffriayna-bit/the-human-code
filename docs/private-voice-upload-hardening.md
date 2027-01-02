# Private voice upload security hardening

Status: design and implementation checklist only. This document does not change the live Supabase project or deploy any code.

## Scope

The production `human-code-api` Edge Function was inspected read-only. Its deployed version 22 source was exported to `supabase/functions/human-code-api/index.ts` on this draft branch and compared byte-for-byte with the live source: both were 56,964 characters and matched exactly at verification. Supabase reported deployment bundle checksum `db2f03945ebb1c320d06f130e147728149ced6e6b9e0e792bdcabe8af89e2087`. The Git blob SHA of the exported source is `ac8ca5649e82ab83ff7512ba22ce622f6f01843e`. The deployment was ACTIVE with `verify_jwt=false` at inspection time.

## Findings

### 1. Public signed-upload capability

The `question_voice_prepare` action is callable without a user session. It validates MIME type and duration, generates a random object name under `question-inbox/`, and returns a signed Storage upload capability.

This is a deliberate anonymous intake flow, but the inspected handler has no application-level request quota or rate limit. Repeated calls can create many signed upload capabilities and consume Storage resources.

### 2. Public tracking-token access

Client conversation actions use the request's UUID `lookup_token` as a bearer capability. The token is used to retrieve request status, private conversation messages, signed audio URLs, and to submit client messages or prepare/commit session voice messages.

The reviewed handlers resolve the token to a request and restrict paid-session actions by request status. This is not account authentication: anyone possessing the token can exercise the corresponding client capability. Treat the token as a password, keep it out of analytics/referrers/logs, and do not expose it in public URLs.

### 3. Object path checks

For paid-session voice messages, the handler generates object paths rooted at the resolved request ID and checks the same request-ID prefix during commit. It confirms the uploaded object exists before inserting the message row. Signed playback URLs are short-lived.

For initial question audio, submission checks that the supplied path is under `question-inbox/`, rejects traversal-like paths, validates MIME/duration, and confirms an object with the expected filename exists. This is a weaker ownership relationship because the inbox object is not cryptographically bound to the browser that requested the upload; the submission endpoint is also public.

### 4. Storage observations

The bucket is private. The read-only database inspection found one object under `question-inbox/`, referenced by one of the three existing question requests; no unreferenced inbox object was found. No voice-message or conversation-message rows were present at inspection time.

These counts are point-in-time observations, not a test of runtime authorization or a guarantee that signed URLs cannot be misused.

## Recommended implementation sequence

1. **Preserve and verify source parity.** The version 22 source is now exported and was confirmed to match the live source byte-for-byte. A workflow pins its Git blob SHA and runs Deno type-checking. Intentionally changing the source requires a reviewed update to the baseline pin.
2. **Add atomic rate limits.** Implement a database-backed, concurrency-safe quota for `question_voice_prepare` and `question_submit`. Use a privacy-preserving keyed digest of a trusted edge-derived client identifier; never store raw IP addresses. Define separate per-window limits, expiry/cleanup, and a clear 429 response. Do not trust arbitrary client-supplied IP headers.
3. **Bound upload capabilities.** Keep MIME and duration allowlists, enforce per-request and per-client pending-upload quotas, use short capability expiry where supported, and reject duplicate or stale submissions. Verify actual Storage signed-upload semantics in a disposable test project before changing production behavior.
4. **Bind initial audio to an intake attempt.** Issue a server-generated upload attempt ID and persist a short-lived pending record. On submit, require the attempt to be unused, unexpired, and bound to the exact object path and declared metadata; consume it atomically.
5. **Protect tracking tokens.** Keep tokens high entropy; avoid putting them in query strings, analytics, logs, or third-party referrers. Consider a separate revocable client capability if token rotation is introduced.
6. **Clean up safely.** Add a scheduled orphan cleanup process with a conservative grace period. Recheck database references immediately before deletion and make cleanup idempotent. Never delete an object solely because it is old.
7. **Verify with integration tests.** Test concurrent quota requests, quota reset/expiry, spoofed forwarded headers, expired and replayed upload capabilities, cross-request path substitution, wrong MIME/duration, unreferenced uploads, request-token isolation, signed URL expiry, and cleanup racing with a valid submission.

## Release gates

- No migration or Edge Function deployment until the exported source baseline is reviewed, tested, and the security changes are independently approved.
- Test against a disposable/free Supabase project or an approved test environment; do not create paid branches or alter production for testing.
- Verify service-role and Storage behavior with real Supabase integration tests; embedded PostgreSQL tests alone are insufficient.
- Confirm privacy implications and retention periods before enabling any IP-derived rate-limit metadata.
- Require a human review of the final diff and explicit approval before merge or deployment.

## Explicit non-goals

This draft does not apply migrations, alter RLS or Storage policies, change secrets, deploy the Edge Function, or delete existing audio.


## Client IP and anonymous-abuse control decision

The request-IP question is intentionally unresolved rather than guessed.

- Supabase's current log-field reference documents `cf_connecting_ip` as an API-gateway log field. That establishes availability in gateway telemetry, not that a function handler can safely treat a request header as an authenticated client identity.
- Supabase logging documentation shows request headers can reach Edge Function code, but the docs do not establish that a caller-supplied `cf-connecting-ip` value is always overwritten at the trusted proxy boundary.
- Do not use the first item of `x-forwarded-for` as an identity key without proving the gateway strips or appends caller-supplied values safely.
- A read-only aggregate query of the project's recent `edge_logs` and `function_edge_logs` returned no rows during this inspection, so there was no live request sample to validate header behavior. No IP values were retrieved or stored.
- The frontend currently has no Cloudflare Turnstile integration. Supabase documents Turnstile as a CAPTCHA option for Edge Functions. A Turnstile gate is therefore the safer next candidate for anonymous `question_voice_prepare`, provided a site key and server-side secret are configured and verification is performed before creating a signed upload URL.

### Implementation gate

Before enabling IP-based quotas, run a controlled test through the real Supabase gateway using (a) no IP header, (b) a deliberately spoofed `cf-connecting-ip`, and (c) a deliberately spoofed `x-forwarded-for`. Inspect only redacted/aggregate evidence and prove which value reaches the function from the gateway. Until that is established, do not key a limiter on either header.

A robust rollout should combine Turnstile verification with atomic server-side quotas and one-time upload-attempt records. CAPTCHA alone is not a quota, and per-IP limiting alone does not stop distributed abuse.

References:
- Supabase log field reference: https://supabase.com/docs/guides/observability/log-field-reference
- Supabase Edge Function logging: https://supabase.com/docs/guides/functions/logging
- Supabase Edge Function rate limiting: https://supabase.com/docs/guides/functions/examples/rate-limiting
- Supabase Cloudflare Turnstile example: https://supabase.com/docs/guides/functions/examples/cloudflare-turnstile-captcha


## Turnstile verification requirements (checked against current vendor docs)

The implementation should validate Turnstile directly inside `human-code-api` before the handler creates any signed upload capability. A separate public verification endpoint that returns only `{success:true}` is not sufficient unless the result is cryptographically bound to the exact upload request; otherwise a caller could reuse the verification result.

Server-side validation requirements:

- Require a non-empty token no longer than 2,048 characters.
- POST to Cloudflare Siteverify using the server-side secret stored only in Supabase Function secrets.
- Fail closed on missing secret, network error, non-2xx response, malformed response, or unsuccessful validation.
- Require the expected hostname and an explicit action such as `question_voice_prepare`; do not accept a token issued for another page/action.
- Treat tokens as single-use and short-lived (Cloudflare documents a five-minute validity period). Reset/re-render the widget after each attempted submission.
- Use a UUID idempotency key only to safely retry the same verification attempt; do not use it to make a fresh token reusable.
- Do not pass `remoteip` until the Edge Function's client-IP header has been proven trustworthy. Cloudflare marks this parameter optional.

The official Supabase example currently reads the first `x-forwarded-for` value. Do not copy that logic into a security limiter without independent proof that the gateway sanitizes the header: the first value can be caller-supplied in common proxy configurations. Turnstile validation does not require sending the IP.

### Remaining configuration required

- A Cloudflare Turnstile **site key** for the browser widget (public).
- A Cloudflare Turnstile **secret key** stored as a Supabase Edge Function secret (private).
- An exact allowed hostname list for the production site and any explicitly approved test hostname.
- A reviewed decision about whether anonymous audio intake should be CAPTCHA-gated for every upload or only after an abuse threshold.

No credentials have been created or changed as part of this draft.

References:
- Supabase Turnstile Edge Function example: https://supabase.com/docs/guides/functions/examples/cloudflare-turnstile
- Cloudflare Siteverify requirements, token length, single-use behavior, and five-minute validity: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
