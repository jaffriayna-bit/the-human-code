// Real PostgreSQL multi-session tests for inbox audio cleanup locking.
// Runs only against the disposable PostgreSQL service in GitHub Actions.
import { assert, assertEquals } from "jsr:@std/assert@1";
import postgres from "npm:postgres@3.4.5";

const url = Deno.env.get("DATABASE_URL");
if (!url) throw new Error("DATABASE_URL is required for PostgreSQL integration tests");
const db = postgres(url, { max: 10, idle_timeout: 5, connect_timeout: 10 });

const schema = `
  drop schema if exists public cascade;
  create schema public;
  drop role if exists anon;
  drop role if exists authenticated;
  drop role if exists service_role;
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
`;

const migration = (await Deno.readTextFile(
  new URL("../20261226_inbox_audio_orphan_cleanup.sql", import.meta.url),
))
  // The migration begins with comments, so match transaction wrappers
  // as standalone SQL lines rather than assuming BEGIN is the first line.
  .replace(/^\s*begin;\s*$/im, "")
  .replace(/^\s*commit;\s*$/im, "");

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

async function withTransaction<T>(fn: (tx: ReturnType<typeof postgres> extends never ? never : any) => Promise<T>) {
  // A dedicated single-connection pool guarantees this transaction owns one
  // physical PostgreSQL session. Separate calls create independent sessions.
  const session = postgres(url!, { max: 1, idle_timeout: 5, connect_timeout: 10 });
  try {
    return await session.begin(fn);
  } finally {
    await session.end({ timeout: 5 });
  }
}

async function addLease(id: string, hoursFromNow: number) {
  await db.unsafe(
    `insert into public.question_inbox_upload_leases
      (id, storage_path, mime_type, duration_seconds, expires_at)
     values ($1, $2, 'audio/webm', 45, now() + ($3::text || ' hours')::interval)`,
    [id, `question-inbox/${id}.webm`, hoursFromNow],
  );
}

async function waitForLock(applicationName: string) {
  for (let i = 0; i < 100; i++) {
    const rows = await db.unsafe(
      `select wait_event_type from pg_stat_activity
       where application_name = $1 and state = 'active'`,
      [applicationName],
    );
    if (rows.some((row) => row.wait_event_type === "Lock")) return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`connection ${applicationName} did not wait on a database lock`);
}

