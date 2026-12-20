-- THE HUMAN CODE: atomic request write leases and deletion claim
-- DRAFT ONLY. Depends on:
--   20261219_retention_deletion_foundation.sql
--   20261220_retryable_deletion_jobs.sql
-- Do not apply to production. This file is a review artifact until the
-- Edge Function integration and local concurrency tests are complete.

begin;

alter table public.question_requests
  add column if not exists deletion_requested_at timestamptz;

alter table public.privacy_deletion_jobs
  add column if not exists not_before timestamptz null;

-- One table coordinates voice uploads and external call-start operations.
-- Uncommitted leases are retained until their expiry, because an already
-- issued signed upload URL may still write an object during that interval.
create table if not exists public.question_request_write_leases (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.question_requests(id) on delete cascade,
  lease_type text not null check (lease_type in ('voice_upload', 'call_start')),
  storage_path text null,
  sender text null check (sender is null or sender in ('client', 'owner')),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  committed_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint question_request_write_leases_path_check check (
    (lease_type = 'voice_upload' and storage_path is not null and sender is not null)
    or (lease_type = 'call_start' and storage_path is null and sender is null)
  )
);

create unique index if not exists question_request_write_leases_storage_path_uidx
  on public.question_request_write_leases(storage_path)
  where storage_path is not null;

create index if not exists question_request_write_leases_request_expiry_idx
  on public.question_request_write_leases(request_id, expires_at)
  where committed_at is null;

alter table public.question_request_write_leases enable row level security;
revoke all on table public.question_request_write_leases from public, anon, authenticated;
grant all on table public.question_request_write_leases to service_role;

-- Create a lease before issuing the signed upload URL.
create or replace function public.begin_question_voice_upload(
  p_request_id uuid,
  p_storage_path text,
  p_sender text
)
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
  if p_sender not in ('client', 'owner') then
    raise exception 'invalid sender';
  end if;
  if p_storage_path !~ ('^' || p_request_id::text ||
      '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\.(webm|ogg|mp4|mp3|wav)$') then
    raise exception 'invalid storage path';
  end if;

  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found or v_status <> 'payment_confirmed' or v_deletion_requested_at is not null then
    raise exception 'request is not accepting uploads';
  end if;

  insert into public.question_request_write_leases(request_id, lease_type, storage_path, sender, expires_at)
    values (p_request_id, 'voice_upload', p_storage_path, p_sender, v_expiry)
    returning id into v_lease_id;

  return query select v_lease_id, v_expiry;
end;
$$;

