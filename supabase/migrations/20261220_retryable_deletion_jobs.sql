-- THE HUMAN CODE: retryable deletion jobs
-- DRAFT ONLY. Apply to staging first; do not apply to production without approval.

begin;

create table if not exists public.privacy_deletion_jobs (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('scan', 'question_request')),
  record_id uuid not null,
  storage_paths jsonb not null default '[]'::jsonb
    check (jsonb_typeof(storage_paths) = 'array'),
  state text not null default 'pending_storage'
    check (state in ('pending_storage', 'storage_removed', 'deleted')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  audit_id uuid not null references public.privacy_deletion_audit(id) on delete restrict,
  requested_by uuid null references auth.users(id) on delete set null,
  is_processing boolean not null default false,
  processing_started_at timestamptz null,
  last_error text null check (last_error is null or length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists privacy_deletion_jobs_state_updated_idx
  on public.privacy_deletion_jobs (state, updated_at);

create index if not exists privacy_deletion_jobs_record_idx
  on public.privacy_deletion_jobs (record_type, record_id);

-- Prevent two unfinished jobs from deleting the same parent record concurrently.
-- A completed job does not block a later owner-reviewed request.
create unique index if not exists privacy_deletion_jobs_one_active_record_idx
  on public.privacy_deletion_jobs (record_type, record_id)
  where state <> 'deleted';

alter table public.privacy_deletion_jobs enable row level security;
revoke all on table public.privacy_deletion_jobs from public, anon, authenticated;
grant all on table public.privacy_deletion_jobs to service_role;

commit;

-- The Edge Function validates every stored path again before touching Storage.
-- Job storage_paths are never accepted from retry requests.
