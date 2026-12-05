-- Run in Supabase SQL editor (or via CLI migrate).

-- Cascade delete messages when conversation is deleted
alter table if exists public.messages
  drop constraint if exists messages_conversation_id_fkey;

alter table if exists public.messages
  add constraint messages_conversation_id_fkey
  foreign key (conversation_id)
  references public.conversations(id)
  on delete cascade;

-- Prediction records (cloud sync for logged-in users)
create table if not exists public.prediction_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  model text not null default '',
  headline text not null,
  credibility text,
  horizon text,
  paths jsonb,
  created_at timestamptz not null default now(),
  review_at timestamptz not null default now(),
  verdict text not null default 'pending'
    check (verdict in ('pending', 'hit', 'partial', 'miss'))
);

create index if not exists prediction_records_user_id_idx
  on public.prediction_records(user_id, created_at desc);

alter table public.prediction_records enable row level security;

drop policy if exists "Users read own records" on public.prediction_records;
create policy "Users read own records"
  on public.prediction_records for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own records" on public.prediction_records;
create policy "Users insert own records"
  on public.prediction_records for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users update own records" on public.prediction_records;
create policy "Users update own records"
  on public.prediction_records for update
  using (auth.uid() = user_id);

drop policy if exists "Users delete own records" on public.prediction_records;
create policy "Users delete own records"
  on public.prediction_records for delete
  using (auth.uid() = user_id);