-- Verify the lease and insert voice metadata in the same parent-row transaction.
create or replace function public.commit_question_voice_upload(
  p_request_id uuid,
  p_lease_id uuid,
  p_storage_path text,
  p_sender text,
  p_mime_type text,
  p_duration_seconds integer
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_deletion_requested_at timestamptz;
  v_lease public.question_request_write_leases%rowtype;
  v_message_id uuid;
begin
  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found or v_status <> 'payment_confirmed' or v_deletion_requested_at is not null then
    raise exception 'request is not accepting voice commits';
  end if;

  select * into v_lease
    from public.question_request_write_leases l
    where l.id = p_lease_id and l.request_id = p_request_id
    for update;

  if not found or v_lease.lease_type <> 'voice_upload'
     or v_lease.storage_path <> p_storage_path
     or v_lease.sender <> p_sender
     or v_lease.expires_at < now() then
    raise exception 'upload lease is invalid or expired';
  end if;

  if p_mime_type not in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav')
     or p_duration_seconds < 1 or p_duration_seconds > 300 then
    raise exception 'invalid audio metadata';
  end if;

  select vm.id into v_message_id
    from public.voice_messages vm
    where vm.storage_path = p_storage_path;

  if v_message_id is null then
    insert into public.voice_messages(request_id, sender, storage_path, mime_type, duration_seconds)
      values (p_request_id, p_sender, p_storage_path, p_mime_type, p_duration_seconds)
      returning id into v_message_id;
  end if;

  update public.question_request_write_leases
    set committed_at = coalesce(committed_at, now())
    where id = p_lease_id;

  return v_message_id;
end;
$$;

-- Serialize client/owner text messages against deletion claim.
create or replace function public.send_question_conversation_message(
  p_request_id uuid,
  p_sender text,
  p_message text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_deletion_requested_at timestamptz;
  v_message_id uuid;
begin
  if p_sender not in ('client', 'owner') or length(btrim(p_message)) < 1
     or length(p_message) > 3000 then
    raise exception 'invalid conversation message';
  end if;

  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found or v_status <> 'payment_confirmed' or v_deletion_requested_at is not null then
    raise exception 'conversation is not accepting messages';
  end if;

  insert into public.conversation_messages(request_id, sender, message)
    values (p_request_id, p_sender, btrim(p_message))
    returning id into v_message_id;

  return v_message_id;
end;
$$;

-- Call-start lease: acquire before creating the external Daily room.
-- Keep the lease until the Edge Function finalizes the room/session or it expires.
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

  insert into public.question_request_write_leases(request_id, lease_type, expires_at)
    values (p_request_id, 'call_start', v_expiry)
    returning id into v_lease_id;

  return query select v_lease_id, v_expiry;
end;
$$;

-- Finalize call metadata/session while holding the same parent-row lock.
create or replace function public.finish_question_call_start(
  p_request_id uuid,
  p_lease_id uuid,
  p_initiated_by text,
  p_room_name text,
  p_room_url text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_deletion_requested_at timestamptz;
  v_lease public.question_request_write_leases%rowtype;
  v_session_id uuid;
begin
  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found or v_status <> 'payment_confirmed' or v_deletion_requested_at is not null then
    raise exception 'request is not accepting call finalization';
  end if;

  select * into v_lease
    from public.question_request_write_leases l
    where l.id = p_lease_id and l.request_id = p_request_id
    for update;

  if not found or v_lease.lease_type <> 'call_start' or v_lease.expires_at < now() then
    raise exception 'call-start lease is invalid or expired';
  end if;

  update public.question_requests
    set daily_room_name = p_room_name, daily_room_url = p_room_url, updated_at = now()
    where id = p_request_id;

  insert into public.question_call_sessions(request_id, initiated_by, status, started_at, updated_at, ended_at)
    values (p_request_id, p_initiated_by, 'ringing', now(), now(), null)
    on conflict (request_id) do update
      set initiated_by = excluded.initiated_by, status = 'ringing',
          started_at = excluded.started_at, updated_at = excluded.updated_at, ended_at = null
    returning id into v_session_id;

  update public.question_request_write_leases
    set committed_at = coalesce(committed_at, now())
    where id = p_lease_id;

  return v_session_id;
end;
$$;

-- Atomically create the audit/job and close the parent to all new writes.
-- Active paid sessions are intentionally blocked pending an explicit close.
create or replace function public.claim_question_request_deletion(
  p_request_id uuid,
  p_requested_by uuid
)
returns table(job_id uuid, audit_id uuid, not_before timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_deletion_requested_at timestamptz;
  v_audit_id uuid;
  v_job_id uuid;
  v_not_before timestamptz;
begin
  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found then
    raise exception 'question request not found';
  end if;
  if v_deletion_requested_at is not null then
    raise exception 'deletion has already been claimed';
  end if;
  if v_status = 'payment_confirmed' then
    raise exception 'active paid conversation must be closed before deletion';
  end if;

  select max(l.expires_at) into v_not_before
    from public.question_request_write_leases l
    where l.request_id = p_request_id
      and l.committed_at is null
      and l.expires_at > now();

  insert into public.privacy_deletion_audit(record_type, record_id, outcome, actor_user_id, details)
    values ('question_request', p_request_id, 'requested', p_requested_by,
      'Owner-authorized deletion claimed; waiting for request write leases when applicable.')
    returning id into v_audit_id;

  insert into public.privacy_deletion_jobs(record_type, record_id, storage_paths, state,
      audit_id, requested_by, not_before)
    values ('question_request', p_request_id, '[]'::jsonb, 'pending_storage',
      v_audit_id, p_requested_by, v_not_before)
    returning id into v_job_id;

  update public.question_requests
    set deletion_requested_at = now(), updated_at = now()
    where id = p_request_id;

  return query select v_job_id, v_audit_id, v_not_before;
end;
$$;

-- All RPCs are callable only by the trusted Edge Function service role.
revoke all on function public.begin_question_voice_upload(uuid, text, text) from public, anon, authenticated;
revoke all on function public.commit_question_voice_upload(uuid, uuid, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.send_question_conversation_message(uuid, text, text) from public, anon, authenticated;
revoke all on function public.begin_question_call_start(uuid) from public, anon, authenticated;
revoke all on function public.finish_question_call_start(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.claim_question_request_deletion(uuid, uuid) from public, anon, authenticated;

grant execute on function public.begin_question_voice_upload(uuid, text, text) to service_role;
grant execute on function public.commit_question_voice_upload(uuid, uuid, text, text, text, integer) to service_role;
grant execute on function public.send_question_conversation_message(uuid, text, text) to service_role;
grant execute on function public.begin_question_call_start(uuid) to service_role;
grant execute on function public.finish_question_call_start(uuid, uuid, text, text, text) to service_role;
grant execute on function public.claim_question_request_deletion(uuid, uuid) to service_role;

commit;

-- Important implementation follow-ups:
-- 1. Update the Edge Function to call these RPCs; direct write fallbacks must be removed.
-- 2. The deletion worker must check jobs.not_before before touching Storage,
--    then collect a fresh paginated Storage inventory and reconcile it twice.
-- 3. Add a post-claim question_requests UPDATE guard/RPC. In particular,
--    admin_question_update must lock the parent and reject status changes after
--    deletion_requested_at is set.
-- 4. Deploy guarded upload issuance before enabling deletion; wait out legacy
--    signed URLs issued by the old code (at least two hours plus margin).
-- 5. External Daily rooms need compensating cleanup if room creation succeeds
--    but finish_question_call_start fails.
-- 6. This migration depends on the two earlier draft migrations and has not
--    been applied or runtime-tested.
