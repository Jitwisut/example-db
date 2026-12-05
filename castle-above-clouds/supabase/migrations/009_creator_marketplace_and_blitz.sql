-- =====================================================================
--  Castle Above Clouds · 009 Creator Blueprint Marketplace,
--  Sponsored Event Islands, and Server-Authoritative Sky Blitz (CAC-016)
--
--  Rollback: supabase/rollback/009_creator_marketplace_and_blitz_down.sql
-- =====================================================================

-- 1. Sponsored / Featured Event Island flag (admin-only)
alter table public.worlds
  add column if not exists is_featured_event boolean not null default false;

create or replace function public.guard_world_columns()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_slots integer;
  v_owned integer;
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.elo_rating := 1200;
      new.crown_rank := null;
      new.visit_count := 0;
      new.is_featured_event := false;
      perform public.validate_world_unlocks(new.owner_id, new.weather, new.snapshot);

      select coalesce(max_world_slots, 2) into v_slots from public.profiles where id = new.owner_id for update;
      select count(*) into v_owned from public.worlds where owner_id = new.owner_id;
      if v_owned >= coalesce(v_slots, 2) then
        raise exception 'World slot limit reached (% slots)', coalesce(v_slots, 2);
      end if;
    else
      new.id := old.id;
      new.owner_id := old.owner_id;
      new.elo_rating := old.elo_rating;
      new.crown_rank := old.crown_rank;
      new.visit_count := old.visit_count;
      new.created_at := old.created_at;
      if old.owner_id is distinct from auth.uid() then
        -- Admin moderation: may toggle is_public or is_featured_event, never rewrite island content
        if (new.slug, new.title, new.weather, new.snapshot, new.action_log, new.stats, new.thumbnail_data_url)
           is distinct from
           (old.slug, old.title, old.weather, old.snapshot, old.action_log, old.stats, old.thumbnail_data_url) then
          raise exception 'Moderators can only change a world''s visibility';
        end if;
      else
        new.is_featured_event := old.is_featured_event;
        perform public.validate_world_unlocks(old.owner_id, new.weather, new.snapshot);
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- 2. Creator Blueprint & Trigger Marketplace (70% creator / 30% platform split)
create table if not exists public.blueprints (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  source_world_id uuid references public.worlds(id) on delete set null,
  title text not null check (char_length(title) between 3 and 60),
  description text not null default '' check (char_length(description) <= 240),
  kind text not null default 'island' check (kind in ('island', 'triggers')),
  snapshot jsonb not null,
  price_gems integer not null check (price_gems between 5 and 2000),
  sales_count integer not null default 0 check (sales_count >= 0),
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  constraint blueprints_snapshot_size check (octet_length(snapshot::text) <= 524288)
);

create index if not exists idx_blueprints_published on public.blueprints(is_published, sales_count desc, created_at desc);

