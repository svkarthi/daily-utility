-- Daily Utility — Supabase Cloud Sync Schema
-- Run this once in your Supabase SQL Editor to enable optional multi-device sync.

create table if not exists public.saved_places (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  category text not null default 'other',
  person text,
  address text not null default '',
  notes text,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_meters double precision,
  is_favorite boolean not null default false,
  visit_count integer not null default 0,
  last_visited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_saved_places_user_id on public.saved_places (user_id);
create index if not exists idx_saved_places_updated_at on public.saved_places (updated_at desc);

alter table public.saved_places enable row level security;

create policy "Users can view their own saved places"
  on public.saved_places for select
  using (auth.uid() = user_id);

create policy "Users can insert their own saved places"
  on public.saved_places for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own saved places"
  on public.saved_places for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own saved places"
  on public.saved_places for delete
  using (auth.uid() = user_id);
