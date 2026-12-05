-- =====================================================================
--  Castle Above Clouds · 008 Island Value (Paid Lanterns, Trophies,
--  3D Gift Mode, and Sky Season Pass)
--
--  Rollback: supabase/rollback/008_island_value_and_season_pass_down.sql
-- =====================================================================

-- 1. Paid Wish Lanterns & Creator Tipping
alter table public.guest_lanterns
  add column if not exists tier text not null default 'standard'
    check (tier in ('standard', 'golden', 'fireworks', 'dragon')),
  add column if not exists gems_spent integer not null default 0 check (gems_spent >= 0),
  add column if not exists creator_reward_stardust integer not null default 0 check (creator_reward_stardust >= 0);

-- Direct API inserts are always downgraded to free 'standard' tier;
-- paid tiers MUST go through release_premium_lantern().
create or replace function public.guard_guest_lantern_rate()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_recent integer;
begin
  if not public.is_api_caller() then
    return new;
  end if;

  new.tier := 'standard';
  new.gems_spent := 0;
  new.creator_reward_stardust := 0;

  select count(*) into v_recent
    from public.guest_lanterns
    where world_id = new.world_id
      and created_at > now() - interval '1 minute';
  if v_recent >= 8 then
    raise exception 'Too many lanterns released recently — please wait a moment';
  end if;

  return new;
end;
$$;

