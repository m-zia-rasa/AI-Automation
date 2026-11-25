-- Stage 2: core schema for the independent AI Automation project.
-- Access model: every table has RLS enabled and NO policy, and anon/authenticated have no grants.
-- Only the server (service role key, kept in Vercel env vars) reads and writes. It bypasses RLS.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- One row per customer of the automation service (the Zeb Hazaragi shop is the first one).
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  name text not null check (char_length(name) between 2 and 80),
  active boolean not null default true,
  is_demo boolean not null default false,
  -- Webhook signing secret, already encrypted by the app (key: TENANT_SECRET_KEY). Never plain text.
  webhook_secret_enc text,
  -- Non-secret settings: language, enabled channels, recipients, LLM options.
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger tenants_set_updated_at
  before update on public.tenants
  for each row execute function public.set_updated_at();

-- Every verified incoming webhook. (tenant_id, external_id) makes retries from the sender harmless.
create table public.events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 120),
  type text not null check (char_length(type) between 1 and 60),
  payload jsonb not null,
  received_at timestamptz not null default now(),
  unique (tenant_id, external_id)
);
create index events_tenant_received_idx on public.events (tenant_id, received_at desc);

-- One row per processing attempt of an event.
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  attempt integer not null default 1 check (attempt >= 1),
  -- degraded = finished, but the LLM failed and fixed templates were used instead
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'degraded', 'failed')),
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (event_id, attempt)
);
create index runs_tenant_started_idx on public.runs (tenant_id, started_at desc);
create index runs_failed_idx on public.runs (started_at) where status = 'failed';

-- Every step of a run (validate, llm, notify...) with its full result or full error.
create table public.run_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs(id) on delete cascade,
  position integer not null check (position >= 1),
  name text not null check (char_length(name) between 1 and 60),
  status text not null check (status in ('ok', 'error', 'skipped')),
  detail jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  unique (run_id, position)
);

-- One row per message sent (or failed) to an admin channel.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  run_id uuid not null references public.runs(id) on delete cascade,
  channel text not null check (channel in ('telegram', 'email', 'whatsapp')),
  status text not null check (status in ('sent', 'failed', 'skipped')),
  error text,
  created_at timestamptz not null default now()
);
create index notifications_run_idx on public.notifications (run_id);
create index notifications_tenant_idx on public.notifications (tenant_id, created_at desc);

-- Lock everything down: RLS on, no policies, no grants for the public API roles.
alter table public.tenants enable row level security;
alter table public.events enable row level security;
alter table public.runs enable row level security;
alter table public.run_steps enable row level security;
alter table public.notifications enable row level security;

revoke all on public.tenants, public.events, public.runs, public.run_steps, public.notifications from anon, authenticated;
revoke execute on function public.set_updated_at() from anon, authenticated, public;
