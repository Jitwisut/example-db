-- =====================================================================
--  Castle Above Clouds · Phase 3 Live Social Magic Migration
--  Adds: sky_bridges, sky_guilds, sky_guild_members, RLS, & RPCs
-- =====================================================================

-- 1. Sky Bridges connecting two floating worlds on /sky
create table if not exists public.sky_bridges (
  id            uuid primary key default gen_random_uuid(),
  from_world_id uuid not null references public.worlds(id) on delete cascade,
  to_world_id   uuid not null references public.worlds(id) on delete cascade,
  requester_id  uuid not null references public.profiles(id) on delete cascade,
  bridge_type   text not null default 'lantern_chain'
    check (bridge_type in ('timber', 'lantern_chain', 'sky_ferry')),
  status        text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected')),
  created_at    timestamptz not null default now(),
  constraint sky_bridges_distinct_worlds check (from_world_id <> to_world_id),
  constraint sky_bridges_unique_pair unique (from_world_id, to_world_id)
);

create index if not exists idx_sky_bridges_from on public.sky_bridges(from_world_id);
create index if not exists idx_sky_bridges_to   on public.sky_bridges(to_world_id);
create index if not exists idx_sky_bridges_stat on public.sky_bridges(status);

alter table public.sky_bridges enable row level security;

create policy "Anyone can view accepted bridges or own requests"
  on public.sky_bridges for select
  using (
    status = 'accepted'
    or requester_id = auth.uid()
    or exists (
      select 1 from public.worlds w
      where (w.id = sky_bridges.from_world_id or w.id = sky_bridges.to_world_id)
        and w.owner_id = auth.uid()
    )
  );

create policy "Owners can request bridges from their own worlds"
  on public.sky_bridges for insert
  with check (
    requester_id = auth.uid()
    and exists (
      select 1 from public.worlds w
      where w.id = sky_bridges.from_world_id and w.owner_id = auth.uid()
    )
  );

create policy "Target world owners can respond to bridge requests"
  on public.sky_bridges for update
  using (
    exists (
      select 1 from public.worlds w
      where (w.id = sky_bridges.to_world_id or w.id = sky_bridges.from_world_id)
        and w.owner_id = auth.uid()
    )
  );

create policy "Participants can remove a sky bridge"
  on public.sky_bridges for delete
  using (
    requester_id = auth.uid()
    or exists (
      select 1 from public.worlds w
      where (w.id = sky_bridges.from_world_id or w.id = sky_bridges.to_world_id)
        and w.owner_id = auth.uid()
    )
  );

-- 2. Sky Guilds (3-5 player island clusters)
create table if not exists public.sky_guilds (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null check (char_length(name) between 2 and 40),
  emblem      text not null default '✦',
  crest_color text not null default '#7be8ff',
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.sky_guild_members (
  guild_id  uuid not null references public.sky_guilds(id) on delete cascade,
  world_id  uuid not null unique references public.worlds(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  role      text not null default 'member' check (role in ('leader', 'member')),
  joined_at timestamptz not null default now(),
  primary key (guild_id, world_id)
);

alter table public.sky_guilds enable row level security;
alter table public.sky_guild_members enable row level security;

create policy "Sky guilds are publicly readable"
  on public.sky_guilds for select using (true);

create policy "Authenticated users can create sky guilds"
  on public.sky_guilds for insert
  with check (owner_id = auth.uid());

create policy "Guild owners can update or delete their guild"
  on public.sky_guilds for all
  using (owner_id = auth.uid());

create policy "Guild memberships are publicly readable"
  on public.sky_guild_members for select using (true);

create policy "World owners can manage their guild membership"
  on public.sky_guild_members for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.worlds w where w.id = sky_guild_members.world_id and w.owner_id = auth.uid()
    )
  );

create policy "Members or leaders can leave/remove membership"
  on public.sky_guild_members for delete
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.sky_guilds g where g.id = sky_guild_members.guild_id and g.owner_id = auth.uid()
    )
  );

-- 3. Enforce max 5 worlds per Sky Guild via trigger
create or replace function public.enforce_sky_guild_cap()
returns trigger
language plpgsql
as $$
declare
  member_count integer;
begin
  select count(*) into member_count
  from public.sky_guild_members
  where guild_id = new.guild_id;

  if member_count >= 5 then
    raise exception 'Sky Guild เต็มแล้ว (สูงสุด 5 เกาะต่อกิลด์)';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_sky_guild_cap on public.sky_guild_members;
create trigger trg_enforce_sky_guild_cap
  before insert on public.sky_guild_members
  for each row execute function public.enforce_sky_guild_cap();

-- 4. RPC: Award Stardust after a Sky Blitz match (capped per match)
create or replace function public.award_blitz_stardust(
  p_placement integer,
  p_participants integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_reward integer;
  v_balance integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_participants < 2 then
    v_reward := 15;
  elsif p_placement <= 1 then
    v_reward := 80;
  elsif p_placement = 2 then
    v_reward := 50;
  elsif p_placement = 3 then
    v_reward := 35;
  else
    v_reward := 20;
  end if;

  update public.profiles
  set stardust = stardust + v_reward
  where id = v_uid
  returning stardust into v_balance;

  return jsonb_build_object(
    'stardustAwarded', v_reward,
    'newBalance', coalesce(v_balance, v_reward)
  );
end;
$$;

grant execute on function public.award_blitz_stardust(integer, integer) to authenticated;
