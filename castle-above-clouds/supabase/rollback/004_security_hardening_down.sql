-- =====================================================================
--  Rollback for migrations/004_security_hardening.sql
--  Restores the 002/003 policies and function bodies exactly. Only for an
--  emergency rollback: it re-opens every hole 004 closes (see
--  supabase/tests/security.test.sql). Drops the two tables 004 added
--  (cosmetic_prices, blitz_rewards) — export blitz_rewards first if needed.
-- =====================================================================
begin;

drop trigger if exists trg_guard_profile_columns on public.profiles;
drop trigger if exists trg_guard_world_columns on public.worlds;
drop trigger if exists trg_guard_challenge_entry on public.challenge_entries;
drop trigger if exists trg_guard_sky_bridge on public.sky_bridges;
drop function if exists public.guard_profile_columns();
drop function if exists public.guard_world_columns();
drop function if exists public.guard_challenge_entry();
drop function if exists public.guard_sky_bridge();

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
  on public.profiles for update using (auth.uid() = id);

drop policy if exists "Admins view all worlds" on public.worlds;
drop policy if exists "Admins moderate world visibility" on public.worlds;
drop policy if exists "Owners update own worlds" on public.worlds;
create policy "Owners update own worlds"
  on public.worlds for update using (auth.uid() = owner_id);
alter table public.worlds drop constraint if exists worlds_payload_size;

drop policy if exists "Users update own challenge entry" on public.challenge_entries;
create policy "Users update own challenge entry"
  on public.challenge_entries for update using (auth.uid() = owner_id);

drop policy if exists "Target world owners can respond to bridge requests" on public.sky_bridges;
create policy "Target world owners can respond to bridge requests"
  on public.sky_bridges for update
  using (
    exists (
      select 1 from public.worlds w
      where (w.id = sky_bridges.to_world_id or w.id = sky_bridges.from_world_id)
        and w.owner_id = auth.uid()
    )
  );

drop policy if exists "Anyone can release a guest lantern on a public world" on public.guest_lanterns;
create policy "Anyone can release a guest lantern on a public world"
  on public.guest_lanterns for insert
  with check (
    exists (
      select 1 from public.worlds w
      where w.id = world_id and w.is_public = true
    )
  );
alter table public.guest_lanterns drop constraint if exists guest_lanterns_color_len;

drop policy if exists "World owners can manage their guild membership" on public.sky_guild_members;
create policy "World owners can manage their guild membership"
  on public.sky_guild_members for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.worlds w where w.id = sky_guild_members.world_id and w.owner_id = auth.uid()
    )
  );

drop function if exists public.is_admin();
drop function if exists public.is_api_caller();
drop index if exists public.idx_duel_votes_voter_pair;
alter function public.increment_world_visit(uuid) reset search_path;

-- Original function bodies (verbatim from 002 / 003)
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

drop table if exists public.blitz_rewards;
drop table if exists public.cosmetic_prices;

commit;
