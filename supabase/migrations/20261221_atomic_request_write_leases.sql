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

-- Extend the draft job state machine with an explicit lease-expiry wait.
alter table public.privacy_deletion_jobs
  drop constraint if exists privacy_deletion_jobs_state_check;
alter table public.privacy_deletion_jobs
  add constraint privacy_deletion_jobs_state_check
  check (state in ('pending_storage', 'waiting_upload_expiry', 'storage_removed', 'deleted'));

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

-- Serialize owner status transitions against deletion claim.
create or replace function public.update_question_request_status(
  p_request_id uuid,
  p_status text,
  p_review_note text,
  p_payment_instructions text,
  p_session_instructions text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_deletion_requested_at timestamptz;
  v_allowed boolean;
begin
  select q.status, q.deletion_requested_at
    into v_status, v_deletion_requested_at
    from public.question_requests q
    where q.id = p_request_id
    for update;

  if not found or v_deletion_requested_at is not null then
    return false;
  end if;

  v_allowed :=
    (v_status = 'pending_review' and p_status in ('approved', 'rejected'))
    or (v_status = 'approved' and p_status = 'payment_confirmed')
    or (v_status = 'payment_confirmed' and p_status = 'conversation_completed');

  if not v_allowed then
    return false;
  end if;

  update public.question_requests
    set status = p_status,
        review_note = case when p_status in ('approved', 'rejected') then nullif(left(btrim(coalesce(p_review_note, '')), 1000), '') else review_note end,
        payment_instructions = case when p_status = 'approved' then nullif(left(btrim(coalesce(p_payment_instructions, '')), 1500), '') else payment_instructions end,
        session_instructions = case when p_session_instructions is not null and btrim(p_session_instructions) <> '' then left(btrim(p_session_instructions), 2000) else session_instructions end,
        reviewed_at = case when p_status in ('approved', 'rejected') then now() else reviewed_at end,
        payment_confirmed_at = case when p_status = 'payment_confirmed' then now() else payment_confirmed_at end,
        conversation_completed_at = case when p_status = 'conversation_completed' then now() else conversation_completed_at end,
        updated_at = now()
    where id = p_request_id;

  return true;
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
  v_storage_paths jsonb := '[]'::jsonb;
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

  -- Parent is locked and deletion marker is not yet set, so all RPC-mediated
  -- commits have completed or will be rejected after this transaction commits.
  select coalesce(jsonb_agg(paths.storage_path), '[]'::jsonb)
    into v_storage_paths
    from (
      select q.question_audio_path as storage_path
        from public.question_requests q
        where q.id = p_request_id and q.question_audio_path is not null
      union
      select vm.storage_path
        from public.voice_messages vm
        where vm.request_id = p_request_id
    ) as paths;

  insert into public.privacy_deletion_audit(record_type, record_id, outcome, actor_user_id, details)
    values ('question_request', p_request_id, 'requested', p_requested_by,
      'Owner-authorized deletion claimed; waiting for request write leases when applicable.')
    returning id into v_audit_id;

  insert into public.privacy_deletion_jobs(record_type, record_id, storage_paths, state,
      audit_id, requested_by, not_before)
    values ('question_request', p_request_id, v_storage_paths,
      case when v_not_before is not null and v_not_before > now()
        then 'waiting_upload_expiry' else 'pending_storage' end,
      v_audit_id, p_requested_by, v_not_before)
    returning id into v_job_id;

  update public.question_requests
    set deletion_requested_at = now(), updated_at = now()
    where id = p_request_id;

  return query select v_job_id, v_audit_id, v_not_before;
end;
$$;

-- Pre-request voice uploads need their own lease because question_requests
-- does not exist yet when question_voice_prepare issues a signed URL.
create table if not exists public.question_inbox_upload_leases (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav')),
  duration_seconds integer not null check (duration_seconds between 1 and 300),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attached_request_id uuid null references public.question_requests(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint question_inbox_upload_path_check check (
    storage_path ~ '^question-inbox/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\\.(webm|ogg|mp4|mp3|wav)
revoke all on function public.begin_question_inbox_upload(text, text, integer) from public, anon, authenticated;
revoke all on function public.submit_question_request_with_audio(text, text, text, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.begin_question_inbox_upload(text, text, integer) to service_role;
grant execute on function public.submit_question_request_with_audio(text, text, text, integer, text, text, uuid) to service_role;

revoke all on function public.update_question_request_status(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_question_request_status(uuid, text, text, text, text) to service_role;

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
-- 3. Route admin_question_update through update_question_request_status; it
--    locks the parent and rejects status changes after deletion is claimed.
-- 4. Deploy guarded upload issuance before enabling deletion; wait out legacy
--    signed URLs issued by the old code (at least two hours plus margin).
-- 5. External Daily rooms need compensating cleanup if room creation succeeds
--    but finish_question_call_start fails.
-- 6. This migration depends on the two earlier draft migrations and has not
--    been applied or runtime-tested.

  )
);

create index if not exists question_inbox_upload_leases_expiry_idx
  on public.question_inbox_upload_leases(expires_at)
  where attached_request_id is null;

alter table public.question_inbox_upload_leases enable row level security;
revoke all on table public.question_inbox_upload_leases from public, anon, authenticated;
grant all on table public.question_inbox_upload_leases to service_role;

-- Register an inbox lease before creating the signed upload URL.
create or replace function public.begin_question_inbox_upload(
  p_storage_path text,
  p_mime_type text,
  p_duration_seconds integer
)
returns table(lease_id uuid, expires_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $
declare
  v_expiry timestamptz := now() + interval '2 hours 5 minutes';
  v_lease_id uuid;
begin
  if p_mime_type not in ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav')
     or p_duration_seconds < 1 or p_duration_seconds > 300 then
    raise exception 'invalid voice upload metadata';
  end if;
  if p_storage_path !~ '^question-inbox/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\\.(webm|ogg|mp4|mp3|wav)
revoke all on function public.update_question_request_status(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_question_request_status(uuid, text, text, text, text) to service_role;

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
-- 3. Route admin_question_update through update_question_request_status; it
--    locks the parent and rejects status changes after deletion is claimed.
-- 4. Deploy guarded upload issuance before enabling deletion; wait out legacy
--    signed URLs issued by the old code (at least two hours plus margin).
-- 5. External Daily rooms need compensating cleanup if room creation succeeds
--    but finish_question_call_start fails.
-- 6. This migration depends on the two earlier draft migrations and has not
--    been applied or runtime-tested.
 then
    raise exception 'invalid inbox storage path';
  end if;

  insert into public.question_inbox_upload_leases(storage_path, mime_type, duration_seconds, expires_at)
    values (p_storage_path, p_mime_type, p_duration_seconds, v_expiry)
    returning id into v_lease_id;

  return query select v_lease_id, v_expiry;
end;
$;

-- Attach the exact pre-request upload lease and create the request atomically.
-- The copied request-scoped lease remains uncommitted until signed-URL expiry,
-- so a later deletion waits even if the initial audio was already attached.
create or replace function public.submit_question_request_with_audio(
  p_question text,
  p_audio_path text,
  p_audio_mime_type text,
  p_audio_duration_seconds integer,
  p_language text,
  p_preferred_session_mode text,
  p_upload_lease_id uuid
)
returns table(request_id uuid, lookup_token uuid, created_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $
declare
  v_request public.question_requests%rowtype;
  v_lease public.question_inbox_upload_leases%rowtype;
begin
  if length(coalesce(p_question, '')) > 3000
     or (length(trim(coalesce(p_question, ''))) < 10 and p_audio_path is null) then
    raise exception 'question text is invalid';
  end if;
  if p_language not in ('en', 'ur')
     or p_preferred_session_mode not in ('audio_call', 'voice_messages') then
    raise exception 'question preferences are invalid';
  end if;

  if p_audio_path is not null then
    if p_upload_lease_id is null or p_audio_mime_type is null
       or p_audio_duration_seconds is null then
      raise exception 'voice upload lease and metadata are required';
    end if;

    select * into v_lease
      from public.question_inbox_upload_leases l
      where l.id = p_upload_lease_id
      for update;

    if not found or v_lease.attached_request_id is not null
       or v_lease.storage_path <> p_audio_path
       or v_lease.mime_type <> p_audio_mime_type
       or v_lease.duration_seconds <> p_audio_duration_seconds
       or v_lease.expires_at <= now() then
      raise exception 'voice upload lease is invalid, expired, or already attached';
    end if;
  elsif p_upload_lease_id is not null or p_audio_mime_type is not null
        or p_audio_duration_seconds is not null then
    raise exception 'unexpected voice upload metadata';
  end if;

  insert into public.question_requests(
    question, question_audio_path, question_audio_mime_type,
    question_audio_duration_seconds, language, preferred_session_mode
  ) values (
    coalesce(nullif(trim(p_question), ''), 'Voice question attached'),
    p_audio_path, p_audio_mime_type, p_audio_duration_seconds,
    p_language, p_preferred_session_mode
  )
  returning * into v_request;

  if p_audio_path is not null then
    update public.question_inbox_upload_leases
      set attached_request_id = v_request.id
      where id = p_upload_lease_id;

    insert into public.question_request_write_leases(
      request_id, lease_type, storage_path, sender, expires_at
    ) values (
      v_request.id, 'voice_upload', p_audio_path, 'client', v_lease.expires_at
    );
  end if;

  return query select v_request.id, v_request.lookup_token, v_request.created_at;
end;
$;

-- All RPCs are callable only by the trusted Edge Function service role.
revoke all on function public.update_question_request_status(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_question_request_status(uuid, text, text, text, text) to service_role;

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
-- 3. Route admin_question_update through update_question_request_status; it
--    locks the parent and rejects status changes after deletion is claimed.
-- 4. Deploy guarded upload issuance before enabling deletion; wait out legacy
--    signed URLs issued by the old code (at least two hours plus margin).
-- 5. External Daily rooms need compensating cleanup if room creation succeeds
--    but finish_question_call_start fails.
-- 6. This migration depends on the two earlier draft migrations and has not
--    been applied or runtime-tested.