create or replace function public.release_premium_lantern(
  p_world_id uuid,
  p_author_name text,
  p_message text,
  p_color text,
  p_tier text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := trim(coalesce(p_author_name, ''));
  v_msg text := trim(coalesce(p_message, ''));
  v_color text := left(coalesce(nullif(trim(p_color), ''), 'gold'), 24);
  v_cost integer;
  v_creator_reward integer;
  v_world public.worlds%rowtype;
  v_sender public.profiles%rowtype;
  v_owner public.profiles%rowtype;
  v_lantern public.guest_lanterns%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 32 then raise exception 'Invalid author name'; end if;
  if char_length(v_msg) < 1 or char_length(v_msg) > 140 then raise exception 'Invalid lantern message'; end if;

  if p_tier = 'golden' then
    v_cost := 15; v_creator_reward := 35;
  elsif p_tier = 'fireworks' then
    v_cost := 35; v_creator_reward := 85;
  elsif p_tier = 'dragon' then
    v_cost := 70; v_creator_reward := 180;
  else
    raise exception 'Unknown premium lantern tier';
  end if;

  select * into v_world from public.worlds where id = p_world_id and is_public = true;
  if v_world.id is null then raise exception 'Public world not found'; end if;

  -- Lock sender (and owner if distinct, in consistent UUID order to prevent deadlocks)
  if v_uid < v_world.owner_id then
    select * into v_sender from public.profiles where id = v_uid for update;
    select * into v_owner from public.profiles where id = v_world.owner_id for update;
  elsif v_uid > v_world.owner_id then
    select * into v_owner from public.profiles where id = v_world.owner_id for update;
    select * into v_sender from public.profiles where id = v_uid for update;
  else
    select * into v_sender from public.profiles where id = v_uid for update;
    v_creator_reward := 0; -- no self-tipping Stardust farming
  end if;

  if v_sender.id is null then raise exception 'Profile not found'; end if;
  if v_sender.gems < v_cost then raise exception 'Not enough Astral Gems'; end if;

  update public.profiles
    set gems = gems - v_cost
    where id = v_uid
    returning * into v_sender;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
    values (v_uid, 'gems', -v_cost, v_sender.gems, 'premium_lantern', p_world_id::text, jsonb_build_object('tier', p_tier));

  if v_creator_reward > 0 and v_owner.id is not null then
    update public.profiles
      set stardust = stardust + v_creator_reward,
          creator_credits = creator_credits + v_creator_reward
      where id = v_owner.id
      returning * into v_owner;

    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
      values (v_owner.id, 'stardust', v_creator_reward, v_owner.stardust, 'lantern_tip_received', p_world_id::text, jsonb_build_object('tier', p_tier, 'from', v_uid));
  end if;

  insert into public.guest_lanterns (
    world_id, author_name, author_user_id, message, color, tier, gems_spent, creator_reward_stardust, orbit_angle, orbit_height
  ) values (
    p_world_id, v_name, v_uid, v_msg, v_color, p_tier, v_cost, v_creator_reward, random() * 6.283185, 6.2 + random() * 4.5
  ) returning * into v_lantern;

  return to_jsonb(v_lantern) || jsonb_build_object('senderGemsAfter', v_sender.gems);
end;
$$;

revoke execute on function public.release_premium_lantern(uuid, text, text, text, text) from public, anon;
grant execute on function public.release_premium_lantern(uuid, text, text, text, text) to authenticated;

-- 2. Permanent Island Legacy Trophies (provenance survives across seasons)
create table if not exists public.world_trophies (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.worlds(id) on delete cascade,
  challenge_id uuid references public.challenges(id) on delete set null,
  rank integer not null check (rank between 1 and 3),
  title text not null check (char_length(title) between 2 and 100),
  awarded_at timestamptz not null default now(),
  unique (challenge_id, world_id)
);

create index if not exists idx_world_trophies_world on public.world_trophies(world_id, awarded_at desc);

alter table public.world_trophies enable row level security;
drop policy if exists "World trophies are publicly readable" on public.world_trophies;
create policy "World trophies are publicly readable" on public.world_trophies for select using (true);
revoke insert, update, delete on public.world_trophies from anon, authenticated;

-- 3. 3D Gift / Greeting Card metadata on worlds
alter table public.worlds
  add column if not exists gift_meta jsonb;

alter table public.worlds drop constraint if exists worlds_gift_meta_size;
alter table public.worlds
  add constraint worlds_gift_meta_size check (
    gift_meta is null or octet_length(gift_meta::text) <= 1024
  ) not valid;

-- Upgrade finalize_challenge to record permanent world_trophies + wallet_ledger
create or replace function public.finalize_challenge(p_challenge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ch public.challenges%rowtype;
  v_rec record;
  v_rank integer := 0;
  v_winner_world uuid := null;
  v_payout integer;
  v_new_sd integer;
begin
  if not coalesce((select is_admin from public.profiles where id = v_uid), false) then
    raise exception 'Admin privileges required';
  end if;

  select * into v_ch from public.challenges where id = p_challenge_id for update;
  if v_ch.id is null then raise exception 'Challenge not found'; end if;
  if v_ch.status = 'completed' then raise exception 'Contest already finalised'; end if;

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

    insert into public.world_trophies (world_id, challenge_id, rank, title)
      values (v_rec.world_id, p_challenge_id, v_rank, format('Top #%s · %s', v_rank, v_ch.title))
      on conflict (challenge_id, world_id) do nothing;

    update public.profiles
      set stardust = stardust + v_payout,
          badges = array_append(badges, format('Top #%s · %s', v_rank, v_ch.title))
      where id = v_rec.owner_id
      returning stardust into v_new_sd;

    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_rec.owner_id, 'stardust', v_payout, v_new_sd, 'challenge_prize', p_challenge_id::text);
  end loop;

  update public.challenges
    set status = 'completed', winner_world_id = v_winner_world
    where id = p_challenge_id;

  return jsonb_build_object('ok', true, 'winner_world_id', v_winner_world, 'awarded', v_rank);
end;
$$;

-- 4. Sky Season Pass (Free + Premium Progression Track)
create table if not exists public.seasons (
  id text primary key,
  slug text unique not null,
  title text not null,
  thai_title text not null,
  pass_cost_gems integer not null default 120 check (pass_cost_gems > 0),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default (now() + interval '60 days'),
  is_active boolean not null default true,
  tiers jsonb not null default '[]'::jsonb
);

create table if not exists public.season_progress (
  season_id text not null references public.seasons(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  xp integer not null default 0 check (xp >= 0),
  has_premium boolean not null default false,
  claimed_free_levels integer[] not null default '{}'::integer[],
  claimed_premium_levels integer[] not null default '{}'::integer[],
  updated_at timestamptz not null default now(),
  primary key (season_id, user_id)
);

alter table public.seasons enable row level security;
alter table public.season_progress enable row level security;

drop policy if exists "Seasons are publicly readable" on public.seasons;
create policy "Seasons are publicly readable" on public.seasons for select using (true);
revoke insert, update, delete on public.seasons from anon, authenticated;

drop policy if exists "Players view own season progress" on public.season_progress;
create policy "Players view own season progress" on public.season_progress for select using (auth.uid() = user_id);
revoke insert, update, delete on public.season_progress from anon, authenticated;

insert into public.seasons (id, slug, title, thai_title, pass_cost_gems, is_active, tiers) values (
  'season_1_aurora',
  'season-1-celestial-architects',
  'Season 1: Celestial Architects',
  'ซีซัน 1 · มหาสถาปนิกแห่งทะเลเมฆ',
  120,
  true,
  '[
    {"level":1,"xpRequired":100,"freeRewardLabel":"+60 Stardust","freeRewardStardust":60,"premiumRewardLabel":"+15 AI Spell Credits","premiumRewardAiCredits":15},
    {"level":2,"xpRequired":250,"freeRewardLabel":"+80 Stardust","freeRewardStardust":80,"premiumRewardLabel":"Crystal Biome","premiumRewardItemKey":"biome:crystal"},
    {"level":3,"xpRequired":450,"freeRewardLabel":"+120 Stardust","freeRewardStardust":120,"premiumRewardLabel":"Starlight Orrery 3D","premiumRewardItemKey":"decor:star_orrery"},
    {"level":4,"xpRequired":700,"freeRewardLabel":"+160 Stardust","freeRewardStardust":160,"premiumRewardLabel":"+35 AI Spell Credits","premiumRewardAiCredits":35},
    {"level":5,"xpRequired":1000,"freeRewardLabel":"+250 Stardust","freeRewardStardust":250,"premiumRewardLabel":"Sky Phoenix 3D","premiumRewardItemKey":"decor:sky_phoenix"}
  ]'::jsonb
) on conflict (id) do update set
  title = excluded.title,
  thai_title = excluded.thai_title,
  pass_cost_gems = excluded.pass_cost_gems,
  tiers = excluded.tiers;

create or replace function public.grant_season_xp(p_user_id uuid, p_xp integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_season_id text;
begin
  if p_user_id is null or coalesce(p_xp, 0) <= 0 then return; end if;
  select id into v_season_id from public.seasons where is_active = true order by starts_at desc limit 1;
  if v_season_id is null then return; end if;

  insert into public.season_progress (season_id, user_id, xp)
    values (v_season_id, p_user_id, p_xp)
    on conflict (season_id, user_id) do update
      set xp = public.season_progress.xp + excluded.xp,
          updated_at = now();
end;
$$;

revoke execute on function public.grant_season_xp(uuid, integer) from public, anon, authenticated;
grant execute on function public.grant_season_xp(uuid, integer) to service_role;

create or replace function public.trg_duel_vote_season_xp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.grant_season_xp(new.voter_id, 25);
  return new;
end;
$$;

drop trigger if exists trg_duel_vote_season_xp on public.duel_votes;
create trigger trg_duel_vote_season_xp
  after insert on public.duel_votes
  for each row execute function public.trg_duel_vote_season_xp();

create or replace function public.unlock_season_pass(p_season_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_season public.seasons%rowtype;
  v_prof public.profiles%rowtype;
  v_prog public.season_progress%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_season from public.seasons where id = p_season_id and is_active = true;
  if v_season.id is null then raise exception 'Active season not found'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;

  insert into public.season_progress (season_id, user_id)
    values (p_season_id, v_uid)
    on conflict (season_id, user_id) do nothing;

  select * into v_prog from public.season_progress where season_id = p_season_id and user_id = v_uid for update;
  if v_prog.has_premium then raise exception 'Season Pass already unlocked'; end if;
  if v_prof.gems < v_season.pass_cost_gems then raise exception 'Not enough Astral Gems'; end if;

  update public.profiles set gems = gems - v_season.pass_cost_gems where id = v_uid returning * into v_prof;
  update public.season_progress set has_premium = true, updated_at = now() where season_id = p_season_id and user_id = v_uid;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
    values (v_uid, 'gems', -v_season.pass_cost_gems, v_prof.gems, 'season_pass', p_season_id);

  return jsonb_build_object('gems', v_prof.gems, 'has_premium', true);
end;
$$;

revoke execute on function public.unlock_season_pass(text) from public, anon;
grant execute on function public.unlock_season_pass(text) to authenticated;

create or replace function public.claim_season_reward(
  p_season_id text,
  p_level integer,
  p_track text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_season public.seasons%rowtype;
  v_prog public.season_progress%rowtype;
  v_prof public.profiles%rowtype;
  v_tier jsonb;
  v_xp_req integer;
  v_sd_reward integer := 0;
  v_ai_reward integer := 0;
  v_item_key text := null;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_track not in ('free', 'premium') then raise exception 'Invalid reward track'; end if;

  select * into v_season from public.seasons where id = p_season_id;
  if v_season.id is null then raise exception 'Season not found'; end if;

  select elem into v_tier
    from jsonb_array_elements(v_season.tiers) elem
    where (elem->>'level')::integer = p_level
    limit 1;
  if v_tier is null then raise exception 'Season level not found'; end if;
  v_xp_req := coalesce((v_tier->>'xpRequired')::integer, 0);

  select * into v_prof from public.profiles where id = v_uid for update;
  select * into v_prog from public.season_progress where season_id = p_season_id and user_id = v_uid for update;
  if v_prog.user_id is null or v_prog.xp < v_xp_req then
    raise exception 'Not enough Season XP';
  end if;

  if p_track = 'free' then
    if p_level = any(v_prog.claimed_free_levels) then raise exception 'Reward already claimed'; end if;
    v_sd_reward := coalesce((v_tier->>'freeRewardStardust')::integer, 0);
    update public.season_progress
      set claimed_free_levels = array_append(claimed_free_levels, p_level), updated_at = now()
      where season_id = p_season_id and user_id = v_uid;
  else
    if not v_prog.has_premium then raise exception 'Premium Season Pass required'; end if;
    if p_level = any(v_prog.claimed_premium_levels) then raise exception 'Reward already claimed'; end if;
    v_sd_reward := coalesce((v_tier->>'premiumRewardStardust')::integer, 0);
    v_ai_reward := coalesce((v_tier->>'premiumRewardAiCredits')::integer, 0);
    v_item_key := nullif(trim(coalesce(v_tier->>'premiumRewardItemKey', '')), '');
    update public.season_progress
      set claimed_premium_levels = array_append(claimed_premium_levels, p_level), updated_at = now()
      where season_id = p_season_id and user_id = v_uid;
  end if;

  update public.profiles
    set stardust = stardust + v_sd_reward,
        ai_credits = ai_credits + v_ai_reward,
        unlocked_items = case
          when v_item_key is not null and not (v_item_key = any(unlocked_items))
            then array_append(unlocked_items, v_item_key)
          else unlocked_items
        end
    where id = v_uid
    returning * into v_prof;

  if v_sd_reward > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'stardust', v_sd_reward, v_prof.stardust, 'season_reward', format('%s:%s:%s', p_season_id, p_track, p_level));
  end if;
  if v_ai_reward > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'ai_credits', v_ai_reward, v_prof.ai_credits, 'season_reward', format('%s:%s:%s', p_season_id, p_track, p_level));
  end if;

  return jsonb_build_object(
    'ok', true,
    'stardust', v_prof.stardust,
    'unlocked_items', v_prof.unlocked_items,
    'ai_credits', v_prof.ai_credits
  );
end;
$$;

revoke execute on function public.claim_season_reward(text, integer, text) from public, anon;
grant execute on function public.claim_season_reward(text, integer, text) to authenticated;
