-- =====================================================================
--  Castle Above Clouds — Phase 2 (Shared Sky & Build-Off Competition)
--  Supabase Postgres Migration: Economy, Challenges, Blind 1v1 Elo RPCs
-- =====================================================================

-- 1. Extend profiles with Stardust economy, unlocked cosmetics, badges & admin role
alter table public.profiles
  add column if not exists stardust integer not null default 120 check (stardust >= 0),
  add column if not exists unlocked_items text[] not null default '{}'::text[],
  add column if not exists badges text[] not null default '{}'::text[],
  add column if not exists is_admin boolean not null default false;

-- 2. Extend worlds with eclipse weather, Elo rating & champion crown rank
alter table public.worlds drop constraint if exists worlds_weather_check;
alter table public.worlds
  add constraint worlds_weather_check
    check (weather in ('moonlit', 'dawn', 'sunset', 'storm', 'aurora', 'snow', 'eclipse')),
  add column if not exists elo_rating integer not null default 1200,
  add column if not exists crown_rank integer;

create index if not exists idx_worlds_elo on public.worlds(is_public, elo_rating desc);

-- 3. Weekly Build-Off Challenges
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,48}$'),
  title text not null check (char_length(title) between 3 and 80),
  thai_title text not null check (char_length(thai_title) between 2 and 80),
  theme_prompt text not null check (char_length(theme_prompt) between 5 and 300),
  recommended_weather text not null default 'moonlit'
    check (recommended_weather in ('moonlit', 'dawn', 'sunset', 'storm', 'aurora', 'snow', 'eclipse')),
  budget jsonb not null default '{"maxIslands":3,"maxBuildings":15,"maxDecorations":25,"maxLanterns":15}'::jsonb,
  status text not null default 'active' check (status in ('upcoming', 'active', 'voting', 'completed')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default (now() + interval '7 days'),
  winner_world_id uuid references public.worlds(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 4. Challenge Entries (1 entry per owner per challenge)
create table if not exists public.challenge_entries (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  world_id uuid not null references public.worlds(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  elo_rating integer not null default 1200,
  wins integer not null default 0,
  losses integer not null default 0,
  matches integer not null default 0,
  submitted_at timestamptz not null default now(),
  unique (challenge_id, owner_id),
  unique (challenge_id, world_id)
);

create index if not exists idx_challenge_entries_rank
  on public.challenge_entries(challenge_id, elo_rating desc);

-- 5. Blind 1v1 Duel Votes (audit trail + daily Stardust cap)
create table if not exists public.duel_votes (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  winner_entry_id uuid not null references public.challenge_entries(id) on delete cascade,
  loser_entry_id uuid not null references public.challenge_entries(id) on delete cascade,
  elo_delta integer not null,
  stardust_awarded integer not null default 0,
  created_at timestamptz not null default now(),
  check (winner_entry_id <> loser_entry_id)
);

create index if not exists idx_duel_votes_voter_day
  on public.duel_votes(voter_id, created_at desc);

-- Enable RLS
alter table public.challenges enable row level security;
alter table public.challenge_entries enable row level security;
alter table public.duel_votes enable row level security;

-- Challenges RLS
create policy "Challenges are publicly readable"
  on public.challenges for select using (true);

create policy "Only admins can insert challenges"
  on public.challenges for insert
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));

create policy "Only admins can update challenges"
  on public.challenges for update
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));

-- Challenge entries RLS
create policy "Challenge entries are publicly readable"
  on public.challenge_entries for select using (true);

create policy "Users submit own challenge entry"
  on public.challenge_entries for insert
  with check (auth.uid() = owner_id);

create policy "Users update own challenge entry"
  on public.challenge_entries for update
  using (auth.uid() = owner_id);

-- Duel votes RLS (votes must go through cast_duel_vote RPC)
create policy "Users view own duel votes"
  on public.duel_votes for select using (auth.uid() = voter_id);

-- =====================================================================
--  Atomic SECURITY DEFINER RPCs
-- =====================================================================

-- Cast a Blind 1v1 Duel Vote: verifies anti-self-vote, computes Elo (K=32),
-- updates both challenge_entries and worlds.elo_rating, and awards +15 Stardust (up to 150/day).
create or replace function public.cast_duel_vote(
  p_challenge_id uuid,
  p_winner_entry_id uuid,
  p_loser_entry_id uuid
) returns jsonb
language plpgsql
security definer
as $$
declare
  v_uid uuid := auth.uid();
  v_win public.challenge_entries%rowtype;
  v_lose public.challenge_entries%rowtype;
  v_expected double precision;
  v_delta integer;
  v_win_after integer;
  v_lose_after integer;
  v_daily_earned integer;
  v_award integer;
  v_new_balance integer;
  v_win_title text;
  v_lose_title text;
  v_win_user text;
  v_lose_user text;
