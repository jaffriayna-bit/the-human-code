// Embedded PostgreSQL behavior tests for the inbox-audio cleanup protocol.
// This fixture tests SQL mechanics only; it is not Supabase schema parity,
// Storage integration, or independent-session concurrency testing.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { PGlite } from "npm:@electric-sql/pglite";

Deno.test("inbox audio cleanup tombstones, fences stale workers, and blocks late submit", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.question_requests (
        id uuid primary key default gen_random_uuid(),
        question text not null,
        question_audio_path text,
        question_audio_mime_type text,
        question_audio_duration_seconds integer,
        language text not null,
        preferred_session_mode text not null,
        lookup_token uuid not null default gen_random_uuid(),
        created_at timestamptz not null default now()
      );
      create table public.question_request_write_leases (
        id uuid primary key default gen_random_uuid(),
        request_id uuid not null references public.question_requests(id) on delete cascade,
        lease_type text not null,
        storage_path text,
        sender text,
        expires_at timestamptz not null,
        committed_at timestamptz
      );
      create table public.question_inbox_upload_leases (
        id uuid primary key default gen_random_uuid(),
        storage_path text not null unique,
        mime_type text not null,
        duration_seconds integer not null,
        expires_at timestamptz not null,
        attached_request_id uuid references public.question_requests(id) on delete set null,
        consumed_at timestamptz
      );
    `);

    const migration = await Deno.readTextFile(
      new URL("../20261226_inbox_audio_orphan_cleanup.sql", import.meta.url),
    );
    await db.exec(migration);

    const orphanId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const orphanPath = `question-inbox/${orphanId}.webm`;
    await db.query(
      `insert into public.question_inbox_upload_leases
        (id, storage_path, mime_type, duration_seconds, expires_at)
       values ($1, $2, 'audio/webm', 45, now() - interval '25 hours')`,
      [orphanId, orphanPath],
    );

    const claimed = await db.query<{
      cleanup_id: string; lease_id: string; storage_path: string; claim_token: string;
    }>(
      "select * from public.claim_question_inbox_audio_orphans(10)",
    );
    assertEquals(claimed.rows.length, 1);
    const first = claimed.rows[0];
    assertEquals(first.lease_id, orphanId);
    assertEquals(first.storage_path, orphanPath);

    const stale = await db.query<{ accepted: boolean }>(
      "select public.finish_question_inbox_audio_cleanup($1, $2, false, false, null) as accepted",
      [first.cleanup_id, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
    );
    assertEquals(stale.rows[0].accepted, false);

    await db.query(
      "update public.question_inbox_audio_cleanup set claim_expires_at = now() - interval '1 second' where id = $1",
      [first.cleanup_id],
    );
    const expiredWorker = await db.query<{ accepted: boolean }>(
      "select public.finish_question_inbox_audio_cleanup($1, $2, false, false, null) as accepted",
      [first.cleanup_id, first.claim_token],
    );
    assertEquals(expiredWorker.rows[0].accepted, false, "an expired worker claim must be fenced");

    const renewedClaim = await db.query<{ cleanup_id: string; claim_token: string }>(
      "select * from public.claim_question_inbox_audio_orphans(10)",
    );
    assertEquals(renewedClaim.rows.length, 1);
    assert(renewedClaim.rows[0].claim_token !== first.claim_token);

    const retryable = await db.query<{ accepted: boolean }>(
      "select public.finish_question_inbox_audio_cleanup($1, $2, false, false, 'storage_list_failed') as accepted",
      [renewedClaim.rows[0].cleanup_id, renewedClaim.rows[0].claim_token],
    );
    assertEquals(retryable.rows[0].accepted, true);

    await db.exec(
      "update public.question_inbox_audio_cleanup set not_before = now() - interval '1 second'",
    );
    const reclaimed = await db.query<{ cleanup_id: string; claim_token: string }>(
      "select * from public.claim_question_inbox_audio_orphans(10)",
    );
    assertEquals(reclaimed.rows.length, 1);
    assert(reclaimed.rows[0].claim_token !== first.claim_token, "reclaim must rotate the fencing token");

    const removeFailed = await db.query<{ accepted: boolean }>(
      "select public.finish_question_inbox_audio_cleanup($1, $2, true, false, null) as accepted",
      [reclaimed.rows[0].cleanup_id, reclaimed.rows[0].claim_token],
    );
    assertEquals(removeFailed.rows[0].accepted, true);
    const retryState = await db.query<{ state: string; last_error_code: string }>(
      "select state, last_error_code from public.question_inbox_audio_cleanup where id = $1",
      [reclaimed.rows[0].cleanup_id],
    );
    assertEquals(retryState.rows[0], {
      state: "retryable_error",
      last_error_code: "storage_remove_failed",
    });

    await db.exec(
      "update public.question_inbox_audio_cleanup set not_before = now() - interval '1 second'",
    );
    const afterRemoveFailure = await db.query<{ cleanup_id: string; claim_token: string }>(
      "select * from public.claim_question_inbox_audio_orphans(10)",
    );
    assertEquals(afterRemoveFailure.rows.length, 1);
    assert(afterRemoveFailure.rows[0].claim_token !== reclaimed.rows[0].claim_token);

    const removed = await db.query<{ accepted: boolean }>(
      "select public.finish_question_inbox_audio_cleanup($1, $2, true, true, null) as accepted",
      [afterRemoveFailure.rows[0].cleanup_id, afterRemoveFailure.rows[0].claim_token],
    );
    assertEquals(removed.rows[0].accepted, true);

    await db.exec(
      "update public.question_inbox_audio_cleanup set not_before = now() - interval '1 second'",
    );
    const verify = await db.query<{ claim_token: string }>(
      "select * from public.claim_question_inbox_audio_orphans(10)",
    );
    assertEquals(verify.rows.length, 1);
    const missing = await db.query<{ accepted: boolean }>(
      "select public.finish_question_inbox_audio_cleanup($1, $2, false, false, null) as accepted",
      [reclaimed.rows[0].cleanup_id, verify.rows[0].claim_token],
    );
    assertEquals(missing.rows[0].accepted, true);

    // Tombstone exists before a valid, not-yet-expired upload is submitted.
    const blockedId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const blockedPath = `question-inbox/${blockedId}.webm`;
    await db.query(
      `insert into public.question_inbox_upload_leases
        (id, storage_path, mime_type, duration_seconds, expires_at)
       values ($1, $2, 'audio/webm', 30, now() + interval '1 hour')`,
      [blockedId, blockedPath],
    );
    await db.query(
      `insert into public.question_inbox_audio_cleanup
        (lease_id, storage_path, state, not_before)
       values ($1, $2, 'purged', now() + interval '24 hours')`,
      [blockedId, blockedPath],
    );

    let submissionBlocked = false;
    try {
      await db.query(
        "select * from public.submit_question_request_with_audio($1, $2, $3, $4, $5, $6, $7)",
        ["A valid question long enough", blockedPath, "audio/webm", 30, "en", "voice_messages", blockedId],
      );
    } catch (error) {
      submissionBlocked = String(error).includes("quarantined for cleanup");
    }
    assert(submissionBlocked, "submission must reject a lease with any cleanup tombstone");

    const consumedId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await db.query(
      `insert into public.question_requests
        (id, question, language, preferred_session_mode)
       values ($1, 'Previously submitted question', 'en', 'voice_messages')`,
      [consumedId],
    );
    const consumedLeaseId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    await db.query(
      `insert into public.question_inbox_upload_leases
        (id, storage_path, mime_type, duration_seconds, expires_at, attached_request_id, consumed_at)
       values ($1, $2, 'audio/webm', 30, now() - interval '30 days', $3, now() - interval '29 days')`,
      [consumedLeaseId, `question-inbox/${consumedLeaseId}.webm`, consumedId],
    );
    await db.query("delete from public.question_requests where id = $1", [consumedId]);
    const notOrphaned = await db.query(
      "select * from public.claim_question_inbox_audio_orphans(10)",
    );
    assertEquals(notOrphaned.rows.length, 0, "consumed lease remains excluded after ON DELETE SET NULL");

    const permissions = await db.query<{
      service_can_execute: boolean; anon_can_execute: boolean; authenticated_can_execute: boolean;
    }>(`
      select
        has_function_privilege('service_role', 'public.claim_question_inbox_audio_orphans(integer)', 'EXECUTE') as service_can_execute,
        has_function_privilege('anon', 'public.claim_question_inbox_audio_orphans(integer)', 'EXECUTE') as anon_can_execute,
        has_function_privilege('authenticated', 'public.claim_question_inbox_audio_orphans(integer)', 'EXECUTE') as authenticated_can_execute
    `);
    assertEquals(permissions.rows[0], {
      service_can_execute: true,
      anon_can_execute: false,
      authenticated_can_execute: false,
    });
  } finally {
    await db.close();
  }
});
