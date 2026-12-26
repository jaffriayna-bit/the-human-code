-- THE HUMAN CODE: pre-request inbox audio orphan cleanup protocol.
-- DRAFT ONLY. Do not apply to production or enable a worker/scheduler.
-- Requires 20261221_atomic_request_write_leases.sql to be applied first
-- in an isolated disposable database and its schema reviewed.
--
-- Important: Supabase documents that a signed upload can complete after URL
-- expiry when its final request started before expiry. Tombstones therefore
-- remain and purged paths are periodically rechecked; "purged" is not final.

begin;

create table if not exists public.question_inbox_audio_cleanup (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null unique
    references public.question_inbox_upload_leases(id) on delete restrict,
  storage_path text not null unique,
  state text not null default 'removal_pending'
    check (state in ('removal_pending', 'retryable_error', 'purged')),
  not_before timestamptz not null default now(),
  claim_token uuid null,
  claim_expires_at timestamptz null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error_code text null,
  last_observed_missing_at timestamptz null,
  last_removed_at timestamptz null,
  last_reconciled_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint question_inbox_audio_cleanup_claim_pair_check
    check ((claim_token is null) = (claim_expires_at is null))
);

create index if not exists question_inbox_audio_cleanup_due_idx
  on public.question_inbox_audio_cleanup(not_before, claim_expires_at)
  where state in ('removal_pending', 'retryable_error', 'purged');

alter table public.question_inbox_audio_cleanup enable row level security;
revoke all on table public.question_inbox_audio_cleanup from public, anon, authenticated;
grant all on table public.question_inbox_audio_cleanup to service_role;

