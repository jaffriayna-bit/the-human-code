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
  assert(cleanupContract.includes("consumed_at remains populated"), "consumed leases must remain distinguishable after parent deletion");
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
