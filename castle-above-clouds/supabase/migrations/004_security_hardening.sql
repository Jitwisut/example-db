-- =====================================================================
--  Castle Above Clouds · 004 Security hardening (pre-launch audit)
--
--  Non-destructive and API-compatible: no table or column is dropped,
--  every RPC keeps its signature, and the client needs no change.
--  Server-managed values (admin flag, Stardust, unlocks, badges, Elo,
--  crown rank, visit count, contest scores) can no longer be written
--  through the public API; they change only inside the SECURITY DEFINER
--  functions below. Verified by supabase/tests/security.test.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

-- True for statements sent straight through the public API (PostgREST runs
-- them as anon/authenticated). False inside SECURITY DEFINER functions,
-- which run as their owner, and for service_role/maintenance sessions.
create or replace function public.is_api_caller()
returns boolean
language sql
stable
set search_path = public
as $$
  select current_user in ('anon', 'authenticated')
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;

-- ---------------------------------------------------------------------
-- Profiles: admin flag, Stardust, unlocks and badges are server-managed
-- ---------------------------------------------------------------------
create or replace function public.guard_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.stardust := 120;
      new.unlocked_items := '{}'::text[];
      new.badges := '{}'::text[];
      new.is_admin := false;
    else
      new.id := old.id;
      new.stardust := old.stardust;
      new.unlocked_items := old.unlocked_items;
      new.badges := old.badges;
      new.is_admin := old.is_admin;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_columns on public.profiles;
create trigger trg_guard_profile_columns
  before insert or update on public.profiles
  for each row execute function public.guard_profile_columns();

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ---------------------------------------------------------------------
-- Worlds: ranking fields are server-managed; admins may only moderate
-- visibility of other players' worlds; payload size is bounded
-- ---------------------------------------------------------------------
create or replace function public.guard_world_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.elo_rating := 1200;
      new.crown_rank := null;
      new.visit_count := 0;
    else
      new.id := old.id;
      new.owner_id := old.owner_id;
      new.elo_rating := old.elo_rating;
      new.crown_rank := old.crown_rank;
      new.visit_count := old.visit_count;
      new.created_at := old.created_at;
      if old.owner_id is distinct from auth.uid() then
        -- Only reachable through the admin moderation policy
        if (new.slug, new.title, new.weather, new.snapshot, new.action_log, new.stats, new.thumbnail_data_url)
           is distinct from
           (old.slug, old.title, old.weather, old.snapshot, old.action_log, old.stats, old.thumbnail_data_url) then
          raise exception 'Moderators can only change a world''s visibility';
        end if;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_world_columns on public.worlds;
create trigger trg_guard_world_columns
  before insert or update on public.worlds
  for each row execute function public.guard_world_columns();

drop policy if exists "Owners update own worlds" on public.worlds;
create policy "Owners update own worlds"
  on public.worlds for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- Moderators must see hidden worlds to hide/unhide them
drop policy if exists "Admins view all worlds" on public.worlds;
create policy "Admins view all worlds"
  on public.worlds for select
  using (public.is_admin());

drop policy if exists "Admins moderate world visibility" on public.worlds;
create policy "Admins moderate world visibility"
  on public.worlds for update
  using (public.is_admin())
  with check (public.is_admin());

-- NOT VALID: enforced for new writes without re-checking existing rows
alter table public.worlds drop constraint if exists worlds_payload_size;
alter table public.worlds
  add constraint worlds_payload_size check (
    octet_length(snapshot::text) <= 524288
    and octet_length(action_log::text) <= 524288
    and coalesce(octet_length(thumbnail_data_url), 0) <= 262144
  ) not valid;

-- ---------------------------------------------------------------------
-- Contest entries: own world only, open contests only, scores server-managed
-- ---------------------------------------------------------------------
create or replace function public.guard_challenge_entry()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_world_owner uuid;
  v_world_elo integer;
begin
  if not public.is_api_caller() then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.challenge_id := old.challenge_id;
    new.owner_id := old.owner_id;
    new.elo_rating := old.elo_rating;
    new.wins := old.wins;
    new.losses := old.losses;
    new.matches := old.matches;
    new.submitted_at := old.submitted_at;
  end if;

  select c.status into v_status from public.challenges c where c.id = new.challenge_id;
  if v_status is distinct from 'active' then
    raise exception 'This contest is not accepting entries';
  end if;

  select w.owner_id, w.elo_rating into v_world_owner, v_world_elo
    from public.worlds w where w.id = new.world_id;
  if v_world_owner is distinct from auth.uid() then
    raise exception 'You can only enter your own world';
  end if;

  if tg_op = 'INSERT' then
    new.elo_rating := coalesce(v_world_elo, 1200);
    new.wins := 0;
    new.losses := 0;
    new.matches := 0;
    new.submitted_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_challenge_entry on public.challenge_entries;
