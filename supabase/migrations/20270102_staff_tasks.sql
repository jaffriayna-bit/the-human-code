-- Staff task workflow: tasks carry operational instructions only, never private story content.
create table if not exists public.staff_tasks (
  id uuid primary key default gen_random_uuid(),
  assigned_to uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 160),
  instructions text not null check (char_length(instructions) between 1 and 2000),
  status text not null default 'assigned' check (status in ('assigned','in_progress','completed','cancelled')),
  due_at timestamptz,
  staff_note text check (staff_note is null or char_length(staff_note) <= 1000),
  owner_note text check (owner_note is null or char_length(owner_note) <= 1000),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_tasks_assigned_created_idx
  on public.staff_tasks (assigned_to, created_at desc);
alter table public.staff_tasks enable row level security;
revoke all on public.staff_tasks from anon, authenticated;
grant select, insert, update on public.staff_tasks to service_role;
