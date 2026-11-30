-- =====================================================================
--  Castle Above Clouds — Phase 1 (Play & Share MVP)
--  Supabase Postgres Migration: profiles, worlds, guest_lanterns + RLS
-- =====================================================================

create extension if not exists pgcrypto;

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_-]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text,
  created_at timestamptz not null default now()
);

-- 2. Published Floating Worlds
create table if not exists public.worlds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,40}$'),
  title text not null check (char_length(title) between 1 and 60),
  weather text not null default 'moonlit'
    check (weather in ('moonlit', 'dawn', 'sunset', 'storm', 'aurora', 'snow')),
  snapshot jsonb not null,
  action_log jsonb not null default '[]'::jsonb,
  stats jsonb not null default '{}'::jsonb,
  thumbnail_data_url text,
  is_public boolean not null default true,
  visit_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_worlds_owner on public.worlds(owner_id);
create index if not exists idx_worlds_public_updated on public.worlds(is_public, updated_at desc);

-- 3. Guest Lanterns (Visitor Wishes orbiting a castle)
create table if not exists public.guest_lanterns (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 32),
  author_user_id uuid references public.profiles(id) on delete set null,
  message text not null check (char_length(message) between 1 and 140),
  color text not null default 'warm',
  orbit_angle real not null default 0,
  orbit_height real not null default 6.0,
  created_at timestamptz not null default now()
);

create index if not exists idx_guest_lanterns_world on public.guest_lanterns(world_id, created_at desc);

-- Auto-update updated_at on worlds
create or replace function public.touch_world_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_worlds_updated_at on public.worlds;
create trigger trg_worlds_updated_at
  before update on public.worlds
  for each row execute function public.touch_world_updated_at();

-- Safe public visit increment RPC
create or replace function public.increment_world_visit(p_world_id uuid)
returns void language plpgsql security definer as $$
begin
  update public.worlds
  set visit_count = visit_count + 1
  where id = p_world_id and is_public = true;
end;
$$;

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.worlds enable row level security;
alter table public.guest_lanterns enable row level security;

-- Profiles policies
create policy "Public profiles are viewable"
  on public.profiles for select using (true);

create policy "Users insert own profile"
  on public.profiles for insert with check (auth.uid() = id);

create policy "Users update own profile"
  on public.profiles for update using (auth.uid() = id);

-- Worlds policies
create policy "Public worlds or owner worlds are viewable"
  on public.worlds for select
  using (is_public = true or auth.uid() = owner_id);

create policy "Owners insert own worlds"
  on public.worlds for insert
  with check (auth.uid() = owner_id);

create policy "Owners update own worlds"
  on public.worlds for update
  using (auth.uid() = owner_id);

create policy "Owners delete own worlds"
  on public.worlds for delete
  using (auth.uid() = owner_id);

-- Guest lanterns policies
create policy "Guest lanterns on visible worlds are viewable"
  on public.guest_lanterns for select
  using (
    exists (
      select 1 from public.worlds w
      where w.id = world_id and (w.is_public = true or w.owner_id = auth.uid())
    )
  );

create policy "Anyone can release a guest lantern on a public world"
  on public.guest_lanterns for insert
  with check (
    exists (
      select 1 from public.worlds w
      where w.id = world_id and w.is_public = true
    )
  );

create policy "World owners can moderate lanterns on their own world"
  on public.guest_lanterns for delete
  using (
    exists (
      select 1 from public.worlds w
      where w.id = world_id and w.owner_id = auth.uid()
    )
  );