create trigger trg_guard_challenge_entry
  before insert or update on public.challenge_entries
  for each row execute function public.guard_challenge_entry();

drop policy if exists "Users update own challenge entry" on public.challenge_entries;
create policy "Users update own challenge entry"
  on public.challenge_entries for update
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

-- ---------------------------------------------------------------------
-- Shop: prices live on the server; the client-sent price is ignored
-- ---------------------------------------------------------------------
create table if not exists public.cosmetic_prices (
  item_key text primary key,
  cost integer not null check (cost >= 0)
);

insert into public.cosmetic_prices (item_key, cost) values
  ('decor:floating_obelisk', 60),
  ('roof:crystal', 90),
  ('roof:aurora_roof', 120),
  ('decor:rune_ring', 150),
  ('decor:sky_beacon', 180),
  ('weather:eclipse', 200),
  ('decor:sky_dragon', 260)
on conflict (item_key) do update set cost = excluded.cost;

alter table public.cosmetic_prices enable row level security;
drop policy if exists "Cosmetic prices are public" on public.cosmetic_prices;
create policy "Cosmetic prices are public" on public.cosmetic_prices for select using (true);
revoke insert, update, delete on public.cosmetic_prices from anon, authenticated;

-- Signature kept for API compatibility; p_cost is no longer trusted.
create or replace function public.unlock_cosmetic(p_item_key text, p_cost integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_cost integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select cost into v_cost from public.cosmetic_prices where item_key = p_item_key;
  if v_cost is null then raise exception 'Unknown item'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if p_item_key = any(v_prof.unlocked_items) then raise exception 'Already unlocked'; end if;
  if v_prof.stardust < v_cost then raise exception 'Not enough Stardust'; end if;

  update public.profiles
    set stardust = stardust - v_cost,
        unlocked_items = array_append(unlocked_items, p_item_key)
    where id = v_uid
    returning * into v_prof;

  return jsonb_build_object('stardust', v_prof.stardust, 'unlocked_items', v_prof.unlocked_items);
end;
$$;

-- ---------------------------------------------------------------------
-- Duel votes: open contests only, one vote per pair per voter per day,
-- burst limit, and the daily Stardust cap is computed under a row lock
-- ---------------------------------------------------------------------
create or replace function public.cast_duel_vote(
  p_challenge_id uuid,
  p_winner_entry_id uuid,
  p_loser_entry_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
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

  select status into v_status from public.challenges where id = p_challenge_id;
  if v_status is null or v_status not in ('active', 'voting') then
    raise exception 'This contest is not open for voting';
  end if;

  -- Serialises this voter's concurrent votes (daily cap and rate limits)
  perform 1 from public.profiles where id = v_uid for update;

  if (select count(*) from public.duel_votes
        where voter_id = v_uid and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many votes — please slow down';
  end if;

  if exists (
    select 1 from public.duel_votes
    where voter_id = v_uid
      and challenge_id = p_challenge_id
      and least(winner_entry_id, loser_entry_id) = least(p_winner_entry_id, p_loser_entry_id)
      and greatest(winner_entry_id, loser_entry_id) = greatest(p_winner_entry_id, p_loser_entry_id)
      and created_at > now() - interval '24 hours'
  ) then
    raise exception 'You already judged this pair today';
  end if;

  select * into v_win from public.challenge_entries
    where id = p_winner_entry_id and challenge_id = p_challenge_id for update;
  select * into v_lose from public.challenge_entries
    where id = p_loser_entry_id and challenge_id = p_challenge_id for update;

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

create index if not exists idx_duel_votes_voter_pair
  on public.duel_votes(voter_id, challenge_id, created_at desc);

-- ---------------------------------------------------------------------
-- Finalise: admin only (unchanged) and now one-time
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- Sky Blitz reward: placement is still self-reported by the client
-- (matches run peer-to-peer), so payouts are rate-limited per player
-- ---------------------------------------------------------------------
create table if not exists public.blitz_rewards (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  placement integer not null,
  participants integer not null,
  amount integer not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_blitz_rewards_user on public.blitz_rewards(user_id, created_at desc);

alter table public.blitz_rewards enable row level security;
drop policy if exists "Players view own Blitz rewards" on public.blitz_rewards;
create policy "Players view own Blitz rewards" on public.blitz_rewards for select using (auth.uid() = user_id);
revoke insert, update, delete on public.blitz_rewards from anon, authenticated;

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
  v_participants integer := greatest(1, least(8, coalesce(p_participants, 1)));
  v_placement integer;
  v_reward integer;
  v_balance integer;
  v_today integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  v_placement := greatest(1, least(v_participants, coalesce(p_placement, v_participants)));

  -- Serialise this player's claims
  select stardust into v_balance from public.profiles where id = v_uid for update;
  if v_balance is null then raise exception 'Profile not found'; end if;

  -- The shortest match is 3 minutes, so one claim per 150 s is the honest maximum
  if exists (select 1 from public.blitz_rewards
             where user_id = v_uid and created_at > now() - interval '150 seconds') then
    return jsonb_build_object('stardustAwarded', 0, 'newBalance', v_balance, 'limited', true);
  end if;

  select coalesce(sum(amount), 0) into v_today from public.blitz_rewards
    where user_id = v_uid and created_at >= date_trunc('day', now());

  if v_participants < 2 then
    v_reward := 15;
  elsif v_placement = 1 then
    v_reward := 80;
  elsif v_placement = 2 then
    v_reward := 50;
  elsif v_placement = 3 then
    v_reward := 35;
  else
    v_reward := 20;
  end if;
  v_reward := least(v_reward, greatest(0, 400 - v_today));

  insert into public.blitz_rewards (user_id, placement, participants, amount)
    values (v_uid, v_placement, v_participants, v_reward);

  if v_reward > 0 then
    update public.profiles set stardust = stardust + v_reward where id = v_uid returning stardust into v_balance;
  end if;

  return jsonb_build_object('stardustAwarded', v_reward, 'newBalance', v_balance);
end;
$$;

grant execute on function public.award_blitz_stardust(integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- Visit counter: pin search_path on the existing definer function
-- ---------------------------------------------------------------------
alter function public.increment_world_visit(uuid) set search_path = public;

-- ---------------------------------------------------------------------
-- Sky bridges: only the target owner answers; requests start pending
-- ---------------------------------------------------------------------
create or replace function public.guard_sky_bridge()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.status := 'pending';
      new.created_at := now();
    else
      new.id := old.id;
      new.from_world_id := old.from_world_id;
      new.to_world_id := old.to_world_id;
      new.requester_id := old.requester_id;
      new.bridge_type := old.bridge_type;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_sky_bridge on public.sky_bridges;
create trigger trg_guard_sky_bridge
  before insert or update on public.sky_bridges
  for each row execute function public.guard_sky_bridge();

drop policy if exists "Target world owners can respond to bridge requests" on public.sky_bridges;
create policy "Target world owners can respond to bridge requests"
  on public.sky_bridges for update
  using (exists (select 1 from public.worlds w where w.id = sky_bridges.to_world_id and w.owner_id = auth.uid()))
  with check (exists (select 1 from public.worlds w where w.id = sky_bridges.to_world_id and w.owner_id = auth.uid()));

-- ---------------------------------------------------------------------
-- Guest lanterns: an author id, if present, must be the caller
-- ---------------------------------------------------------------------
drop policy if exists "Anyone can release a guest lantern on a public world" on public.guest_lanterns;
create policy "Anyone can release a guest lantern on a public world"
  on public.guest_lanterns for insert
  with check (
    (author_user_id is null or author_user_id = auth.uid())
    and exists (select 1 from public.worlds w where w.id = world_id and w.is_public = true)
  );

alter table public.guest_lanterns drop constraint if exists guest_lanterns_color_len;
alter table public.guest_lanterns
  add constraint guest_lanterns_color_len check (char_length(color) between 1 and 24) not valid;

-- ---------------------------------------------------------------------
-- Guilds: only the guild owner can hold the leader role; the 5-member
-- cap is checked under a lock so concurrent joins cannot exceed it
-- ---------------------------------------------------------------------
drop policy if exists "World owners can manage their guild membership" on public.sky_guild_members;
create policy "World owners can manage their guild membership"
  on public.sky_guild_members for insert
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.worlds w where w.id = sky_guild_members.world_id and w.owner_id = auth.uid())
    and (
      role = 'member'
      or exists (select 1 from public.sky_guilds g where g.id = sky_guild_members.guild_id and g.owner_id = auth.uid())
    )
  );

create or replace function public.enforce_sky_guild_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  member_count integer;
begin
  perform 1 from public.sky_guilds where id = new.guild_id for update;
  select count(*) into member_count from public.sky_guild_members where guild_id = new.guild_id;
  if member_count >= 5 then
    raise exception 'Sky Guild เต็มแล้ว (สูงสุด 5 เกาะต่อกิลด์)';
  end if;
  return new;
end;
$$;