begin
  if v_uid is null then
    raise exception 'Authentication required to vote';
  end if;
  if p_winner_entry_id = p_loser_entry_id then
    raise exception 'Winner and loser must be different entries';
  end if;

  select * into v_win from public.challenge_entries where id = p_winner_entry_id and challenge_id = p_challenge_id for update;
  select * into v_lose from public.challenge_entries where id = p_loser_entry_id and challenge_id = p_challenge_id for update;

  if v_win.id is null or v_lose.id is null then
    raise exception 'Challenge entries not found';
  end if;
  if v_win.owner_id = v_uid or v_lose.owner_id = v_uid then
    raise exception 'You cannot vote on a matchup containing your own castle';
  end if;

  v_expected := 1.0 / (1.0 + power(10.0, (v_lose.elo_rating - v_win.elo_rating)::double precision / 400.0));
  v_delta := greatest(4, round(32.0 * (1.0 - v_expected))::integer);
  v_win_after := v_win.elo_rating + v_delta;
  v_lose_after := greatest(800, v_lose.elo_rating - v_delta);

  update public.challenge_entries
    set elo_rating = v_win_after, wins = wins + 1, matches = matches + 1
    where id = v_win.id;

  update public.challenge_entries
    set elo_rating = v_lose_after, losses = losses + 1, matches = matches + 1
    where id = v_lose.id;

  update public.worlds set elo_rating = v_win_after where id = v_win.world_id;
  update public.worlds set elo_rating = v_lose_after where id = v_lose.world_id;

  select coalesce(sum(stardust_awarded), 0) into v_daily_earned
    from public.duel_votes
    where voter_id = v_uid and created_at >= date_trunc('day', now());

  v_award := least(15, greatest(0, 150 - v_daily_earned));

  if v_award > 0 then
    update public.profiles set stardust = stardust + v_award where id = v_uid returning stardust into v_new_balance;
  else
    select stardust into v_new_balance from public.profiles where id = v_uid;
  end if;

  insert into public.duel_votes (challenge_id, voter_id, winner_entry_id, loser_entry_id, elo_delta, stardust_awarded)
    values (p_challenge_id, v_uid, v_win.id, v_lose.id, v_delta, v_award);

  select w.title, p.username into v_win_title, v_win_user
    from public.worlds w join public.profiles p on p.id = w.owner_id where w.id = v_win.world_id;
  select w.title, p.username into v_lose_title, v_lose_user
    from public.worlds w join public.profiles p on p.id = w.owner_id where w.id = v_lose.world_id;

  return jsonb_build_object(
    'winnerEntryId', v_win.id,
    'loserEntryId', v_lose.id,
    'winnerTitle', v_win_title,
    'loserTitle', v_lose_title,
    'winnerUsername', v_win_user,
    'loserUsername', v_lose_user,
    'winnerEloBefore', v_win.elo_rating,
    'winnerEloAfter', v_win_after,
    'loserEloBefore', v_lose.elo_rating,
    'loserEloAfter', v_lose_after,
    'winnerAltitudeAfter', greatest(1160, least(1380, round(1180 + (v_win_after - 1100) * 0.45)::integer)),
    'stardustAwarded', v_award,
    'newStardustBalance', v_new_balance,
    'dailyStardustEarned', v_daily_earned + v_award
  );
end;
$$;

-- Unlock a cosmetic item from Stardust Shop atomically
create or replace function public.unlock_cosmetic(p_item_key text, p_cost integer)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_cost < 0 then raise exception 'Invalid cost'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if p_item_key = any(v_prof.unlocked_items) then
    raise exception 'Already unlocked';
  end if;
  if v_prof.stardust < p_cost then
    raise exception 'Not enough Stardust';
  end if;

  update public.profiles
    set stardust = stardust - p_cost,
        unlocked_items = array_append(unlocked_items, p_item_key)
    where id = v_uid
    returning * into v_prof;

  return jsonb_build_object(
    'stardust', v_prof.stardust,
    'unlocked_items', v_prof.unlocked_items
  );
end;
$$;

-- Admin finalize challenge: awards Top 3 Stardust + Champion badges + crown_rank
create or replace function public.finalize_challenge(p_challenge_id uuid)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_ch public.challenges%rowtype;
  v_rec record;
  v_rank integer := 0;
  v_winner_world uuid := null;
  v_payout integer;
begin
  select is_admin into v_is_admin from public.profiles where id = v_uid;
  if coalesce(v_is_admin, false) = false then
    raise exception 'Admin privileges required';
  end if;

  select * into v_ch from public.challenges where id = p_challenge_id for update;
  if v_ch.id is null then raise exception 'Challenge not found'; end if;

  update public.worlds set crown_rank = null where crown_rank is not null;

  for v_rec in
    select * from public.challenge_entries
    where challenge_id = p_challenge_id
    order by elo_rating desc, wins desc
    limit 3
  loop
    v_rank := v_rank + 1;
    if v_rank = 1 then
      v_winner_world := v_rec.world_id;
      v_payout := 300;
    elsif v_rank = 2 then
      v_payout := 200;
    else
      v_payout := 120;
    end if;

    update public.worlds set crown_rank = v_rank where id = v_rec.world_id;
    update public.profiles
      set stardust = stardust + v_payout,
          badges = array_append(badges, format('Top #%s · %s', v_rank, v_ch.title))
      where id = v_rec.owner_id;
  end loop;

  update public.challenges
    set status = 'completed', winner_world_id = v_winner_world
    where id = p_challenge_id;

  return jsonb_build_object('ok', true, 'winner_world_id', v_winner_world, 'awarded', v_rank);
end;
$$;
