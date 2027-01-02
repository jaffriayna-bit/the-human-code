// Static source-contract tests only. These do not execute PostgreSQL or prove
// runtime locking, RLS, grants, or Storage behavior. Those require staging.
import { assert, assertMatch } from "jsr:@std/assert@1";

const migration = await Deno.readTextFile(
  new URL("../20261221_atomic_request_write_leases.sql", import.meta.url),
);
const callStartGuard = await Deno.readTextFile(
  new URL("../20261226_single_active_call_start_lease.sql", import.meta.url),
);
const cleanupContract = await Deno.readTextFile(
  "docs/INBOX_AUDIO_ORPHAN_RECONCILER_SQL_CONTRACT.md",
);
const implementationDesign = await Deno.readTextFile(
  "docs/INBOX_AUDIO_ORPHAN_RECONCILER_IMPLEMENTATION_DESIGN.md",
);

function functionBody(sql: string, name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}`);
  assert(start >= 0, `missing function definition: ${name}`);
  const end = sql.indexOf("$function$;", start);
  assert(end > start, `missing function terminator: ${name}`);
  return sql.slice(start, end);
}

Deno.test("question submission locks the inbox lease before attaching it", () => {
  const body = functionBody(migration, "submit_question_request_with_audio");
  assertMatch(body, /from public\.question_inbox_upload_leases[\s\S]*?for update/i);
  assertMatch(body, /consumed_at is not null/i);
  assertMatch(body, /attached_request_id is not null/i);
  assertMatch(body, /expires_at <= now\(\)/i);
  assertMatch(body, /set attached_request_id = v_request\.id, consumed_at = now\(\)/i);
});

Deno.test("orphan contract never treats a null request id alone as orphan proof", () => {
  assertMatch(cleanupContract, /attached_request_id is null[\s\S]*?consumed_at is null/i);
  assertMatch(cleanupContract, /on delete set null/i);
  assert(/consumed_at` remains populated/i.test(cleanupContract), "consumed leases must remain distinguishable after parent deletion");
});

Deno.test("cleanup contract documents both sides of the shared lease-row lock", () => {
  assertMatch(cleanupContract, /submit_question_request_with_audio/i);
  assertMatch(cleanupContract, /claim_question_inbox_audio_orphans/i);
  assertMatch(cleanupContract, /same upload lease row first/i);
  assertMatch(implementationDesign, /does \*\*not\*\* yet check for an active orphan-cleanup/i);
});

Deno.test("call-start guard has a partial unique index for live leases", () => {
  assertMatch(callStartGuard, /create unique index if not exists[\s\S]*?on public\.question_request_write_leases\(request_id\)/i);
  assertMatch(callStartGuard, /where lease_type = 'call_start' and committed_at is null/i);
  assertMatch(callStartGuard, /for update/i);
});

const inboxCleanup = await Deno.readTextFile(
  new URL("../20261226_inbox_audio_orphan_cleanup.sql", import.meta.url),
);

Deno.test("inbox cleanup claim locks lease rows and excludes consumed uploads", () => {
  assertMatch(inboxCleanup, /for update of l skip locked/i);
  assertMatch(inboxCleanup, /attached_request_id is null[\s\S]*?consumed_at is null/i);
  assertMatch(inboxCleanup, /expires_at <= now\(\) - interval '24 hours'/i);
});

Deno.test("submission checks cleanup tombstone after locking upload lease", () => {
  const body = functionBody(inboxCleanup, "submit_question_request_with_audio");
  const lockAt = body.indexOf("for update");
  const tombstoneAt = body.indexOf("from public.question_inbox_audio_cleanup");
  const insertAt = body.indexOf("insert into public.question_requests");
  assert(lockAt >= 0 && tombstoneAt > lockAt && insertAt > tombstoneAt);
  assertMatch(body, /voice upload lease is quarantined for cleanup/i);
});

Deno.test("cleanup finalization is fenced and tombstones are retained", () => {
  assertMatch(inboxCleanup, /claim_token is distinct from p_claim_token/i);
  assertMatch(inboxCleanup, /not_before = now\(\) \+ interval '24 hours'/i);
  assertMatch(inboxCleanup, /on delete restrict/i);
  assertMatch(inboxCleanup, /revoke all on function public\.claim_question_inbox_audio_orphans/i);
});

const consentMigration = await Deno.readTextFile(
  new URL("../20270102_ai_processing_consent_audit.sql", import.meta.url),
);
const edgeFunctionSource = await Deno.readTextFile(
  new URL("../../functions/human-code-api/index.ts", import.meta.url),
);

Deno.test("AI consent audit stores metadata only and blocks direct client table access", () => {
  assertMatch(consentMigration, /user_id uuid not null references auth\.users/i);
  assertMatch(consentMigration, /feature text not null check/i);
  assertMatch(consentMigration, /consent_version text not null/i);
  assertMatch(consentMigration, /created_at timestamptz not null default now\(\)/i);
  assertMatch(consentMigration, /enable row level security/i);
  assertMatch(consentMigration, /revoke all on table public\.privacy_consent_events from anon, authenticated/i);
  assertMatch(consentMigration, /grant insert on table public\.privacy_consent_events to service_role/i);
  assert(!/\b(story_text|transcript_text|audio_payload|request_payload)\b/i.test(consentMigration), "consent audit schema must not define submitted-content fields");
});

Deno.test("both AI endpoints validate consent after authenticating the caller", () => {
  assertMatch(edgeFunctionSource, /const requireAiConsent = async/i);
  assertMatch(edgeFunctionSource, /requestBody\?\.consent !== true/i);
  assertMatch(edgeFunctionSource, /requestBody\?\.consent_version !== requiredVersion/i);
  assertMatch(edgeFunctionSource, /from\("privacy_consent_events"\)\.insert/i);
  const storyAuth = edgeFunctionSource.indexOf("memberAuth.user.id, \"story_decoder\", body");
  const storyBranch = edgeFunctionSource.indexOf('if (action === "story_decode")');
  const voiceAuth = edgeFunctionSource.indexOf("voiceUser.user.id, \"ai_voice_conversation\", body");
  const voiceBranch = edgeFunctionSource.indexOf('if (action === "voice_chat")');
  assert(storyBranch >= 0 && storyAuth > storyBranch, "Story Decoder must authenticate before consent audit");
  assert(voiceBranch >= 0 && voiceAuth > voiceBranch, "AI Voice must authenticate before consent audit");

  const storyValidation = edgeFunctionSource.indexOf('if (!story && !audioBase64)', storyBranch);
  const storyConsent = edgeFunctionSource.indexOf('memberAuth.user.id, "story_decoder", body', storyBranch);
  const storyProvider = edgeFunctionSource.indexOf('https://api.groq.com/openai/v1/audio/transcriptions', storyBranch);
  assert(storyValidation > storyBranch && storyConsent > storyValidation && storyProvider > storyConsent,
    "Story Decoder must validate basic input, record consent, then call the AI provider");

  const voiceValidation = edgeFunctionSource.indexOf('if (!userText && !audioBase64)', voiceBranch);
  const voiceConsent = edgeFunctionSource.indexOf('voiceUser.user.id, "ai_voice_conversation", body', voiceBranch);
  const voiceProvider = edgeFunctionSource.indexOf('https://api.groq.com/openai/v1/audio/transcriptions', voiceBranch);
  assert(voiceValidation > voiceBranch && voiceConsent > voiceValidation && voiceProvider > voiceConsent,
    "AI Voice must validate basic input, record consent, then call the AI provider");
});
