-- Draft only: append-only processing-consent attestations for AI features.
-- No story, transcript, audio, IP address, or user-agent is stored here.
create table if not exists public.privacy_consent_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('story_decoder', 'ai_voice_conversation')),
  consent_version text not null check (length(consent_version) between 1 and 80),
  event_type text not null default 'processing_authorized'
    check (event_type = 'processing_authorized'),
  created_at timestamptz not null default now()
);

create index if not exists privacy_consent_events_user_created_idx
  on public.privacy_consent_events (user_id, created_at desc);

alter table public.privacy_consent_events enable row level security;
revoke all on table public.privacy_consent_events from anon, authenticated;
grant insert on table public.privacy_consent_events to service_role;
grant usage, select on sequence public.privacy_consent_events_id_seq to service_role;

comment on table public.privacy_consent_events is
  'Minimal server-recorded AI processing consent attestations; no submitted content is stored.';
