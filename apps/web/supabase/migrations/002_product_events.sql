create table if not exists public.product_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  event_name text not null,
  anonymous_id text,
  session_id text,
  user_id uuid references auth.users(id) on delete set null,
  path text not null default '/',
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists product_events_occurred_at_idx
  on public.product_events(occurred_at desc);

create index if not exists product_events_name_time_idx
  on public.product_events(event_name, occurred_at desc);

create index if not exists product_events_anon_time_idx
  on public.product_events(anonymous_id, occurred_at desc);

create index if not exists product_events_user_time_idx
  on public.product_events(user_id, occurred_at desc);

alter table public.product_events enable row level security;

-- Browser clients never access this table directly. The server-side event
-- endpoint and admin dashboard use the service role, which bypasses RLS.
