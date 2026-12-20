-- THE HUMAN CODE: retention/deletion foundation
-- DRAFT ONLY. Do not apply to production until owner approval.
-- No existing records are deleted or backfilled by this migration.

begin;

-- A reliable completion timestamp is needed before a paid conversation can
-- enter a 90-day retention window. Existing completed rows remain NULL so
-- their actual completion time is not guessed from updated_at.
alter table public.question_requests
  add column if not exists conversation_completed_at timestamptz;

-- Minimal audit metadata only. Never store question text, answers, tokens,
-- audio contents, or arbitrary client-supplied storage paths in this table.
create table if not exists public.privacy_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('scan', 'question_request')),
  record_id uuid not null,
  outcome text not null default 'requested'
    check (outcome in ('requested', 'previewed', 'deleted', 'failed', 'skipped')),
  actor_user_id uuid null references auth.users(id) on delete set null,
  details text null check (details is null or length(details) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists privacy_deletion_audit_created_at_idx
  on public.privacy_deletion_audit (created_at desc);

create index if not exists question_requests_completed_at_idx
  on public.question_requests (conversation_completed_at)
  where status = 'conversation_completed';

create index if not exists scans_status_started_at_idx
  on public.scans (status, started_at);

alter table public.privacy_deletion_audit enable row level security;

-- Explicitly deny direct client access. The Edge Function's service role
-- performs owner-authorized operations after checking the caller's JWT/role.
revoke all on table public.privacy_deletion_audit from public, anon, authenticated;
grant all on table public.privacy_deletion_audit to service_role;

commit;

-- IMPORTANT FOLLOW-UP:
-- Update admin_question_update so a transition to conversation_completed sets
-- conversation_completed_at = now(). Do not set it on later edits.
-- Historical completed rows need an owner-reviewed decision; do not backfill
-- with updated_at because it may not represent actual completion.
-- No cleanup job, delete endpoint, or production deployment is included here.
