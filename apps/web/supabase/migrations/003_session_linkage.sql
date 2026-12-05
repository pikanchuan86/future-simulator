-- Link product events to the authenticated user when the browser has one.
-- Anonymous visitors keep working through anonymous_id + session_id.
alter table public.product_events
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists product_events_user_time_idx
  on public.product_events(user_id, occurred_at desc);