-- Both this RPC and submit_question_request_with_audio lock the upload lease
-- row first. This common lock order serializes cleanup claims against submit.
create or replace function public.claim_question_inbox_audio_orphans(
  p_batch_size integer default 25
)
returns table(
  cleanup_id uuid,
  lease_id uuid,
  storage_path text,
  claim_token uuid,
  claim_expires_at timestamptz
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_lease record;
  v_cleanup_id uuid;
  v_token uuid;
  v_claim_expires_at timestamptz;
  v_limit integer := greatest(1, least(coalesce(p_batch_size, 25), 100));
begin
  for v_lease in
    select l.id, l.storage_path, c.id as existing_cleanup_id
      from public.question_inbox_upload_leases l
      left join public.question_inbox_audio_cleanup c on c.lease_id = l.id
      where l.attached_request_id is null
        and l.consumed_at is null
        and l.expires_at <= now() - interval '24 hours'
        and (
          c.id is null
          or (
            c.not_before <= now()
            and (c.claim_expires_at is null or c.claim_expires_at <= now())
          )
        )
      order by l.expires_at, l.id
      limit v_limit
      for update of l skip locked
  loop
    -- Recheck the immutable path before creating/reclaiming the tombstone.
    if v_lease.existing_cleanup_id is null then
      insert into public.question_inbox_audio_cleanup(
        lease_id, storage_path, state, not_before,
        claim_token, claim_expires_at, attempt_count
      ) values (
        v_lease.id, v_lease.storage_path, 'removal_pending', now(),
        gen_random_uuid(), now() + interval '5 minutes', 1
      )
      returning id, question_inbox_audio_cleanup.claim_token,
                question_inbox_audio_cleanup.claim_expires_at
        into v_cleanup_id, v_token, v_claim_expires_at;
    else
      update public.question_inbox_audio_cleanup c
        set state = 'removal_pending',
            claim_token = gen_random_uuid(),
            claim_expires_at = now() + interval '5 minutes',
            attempt_count = c.attempt_count + 1,
            updated_at = now()
        where c.id = v_lease.existing_cleanup_id
          and c.storage_path = v_lease.storage_path
        returning c.id, c.claim_token, c.claim_expires_at
          into v_cleanup_id, v_token, v_claim_expires_at;

      if not found then
        continue;
      end if;
    end if;

    cleanup_id := v_cleanup_id;
    lease_id := v_lease.id;
    storage_path := v_lease.storage_path;
    claim_token := v_token;
    claim_expires_at := v_claim_expires_at;
    return next;
  end loop;
end;
$function$;

-- Worker reports only the result of an exact-path Storage operation.
-- A successful missing observation marks the row "purged" temporarily;
-- the tombstone becomes claimable again after 24 hours to detect late uploads.
create or replace function public.finish_question_inbox_audio_cleanup(
  p_cleanup_id uuid,
  p_claim_token uuid,
  p_object_present boolean,
  p_remove_succeeded boolean default false,
  p_error_code text default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_lease_id uuid;
  v_cleanup public.question_inbox_audio_cleanup%rowtype;
begin
  if p_cleanup_id is null or p_claim_token is null or p_object_present is null then
    raise exception 'cleanup result is incomplete';
  end if;
  if p_error_code is not null and
     (length(p_error_code) > 80 or p_error_code !~ '^[a-z0-9_-]+$') then
    raise exception 'invalid cleanup error code';
  end if;

  -- Read the lease id without locking the cleanup row; lock order stays
  -- upload lease first, cleanup row second, matching the claim RPC.
  select c.lease_id into v_lease_id
    from public.question_inbox_audio_cleanup c
    where c.id = p_cleanup_id;

  if not found then
    return false;
  end if;

  perform 1
    from public.question_inbox_upload_leases l
    where l.id = v_lease_id
    for update;

  if not found then
    return false;
  end if;

  select * into v_cleanup
    from public.question_inbox_audio_cleanup c
    where c.id = p_cleanup_id
    for update;

  if not found
     or v_cleanup.claim_token is distinct from p_claim_token
     or v_cleanup.claim_expires_at is null
     or v_cleanup.claim_expires_at <= now() then
    return false;
  end if;

  if p_error_code is not null then
    update public.question_inbox_audio_cleanup
      set state = 'retryable_error',
          not_before = now() + interval '15 minutes',
          claim_token = null,
          claim_expires_at = null,
          last_error_code = p_error_code,
          updated_at = now()
      where id = p_cleanup_id;
    return true;
  end if;

  if p_object_present then
    if not p_remove_succeeded then
      update public.question_inbox_audio_cleanup
        set state = 'retryable_error',
            not_before = now() + interval '15 minutes',
            claim_token = null,
            claim_expires_at = null,
            last_error_code = 'storage_remove_failed',
            updated_at = now()
        where id = p_cleanup_id;
      return true;
    end if;

    -- Removal succeeded, but do not call it purged until a later successful
    -- list confirms absence. Keep a tombstone and schedule a recheck.
    update public.question_inbox_audio_cleanup
      set state = 'removal_pending',
          not_before = now() + interval '1 hour',
          claim_token = null,
          claim_expires_at = null,
          last_error_code = null,
          last_removed_at = now(),
          last_reconciled_at = now(),
          updated_at = now()
      where id = p_cleanup_id;
    return true;
  end if;

  -- A successful exact-path list found no object. Keep and recheck tombstone.
  update public.question_inbox_audio_cleanup
    set state = 'purged',
        not_before = now() + interval '24 hours',
        claim_token = null,
        claim_expires_at = null,
        last_error_code = null,
        last_observed_missing_at = now(),
        last_reconciled_at = now(),
        updated_at = now()
    where id = p_cleanup_id;
  return true;
end;
$function$;

-- Replace submission RPC so it checks the tombstone only after acquiring
-- the same upload-lease row lock used by the cleanup-claim RPC.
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
as $function$
declare
  v_request public.question_requests%rowtype;
  v_lease public.question_inbox_upload_leases%rowtype;
begin
  if length(coalesce(p_question, '')) > 3000
     or (length(trim(coalesce(p_question, ''))) < 10 and p_audio_path is null) then
    raise exception 'question text is invalid';
  end if;
  if p_language is null or p_language not in ('en', 'ur')
     or p_preferred_session_mode is null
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

    if not found or v_lease.consumed_at is not null
       or v_lease.attached_request_id is not null
       or v_lease.storage_path <> p_audio_path
       or v_lease.mime_type <> p_audio_mime_type
       or v_lease.duration_seconds <> p_audio_duration_seconds then
      raise exception 'voice upload lease is invalid or already attached';
    end if;

    -- Check the tombstone before expiry so a cleanup race is reported as
    -- quarantine even though orphan-eligible leases are necessarily expired.
    if exists (
      select 1
        from public.question_inbox_audio_cleanup c
        where c.lease_id = p_upload_lease_id
    ) then
      raise exception 'voice upload lease is quarantined for cleanup';
    end if;

    if v_lease.expires_at <= now() then
      raise exception 'voice upload lease is invalid or expired';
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
      set attached_request_id = v_request.id, consumed_at = now()
      where id = p_upload_lease_id;

    insert into public.question_request_write_leases(
      request_id, lease_type, storage_path, sender, expires_at
    ) values (
      v_request.id, 'voice_upload', p_audio_path, 'client', v_lease.expires_at
    );
  end if;

  return query select v_request.id, v_request.lookup_token, v_request.created_at;
end;
$function$;

revoke all on function public.claim_question_inbox_audio_orphans(integer) from public, anon, authenticated;
revoke all on function public.finish_question_inbox_audio_cleanup(uuid, uuid, boolean, boolean, text) from public, anon, authenticated;
revoke all on function public.submit_question_request_with_audio(text, text, text, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.claim_question_inbox_audio_orphans(integer) to service_role;
grant execute on function public.finish_question_inbox_audio_cleanup(uuid, uuid, boolean, boolean, text) to service_role;
grant execute on function public.submit_question_request_with_audio(text, text, text, integer, text, text, uuid) to service_role;

commit;
