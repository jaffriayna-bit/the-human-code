-- THE HUMAN CODE: enforce one in-flight audio call start per request.
-- DRAFT ONLY. Apply to a disposable staging database after the prior draft
-- migrations, then run the concurrency tests in docs/RETENTION_DELETION_TEST_PLAN.md.
-- Do not apply to production as part of this change.

begin;

-- Fail closed rather than silently choosing between multiple in-flight rooms.
do $$
begin
  if exists (
    select 1
      from public.question_request_write_leases
      where lease_type = 'call_start'
        and committed_at is null
      group by request_id
      having count(*) > 1
  ) then
    raise exception
      'cannot add single-call-start guard: duplicate uncommitted call_start leases exist; inspect and reconcile them in staging first';
  end if;
end;
$$;

-- Database backstop: at most one uncommitted call_start lease per request.
create unique index if not exists question_request_write_leases_one_call_start_uidx
  on public.question_request_write_leases(request_id)
  where lease_type = 'call_start' and committed_at is null;

-- The parent-row lock serializes callers. Expired, unfinished leases are
-- closed before checking for another in-flight start. A still-valid lease
-- blocks a second Daily room from being created.
create or replace function public.begin_question_call_start(p_request_id uuid)
returns table(lease_id uuid, expires_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_deletion_requested_at timestamptz;
  v_expiry timestamptz := now() + interval '2 hours 5 minutes';
  v_lease_id uuid;
begin
  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found or v_status <> 'payment_confirmed' or v_deletion_requested_at is not null then
    raise exception 'request is not accepting call starts';
  end if;

  update public.question_request_write_leases as l
    set committed_at = now()
    where l.request_id = p_request_id
      and l.lease_type = 'call_start'
      and l.committed_at is null
      and l.expires_at <= now();

  if exists (
    select 1
      from public.question_request_write_leases l
      where l.request_id = p_request_id
        and l.lease_type = 'call_start'
        and l.committed_at is null
        and l.expires_at > now()
  ) then
    raise exception 'another call start is already in progress';
  end if;

  insert into public.question_request_write_leases(request_id, lease_type, expires_at)
    values (p_request_id, 'call_start', v_expiry)
    returning id into v_lease_id;

  return query select v_lease_id, v_expiry;
end;
$$;

revoke all on function public.begin_question_call_start(uuid) from public, anon, authenticated;
grant execute on function public.begin_question_call_start(uuid) to service_role;

commit;

-- Notes:
-- * finish_question_call_start already marks a successful lease committed.
-- * A failed/abandoned start remains blocking until its 2h5m lease expires;
--   this is intentionally fail-closed and avoids duplicate external rooms.
-- * This migration does not prove runtime behavior. Validate lock serialization,
--   unique-index enforcement, expired-lease recovery, and Daily room cleanup
--   using synthetic requests in isolated staging before any release.