Deno.test({
  name: "real PostgreSQL: inbox audio cleanup concurrency and fencing",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    await db.unsafe(schema);
    await db.unsafe(migration);

    // Submission owns the lease row until transaction commit. SKIP LOCKED
    // must prevent cleanup from claiming it while the submit transaction is open.
    const submitFirstId = "11111111-1111-4111-8111-111111111111";
    await addLease(submitFirstId, 1);
    const submitLocked = deferred();
    const releaseSubmit = deferred();
    const submitTx = withTransaction(async (tx) => {
      await tx.unsafe(
        `select * from public.submit_question_request_with_audio(
          $1, $2, 'audio/webm', 45, 'en', 'voice_messages', $3
        )`,
        ["Question while submit holds the lease", `question-inbox/${submitFirstId}.webm`, submitFirstId],
      );
      submitLocked.resolve();
      await releaseSubmit.promise;
    });
    await submitLocked.promise;
    const skipped = await db.unsafe("select * from public.claim_question_inbox_audio_orphans(10)");
    assertEquals(skipped.length, 0, "cleanup must skip the locked/consumed lease");
    releaseSubmit.resolve();
    await submitTx;
    const afterSubmit = await db.unsafe("select * from public.claim_question_inbox_audio_orphans(10)");
    assertEquals(afterSubmit.length, 0, "consumed upload must never become an orphan");

    // Cleanup owns the lease first and writes the tombstone. Submission on a
    // second connection must wait for commit, then reject against the tombstone.
    const cleanupFirstId = "22222222-2222-4222-8222-222222222222";
    await addLease(cleanupFirstId, -25);
    const cleanupLocked = deferred();
    const releaseCleanup = deferred();
    let claimed: any[] = [];
    const cleanupTx = withTransaction(async (tx) => {
      claimed = await tx.unsafe("select * from public.claim_question_inbox_audio_orphans(1)");
      cleanupLocked.resolve();
      await releaseCleanup.promise;
    });
    await cleanupLocked.promise;
    assertEquals(claimed.length, 1);
    assertEquals(claimed[0].lease_id, cleanupFirstId);

    const submitter = withTransaction(async (tx) => {
      await tx.unsafe("set local application_name = 'cleanup-race-submitter'");
      return await tx.unsafe(
        `select * from public.submit_question_request_with_audio(
          $1, $2, 'audio/webm', 45, 'en', 'voice_messages', $3
        )`,
        ["Question racing cleanup claim", `question-inbox/${cleanupFirstId}.webm`, cleanupFirstId],
      );
    });
    await waitForLock("cleanup-race-submitter");
    releaseCleanup.resolve();
    await cleanupTx;

    let quarantined = false;
    try {
      await submitter;
    } catch (error) {
      quarantined = String(error).includes("quarantined for cleanup");
    }
    assert(quarantined, "submission must reject after cleanup tombstone commits");
    const noRequest = await db.unsafe(
      "select count(*)::int as n from public.question_requests where question = $1",
      ["Question racing cleanup claim"],
    );
    assertEquals(noRequest[0].n, 0);

    // Two independent transaction callbacks hold separate PostgreSQL sessions.
    // SKIP LOCKED must distribute distinct eligible lease rows.
    const workerIds = [
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444",
    ];
    for (const id of workerIds) await addLease(id, -25);
    const workerAReady = deferred();
    const workerBReady = deferred();
    const releaseWorkers = deferred();
    let batchA: any[] = [];
    let batchB: any[] = [];
    const workerA = withTransaction(async (tx) => {
      batchA = await tx.unsafe("select * from public.claim_question_inbox_audio_orphans(1)");
      workerAReady.resolve();
      await releaseWorkers.promise;
    });
    await workerAReady.promise;
    const workerB = withTransaction(async (tx) => {
      batchB = await tx.unsafe("select * from public.claim_question_inbox_audio_orphans(1)");
      workerBReady.resolve();
      await releaseWorkers.promise;
    });
    await workerBReady.promise;
    assertEquals(batchA.length, 1);
    assertEquals(batchB.length, 1);
    assert(batchA[0].lease_id !== batchB[0].lease_id, "workers must not claim the same lease");
    releaseWorkers.resolve();
    await Promise.all([workerA, workerB]);

    // Reclaiming an expired claim rotates its fencing token; the stale token cannot finish.
    const staleFenceId = "55555555-5555-4555-8555-555555555555";
    await addLease(staleFenceId, -25);
    const first = await db.unsafe("select * from public.claim_question_inbox_audio_orphans(1)");
    assertEquals(first.length, 1);
    await db.unsafe(
      "update public.question_inbox_audio_cleanup set claim_expires_at = now() - interval '1 second' where id = $1",
      [first[0].cleanup_id],
    );
    const second = await db.unsafe("select * from public.claim_question_inbox_audio_orphans(1)");
    assertEquals(second.length, 1);
    assert(second[0].claim_token !== first[0].claim_token);
    const stale = await db.unsafe(
      "select public.finish_question_inbox_audio_cleanup($1, $2, false, false, null) as accepted",
      [first[0].cleanup_id, first[0].claim_token],
    );
    assertEquals(stale[0].accepted, false);
    const current = await db.unsafe(
      "select public.finish_question_inbox_audio_cleanup($1, $2, false, false, null) as accepted",
      [second[0].cleanup_id, second[0].claim_token],
    );
    assertEquals(current[0].accepted, true);

    // A concurrent claimant must skip a lease row locked by another session.
    const lockedLeaseId = "66666666-6666-4666-8666-666666666666";
    await addLease(lockedLeaseId, -25);
    const lockClaim = await db.unsafe("select * from public.claim_question_inbox_audio_orphans(1)");
    assertEquals(lockClaim.length, 1);
    await db.unsafe(
      "update public.question_inbox_audio_cleanup set claim_expires_at = now() - interval '1 second' where lease_id = $1",
      [lockedLeaseId],
    );

    const lockReady = deferred();
    const releaseLock = deferred();
    const lockTx = withTransaction(async (tx) => {
      await tx.unsafe(
        "select id from public.question_inbox_upload_leases where id = $1 for update",
        [lockedLeaseId],
      );
      lockReady.resolve();
      await releaseLock.promise;
    });
    await lockReady.promise;
    const concurrentClaim = await db.unsafe("select * from public.claim_question_inbox_audio_orphans(10)");
    assertEquals(concurrentClaim.length, 0, "claim must skip a lease locked by another session");
    releaseLock.resolve();
    await lockTx;
  },
});