create table if not exists public.blueprint_purchases (
  id uuid primary key default gen_random_uuid(),
  blueprint_id uuid not null references public.blueprints(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  price_paid integer not null check (price_paid > 0),
  creator_share integer not null check (creator_share >= 0),
  platform_fee integer not null check (platform_fee >= 0),
  purchased_at timestamptz not null default now(),
  unique (blueprint_id, buyer_id)
);

alter table public.blueprints enable row level security;
alter table public.blueprint_purchases enable row level security;

drop policy if exists "Published blueprints or own blueprints are readable" on public.blueprints;
create policy "Published blueprints or own blueprints are readable"
  on public.blueprints for select
  using (is_published = true or creator_id = auth.uid());

drop policy if exists "Creators publish own blueprints" on public.blueprints;
create policy "Creators publish own blueprints"
  on public.blueprints for insert
  with check (creator_id = auth.uid());

drop policy if exists "Creators update own blueprints" on public.blueprints;
create policy "Creators update own blueprints"
  on public.blueprints for update
  using (creator_id = auth.uid())
  with check (creator_id = auth.uid());

drop policy if exists "Buyers or creators view blueprint purchases" on public.blueprint_purchases;
create policy "Buyers or creators view blueprint purchases"
  on public.blueprint_purchases for select
  using (
    buyer_id = auth.uid()
    or exists (select 1 from public.blueprints b where b.id = blueprint_id and b.creator_id = auth.uid())
  );
revoke insert, update, delete on public.blueprint_purchases from anon, authenticated;

create or replace function public.guard_blueprint_row()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_api_caller() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.sales_count := 0;
    new.created_at := now();
  else
    new.id := old.id;
    new.creator_id := old.creator_id;
    new.sales_count := old.sales_count;
    new.created_at := old.created_at;
  end if;

  -- Creators cannot list locked cosmetics they do not own
  perform public.validate_world_unlocks(new.creator_id, new.snapshot->'meta'->>'weather', new.snapshot);
  return new;
end;
$$;

drop trigger if exists trg_guard_blueprint_row on public.blueprints;
create trigger trg_guard_blueprint_row
  before insert or update on public.blueprints
  for each row execute function public.guard_blueprint_row();

create or replace function public.purchase_blueprint(p_blueprint_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bp public.blueprints%rowtype;
  v_buyer public.profiles%rowtype;
  v_creator public.profiles%rowtype;
  v_creator_share integer;
  v_platform_fee integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_bp from public.blueprints where id = p_blueprint_id and is_published = true for update;
  if v_bp.id is null then raise exception 'Blueprint not found'; end if;
  if v_bp.creator_id = v_uid then raise exception 'Cannot purchase your own blueprint'; end if;
  if exists (select 1 from public.blueprint_purchases where blueprint_id = p_blueprint_id and buyer_id = v_uid) then
    raise exception 'Blueprint already purchased';
  end if;

  -- Lock buyer and creator profiles in deterministic UUID order
  if v_uid < v_bp.creator_id then
    select * into v_buyer from public.profiles where id = v_uid for update;
    select * into v_creator from public.profiles where id = v_bp.creator_id for update;
  else
    select * into v_creator from public.profiles where id = v_bp.creator_id for update;
    select * into v_buyer from public.profiles where id = v_uid for update;
  end if;

  if v_buyer.id is null then raise exception 'Profile not found'; end if;
  if v_buyer.gems < v_bp.price_gems then raise exception 'Not enough Astral Gems'; end if;

  v_creator_share := floor(v_bp.price_gems * 0.7)::integer;
  v_platform_fee := v_bp.price_gems - v_creator_share;

  update public.profiles set gems = gems - v_bp.price_gems where id = v_uid returning * into v_buyer;
  update public.profiles
    set gems = gems + v_creator_share,
        creator_credits = creator_credits + v_creator_share
    where id = v_bp.creator_id
    returning * into v_creator;

  update public.blueprints set sales_count = sales_count + 1 where id = v_bp.id returning * into v_bp;

  insert into public.blueprint_purchases (blueprint_id, buyer_id, price_paid, creator_share, platform_fee)
    values (v_bp.id, v_uid, v_bp.price_gems, v_creator_share, v_platform_fee);

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
    values (v_uid, 'gems', -v_bp.price_gems, v_buyer.gems, 'blueprint_buy', v_bp.id::text);

  if v_creator_share > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_bp.creator_id, 'gems', v_creator_share, v_creator.gems, 'blueprint_sale', v_bp.id::text);
  end if;

  return jsonb_build_object(
    'ok', true,
    'gems', v_buyer.gems,
    'creatorShare', v_creator_share,
    'platformFee', v_platform_fee,
    'blueprint', to_jsonb(v_bp)
  );
end;
$$;

revoke execute on function public.purchase_blueprint(uuid) from public, anon;
grant execute on function public.purchase_blueprint(uuid) to authenticated;

-- 3. CAC-016: Server-Authoritative Sky Blitz Matches, Voting & Reward Claims
create table if not exists public.blitz_matches (
  id uuid primary key default gen_random_uuid(),
  room_code text not null check (room_code ~ '^[A-Z0-9]{4,12}$'),
  host_id uuid not null references public.profiles(id) on delete cascade,
  theme_id text not null default 'aurora-citadel',
  phase text not null default 'lobby' check (phase in ('lobby', 'building', 'touring', 'results')),
  duration_sec integer not null default 180 check (duration_sec between 60 and 600),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.blitz_participants (
  match_id uuid not null references public.blitz_matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  votes_received integer not null default 0 check (votes_received >= 0),
  placement integer,
  reward_claimed boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (match_id, user_id)
);

create table if not exists public.blitz_votes (
  match_id uuid not null references public.blitz_matches(id) on delete cascade,
  voter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  stars integer not null check (stars between 1 and 3),
  created_at timestamptz not null default now(),
  primary key (match_id, voter_id, target_user_id),
  check (voter_id <> target_user_id)
);

alter table public.blitz_matches enable row level security;
alter table public.blitz_participants enable row level security;
alter table public.blitz_votes enable row level security;

drop policy if exists "Blitz matches are readable" on public.blitz_matches;
create policy "Blitz matches are readable" on public.blitz_matches for select using (true);
revoke insert, update, delete on public.blitz_matches from anon, authenticated;

drop policy if exists "Blitz participants are readable" on public.blitz_participants;
create policy "Blitz participants are readable" on public.blitz_participants for select using (true);
revoke insert, update, delete on public.blitz_participants from anon, authenticated;

drop policy if exists "Players view own blitz votes" on public.blitz_votes;
create policy "Players view own blitz votes" on public.blitz_votes for select using (auth.uid() = voter_id);
revoke insert, update, delete on public.blitz_votes from anon, authenticated;

create or replace function public.create_blitz_match(
  p_room_code text,
  p_theme_id text default 'aurora-citadel',
  p_duration_sec integer default 180
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Z0-9]', '', 'g'));
  v_name text;
  v_match public.blitz_matches%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_code) < 4 or char_length(v_code) > 12 then raise exception 'Invalid room code'; end if;
  select left(display_name, 24) into v_name from public.profiles where id = v_uid;
  if v_name is null then raise exception 'Profile not found'; end if;

  insert into public.blitz_matches (room_code, host_id, theme_id, duration_sec)
    values (v_code, v_uid, coalesce(nullif(trim(p_theme_id), ''), 'aurora-citadel'), greatest(60, least(600, coalesce(p_duration_sec, 180))))
    returning * into v_match;

  insert into public.blitz_participants (match_id, user_id, display_name)
    values (v_match.id, v_uid, v_name);

  return to_jsonb(v_match);
end;
$$;

create or replace function public.join_blitz_match(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.blitz_matches%rowtype;
  v_name text;
  v_cnt integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_match from public.blitz_matches where id = p_match_id for update;
  if v_match.id is null then raise exception 'Blitz match not found'; end if;
  if v_match.phase not in ('lobby', 'building') then raise exception 'Match is no longer joinable'; end if;
  select left(display_name, 24) into v_name from public.profiles where id = v_uid;
  if v_name is null then raise exception 'Profile not found'; end if;

  select count(*) into v_cnt from public.blitz_participants where match_id = p_match_id;
  if v_cnt >= 8 and not exists (select 1 from public.blitz_participants where match_id = p_match_id and user_id = v_uid) then
    raise exception 'Blitz room is full (max 8 players)';
  end if;

  insert into public.blitz_participants (match_id, user_id, display_name)
    values (p_match_id, v_uid, v_name)
    on conflict (match_id, user_id) do nothing;

  return to_jsonb(v_match);
end;
$$;

create or replace function public.submit_blitz_vote(
  p_match_id uuid,
  p_target_user_id uuid,
  p_stars integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.blitz_matches%rowtype;
  v_stars integer := greatest(1, least(3, coalesce(p_stars, 1)));
  v_total integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_uid = p_target_user_id then raise exception 'Cannot vote for yourself'; end if;

  select * into v_match from public.blitz_matches where id = p_match_id for update;
  if v_match.id is null then raise exception 'Blitz match not found'; end if;
  if v_match.phase = 'results' then raise exception 'Match voting is closed'; end if;

  if not exists (select 1 from public.blitz_participants where match_id = p_match_id and user_id = v_uid) then
    raise exception 'Only match participants can vote';
  end if;
  if not exists (select 1 from public.blitz_participants where match_id = p_match_id and user_id = p_target_user_id) then
    raise exception 'Target player is not in this match';
  end if;

  insert into public.blitz_votes (match_id, voter_id, target_user_id, stars)
    values (p_match_id, v_uid, p_target_user_id, v_stars)
    on conflict (match_id, voter_id, target_user_id) do update set stars = excluded.stars;

  select coalesce(sum(stars), 0) into v_total
    from public.blitz_votes
    where match_id = p_match_id and target_user_id = p_target_user_id;

  update public.blitz_participants
    set votes_received = v_total
    where match_id = p_match_id and user_id = p_target_user_id;

  return jsonb_build_object('ok', true, 'targetVotes', v_total);
end;
$$;

create or replace function public.finalize_blitz_match(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.blitz_matches%rowtype;
  v_rec record;
  v_rank integer := 0;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_match from public.blitz_matches where id = p_match_id for update;
  if v_match.id is null then raise exception 'Blitz match not found'; end if;
  if v_match.host_id <> v_uid then raise exception 'Only the match host can finalize'; end if;
  if v_match.phase = 'results' then
    return jsonb_build_object('ok', true, 'alreadyFinalized', true);
  end if;

  for v_rec in
    select user_id from public.blitz_participants
    where match_id = p_match_id
    order by votes_received desc, joined_at asc
  loop
    v_rank := v_rank + 1;
    update public.blitz_participants
      set placement = v_rank
      where match_id = p_match_id and user_id = v_rec.user_id;
  end loop;

  update public.blitz_matches set phase = 'results', finished_at = now() where id = p_match_id;
  return jsonb_build_object('ok', true, 'participants', v_rank);
end;
$$;

create or replace function public.claim_server_blitz_reward(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.blitz_matches%rowtype;
  v_part public.blitz_participants%rowtype;
  v_participants integer;
  v_reward integer;
  v_balance integer;
  v_today integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_match from public.blitz_matches where id = p_match_id;
  if v_match.id is null or v_match.phase <> 'results' then
    raise exception 'Blitz match is not finalized';
  end if;

  select * into v_part from public.blitz_participants where match_id = p_match_id and user_id = v_uid for update;
  if v_part.user_id is null then raise exception 'You did not participate in this match'; end if;
  if v_part.reward_claimed then
    select stardust into v_balance from public.profiles where id = v_uid;
    return jsonb_build_object('stardustAwarded', 0, 'newBalance', v_balance, 'alreadyClaimed', true);
  end if;

  select count(*) into v_participants from public.blitz_participants where match_id = p_match_id;
  select stardust into v_balance from public.profiles where id = v_uid for update;

  select coalesce(sum(amount), 0) into v_today from public.blitz_rewards
    where user_id = v_uid and created_at >= date_trunc('day', now());

  if v_participants < 2 then v_reward := 15;
  elsif v_part.placement = 1 then v_reward := 80;
  elsif v_part.placement = 2 then v_reward := 50;
  elsif v_part.placement = 3 then v_reward := 35;
  else v_reward := 20; end if;

  v_reward := least(v_reward, greatest(0, 400 - v_today));

  update public.blitz_participants set reward_claimed = true where match_id = p_match_id and user_id = v_uid;
  insert into public.blitz_rewards (user_id, placement, participants, amount)
    values (v_uid, coalesce(v_part.placement, v_participants), v_participants, v_reward);

  if v_reward > 0 then
    update public.profiles set stardust = stardust + v_reward where id = v_uid returning stardust into v_balance;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'stardust', v_reward, v_balance, 'blitz_match_reward', p_match_id::text);
  end if;

  perform public.grant_season_xp(v_uid, 40);

  return jsonb_build_object(
    'stardustAwarded', v_reward,
    'newBalance', v_balance,
    'placement', v_part.placement
  );
end;
$$;

revoke execute on function public.create_blitz_match(text, text, integer) from public, anon;
revoke execute on function public.join_blitz_match(uuid) from public, anon;
revoke execute on function public.submit_blitz_vote(uuid, uuid, integer) from public, anon;
revoke execute on function public.finalize_blitz_match(uuid) from public, anon;
revoke execute on function public.claim_server_blitz_reward(uuid) from public, anon;

grant execute on function public.create_blitz_match(text, text, integer) to authenticated;
grant execute on function public.join_blitz_match(uuid) to authenticated;
grant execute on function public.submit_blitz_vote(uuid, uuid, integer) to authenticated;
grant execute on function public.finalize_blitz_match(uuid) to authenticated;
grant execute on function public.claim_server_blitz_reward(uuid) to authenticated;
