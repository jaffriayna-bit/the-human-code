// Embedded PostgreSQL integration test for the isolated call-start guard.
// This validates SQL/function behavior in PGlite, not Supabase auth, RLS,
// production schema parity, or concurrent independent database sessions.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { PGlite } from "npm:@electric-sql/pglite";

Deno.test("single active call-start guard blocks duplicates and permits expiry recovery", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.question_requests (
        id uuid primary key,
        status text not null,
        deletion_requested_at timestamptz null
      );
      create table public.question_request_write_leases (
        id uuid primary key default gen_random_uuid(),
        request_id uuid not null references public.question_requests(id) on delete cascade,
        lease_type text not null,
        expires_at timestamptz not null,
        committed_at timestamptz null
      );
    `);

    const migration = await Deno.readTextFile(
      new URL("../20261226_single_active_call_start_lease.sql", import.meta.url),
    );
    await db.exec(migration);

    const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await db.query(
      "insert into public.question_requests(id, status) values ($1, 'payment_confirmed')",
      [requestId],
    );

    const first = await db.query<{ lease_id: string; expires_at: string }>(
      "select * from public.begin_question_call_start($1)",
      [requestId],
    );
    assertEquals(first.rows.length, 1);

    let blocked = false;
    try {
      await db.query("select * from public.begin_question_call_start($1)", [requestId]);
    } catch {
      blocked = true;
    }
    assert(blocked, "a second unexpired call-start lease must be rejected");

    await db.query(
      `update public.question_request_write_leases
       set expires_at = now() - interval '1 second'
       where id = $1`,
      [first.rows[0].lease_id],
    );

    const recovered = await db.query<{ lease_id: string; expires_at: string }>(
      "select * from public.begin_question_call_start($1)",
      [requestId],
    );
    assertEquals(recovered.rows.length, 1);
    assert(recovered.rows[0].lease_id !== first.rows[0].lease_id);
  } finally {
    await db.close();
  }
});
