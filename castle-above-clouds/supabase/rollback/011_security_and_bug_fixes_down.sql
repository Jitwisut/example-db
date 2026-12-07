-- =====================================================================
--  Rollback for migrations/011_security_and_bug_fixes.sql
-- =====================================================================
begin;

-- 11. Restore content_reports, sky_bridges, sky_guilds
alter table public.content_reports drop constraint if exists content_reports_resolution_note_len;
create or replace function public.guard_content_report()
returns trigger language plpgsql set search_path = public as $$
declare v_today integer;
begin
  if not public.is_api_caller() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'open'; new.resolution_note := null; new.resolved_by := null; new.resolved_at := null; new.created_at := now();
    select count(*) into v_today from public.content_reports where reporter_id = auth.uid() and created_at >= date_trunc('day', now());
    if v_today >= 10 then raise exception 'Daily report limit reached'; end if;
  else
    new.id := old.id; new.reporter_id := old.reporter_id; new.target_type := old.target_type;
    new.target_id := old.target_id; new.reason := old.reason; new.created_at := old.created_at;
    new.resolved_by := auth.uid(); new.resolved_at := now();
  end if;
  return new;
end; $$;

drop index if exists public.idx_sky_bridges_undirected_pair;
create or replace function public.guard_sky_bridge()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.status := 'pending'; new.created_at := now();
    else
      new.id := old.id; new.from_world_id := old.from_world_id; new.to_world_id := old.to_world_id;
      new.requester_id := old.requester_id; new.bridge_type := old.bridge_type; new.created_at := old.created_at;
    end if;
  end if;
  return new;
end; $$;

drop policy if exists "Admins can moderate sky guilds" on public.sky_guilds;
drop trigger if exists trg_guard_sky_guild_row on public.sky_guilds;
drop function if exists public.guard_sky_guild_row();
alter table public.sky_guilds drop constraint if exists sky_guilds_format_check;
alter table public.sky_guilds drop column if exists is_open;

create or replace function public.enforce_sky_guild_cap()
returns trigger language plpgsql security definer set search_path = public as $$
declare member_count integer;
begin
  perform 1 from public.sky_guilds where id = new.guild_id for update;
  select count(*) into member_count from public.sky_guild_members where guild_id = new.guild_id;
  if member_count >= 5 then raise exception 'Sky Guild เต็มแล้ว (สูงสุด 5 เกาะต่อกิลด์)'; end if;
  return new;
end; $$;

-- 10. Restore magic_wand_usage & functions
grant execute on function public.consume_magic_wand_quota() to authenticated;
drop function if exists public.release_magic_wand_attempt(bigint);
alter table public.magic_wand_usage drop column if exists failed;

create or replace function public.reserve_magic_wand_attempt()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_prof public.profiles%rowtype;
  v_min_cap constant integer := 5; v_free_day_cap constant integer := 5; v_day_cap constant integer := 30;
  v_last_minute integer; v_today integer; v_usage_id bigint; v_used_paid_credit boolean := false;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  select count(*) into v_last_minute from public.magic_wand_usage where user_id = v_uid and created_at > now() - interval '1 minute';
  if v_last_minute >= v_min_cap then
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited_minute', 'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]), 'ai_credits', v_prof.ai_credits, 'limit_per_minute', v_min_cap, 'limit_per_day', v_day_cap);
  end if;
  select count(*) into v_today from public.magic_wand_usage where user_id = v_uid and created_at >= date_trunc('day', now());
  if v_today >= v_day_cap then
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited_day', 'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]), 'ai_credits', v_prof.ai_credits, 'used_today', v_today, 'limit_per_day', v_day_cap);
  end if;
  if v_today >= v_free_day_cap then
    if v_prof.ai_credits <= 0 then
      return jsonb_build_object('allowed', false, 'reason', 'ai_credits_exhausted', 'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]), 'ai_credits', 0, 'used_today', v_today, 'limit_per_day', v_day_cap);
    end if;
    v_used_paid_credit := true;
  end if;
  insert into public.magic_wand_usage (user_id, needs_credit, settled) values (v_uid, v_used_paid_credit, false) returning id into v_usage_id;
  return jsonb_build_object('allowed', true, 'usage_id', v_usage_id, 'used_paid_credit', v_used_paid_credit, 'ai_credits', v_prof.ai_credits, 'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]), 'used_today', v_today + 1, 'remaining_today', greatest(0, v_day_cap - (v_today + 1)), 'limit_per_day', v_day_cap);
end; $$;

-- 9. Restore Blitz functions & schema
drop function if exists public.join_blitz_match_by_code(text);
drop function if exists public.advance_blitz_phase(uuid, text);
alter table public.blitz_matches drop constraint if exists blitz_matches_theme_len;
alter table public.blitz_matches drop column if exists started_at;

create or replace function public.create_blitz_match(p_room_code text, p_theme_id text default 'aurora-citadel', p_duration_sec integer default 180)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_code text := upper(regexp_replace(coalesce(p_room_code, ''), '[^A-Z0-9]', '', 'g')); v_name text; v_match public.blitz_matches%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_code) < 4 or char_length(v_code) > 12 then raise exception 'Invalid room code'; end if;
  select left(display_name, 24) into v_name from public.profiles where id = v_uid;
  if v_name is null then raise exception 'Profile not found'; end if;
  insert into public.blitz_matches (room_code, host_id, theme_id, duration_sec)
    values (v_code, v_uid, coalesce(nullif(trim(p_theme_id), ''), 'aurora-citadel'), greatest(60, least(600, coalesce(p_duration_sec, 180)))) returning * into v_match;
  insert into public.blitz_participants (match_id, user_id, display_name) values (v_match.id, v_uid, v_name);
  return to_jsonb(v_match);
end; $$;

create or replace function public.finalize_blitz_match(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_match public.blitz_matches%rowtype; v_rec record; v_rank integer := 0;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_match from public.blitz_matches where id = p_match_id for update;
  if v_match.id is null then raise exception 'Blitz match not found'; end if;
  if v_match.host_id <> v_uid then raise exception 'Only the match host can finalize'; end if;
  if v_match.phase = 'results' then return jsonb_build_object('ok', true, 'alreadyFinalized', true); end if;
  for v_rec in select user_id from public.blitz_participants where match_id = p_match_id order by votes_received desc, joined_at asc loop
    v_rank := v_rank + 1;
    update public.blitz_participants set placement = v_rank where match_id = p_match_id and user_id = v_rec.user_id;
  end loop;
  update public.blitz_matches set phase = 'results', finished_at = now() where id = p_match_id;
  return jsonb_build_object('ok', true, 'participants', v_rank);
end; $$;

create or replace function public.claim_server_blitz_reward(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_match public.blitz_matches%rowtype; v_part public.blitz_participants%rowtype; v_participants integer; v_reward integer; v_balance integer; v_today integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_match from public.blitz_matches where id = p_match_id;
  if v_match.id is null or v_match.phase <> 'results' then raise exception 'Blitz match is not finalized'; end if;
  select * into v_part from public.blitz_participants where match_id = p_match_id and user_id = v_uid for update;
  if v_part.user_id is null then raise exception 'You did not participate in this match'; end if;
  if v_part.reward_claimed then
    select stardust into v_balance from public.profiles where id = v_uid;
    return jsonb_build_object('stardustAwarded', 0, 'newBalance', v_balance, 'alreadyClaimed', true);
  end if;
  select count(*) into v_participants from public.blitz_participants where match_id = p_match_id;
  select stardust into v_balance from public.profiles where id = v_uid for update;
  select coalesce(sum(amount), 0) into v_today from public.blitz_rewards where user_id = v_uid and created_at >= date_trunc('day', now());
  if v_participants < 2 then v_reward := 15; elsif v_part.placement = 1 then v_reward := 80; elsif v_part.placement = 2 then v_reward := 50; elsif v_part.placement = 3 then v_reward := 35; else v_reward := 20; end if;
  v_reward := least(v_reward, greatest(0, 400 - v_today));
  update public.blitz_participants set reward_claimed = true where match_id = p_match_id and user_id = v_uid;
  insert into public.blitz_rewards (user_id, placement, participants, amount) values (v_uid, coalesce(v_part.placement, v_participants), v_participants, v_reward);
  if v_reward > 0 then
    update public.profiles set stardust = stardust + v_reward where id = v_uid returning stardust into v_balance;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'stardust', v_reward, v_balance, 'blitz_match_reward', p_match_id::text);
  end if;
  perform public.grant_season_xp(v_uid, 40);
  return jsonb_build_object('stardustAwarded', v_reward, 'newBalance', v_balance, 'placement', v_part.placement);
end; $$;

create or replace function public.award_blitz_stardust(p_placement integer, p_participants integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_participants integer := greatest(1, least(8, coalesce(p_participants, 1))); v_placement integer; v_reward integer; v_balance integer; v_today integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  v_placement := greatest(1, least(v_participants, coalesce(p_placement, v_participants)));
  select stardust into v_balance from public.profiles where id = v_uid for update;
  if v_balance is null then raise exception 'Profile not found'; end if;
  if exists (select 1 from public.blitz_rewards where user_id = v_uid and created_at > now() - interval '150 seconds') then
    return jsonb_build_object('stardustAwarded', 0, 'newBalance', v_balance, 'limited', true);
  end if;
  select coalesce(sum(amount), 0) into v_today from public.blitz_rewards where user_id = v_uid and created_at >= date_trunc('day', now());
  if v_participants < 2 then v_reward := 15; elsif v_placement = 1 then v_reward := 80; elsif v_placement = 2 then v_reward := 50; elsif v_placement = 3 then v_reward := 35; else v_reward := 20; end if;
  v_reward := least(v_reward, greatest(0, 400 - v_today));
  insert into public.blitz_rewards (user_id, placement, participants, amount) values (v_uid, v_placement, v_participants, v_reward);
  if v_reward > 0 then update public.profiles set stardust = stardust + v_reward where id = v_uid returning stardust into v_balance; end if;
  perform public.grant_season_xp(v_uid, 40);
  return jsonb_build_object('stardustAwarded', v_reward, 'newBalance', v_balance);
end; $$;

-- 8. Restore Blueprints
drop function if exists public.purchase_blueprint(uuid, integer);
create or replace function public.purchase_blueprint(p_blueprint_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_bp public.blueprints%rowtype; v_buyer public.profiles%rowtype; v_creator public.profiles%rowtype; v_creator_share integer; v_platform_fee integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_bp from public.blueprints where id = p_blueprint_id and is_published = true for update;
  if v_bp.id is null then raise exception 'Blueprint not found'; end if;
  if v_bp.creator_id = v_uid then raise exception 'Cannot purchase your own blueprint'; end if;
  if exists (select 1 from public.blueprint_purchases where blueprint_id = p_blueprint_id and buyer_id = v_uid) then raise exception 'Blueprint already purchased'; end if;
  if v_uid < v_bp.creator_id then select * into v_buyer from public.profiles where id = v_uid for update; select * into v_creator from public.profiles where id = v_bp.creator_id for update;
  else select * into v_creator from public.profiles where id = v_bp.creator_id for update; select * into v_buyer from public.profiles where id = v_uid for update; end if;
  if v_buyer.id is null then raise exception 'Profile not found'; end if;
  if v_buyer.gems < v_bp.price_gems then raise exception 'Not enough Astral Gems'; end if;
  v_creator_share := floor(v_bp.price_gems * 0.7)::integer; v_platform_fee := v_bp.price_gems - v_creator_share;
  update public.profiles set gems = gems - v_bp.price_gems where id = v_uid returning * into v_buyer;
  update public.profiles set gems = gems + v_creator_share, creator_credits = creator_credits + v_creator_share where id = v_bp.creator_id returning * into v_creator;
  update public.blueprints set sales_count = sales_count + 1 where id = v_bp.id returning * into v_bp;
  insert into public.blueprint_purchases (blueprint_id, buyer_id, price_paid, creator_share, platform_fee) values (v_bp.id, v_uid, v_bp.price_gems, v_creator_share, v_platform_fee);
  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'gems', -v_bp.price_gems, v_buyer.gems, 'blueprint_buy', v_bp.id::text);
  if v_creator_share > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_bp.creator_id, 'gems', v_creator_share, v_creator.gems, 'blueprint_sale', v_bp.id::text); end if;
  return jsonb_build_object('ok', true, 'gems', v_buyer.gems, 'creatorShare', v_creator_share, 'platformFee', v_platform_fee, 'blueprint', to_jsonb(v_bp) || jsonb_build_object('creator_username', v_creator.username));
end; $$;
revoke all on function public.purchase_blueprint(uuid) from public, anon;
grant execute on function public.purchase_blueprint(uuid) to authenticated;

drop function if exists public.list_blueprint_catalog(integer, integer);
create or replace function public.list_blueprint_catalog() returns setof jsonb
language sql stable security definer set search_path = public as $$
  with catalog as (
    select b.*, u.username, (b.creator_id=auth.uid() or exists (
      select 1 from public.blueprint_purchases p where p.blueprint_id=b.id and p.buyer_id=auth.uid()
    )) is_owned from public.blueprints b join public.profiles u on u.id=b.creator_id
  )
  select (to_jsonb(c) - 'snapshot' - 'username' - 'is_owned') || jsonb_build_object(
    'creator_username',username,'owned',coalesce(is_owned,false),'snapshot',case when is_owned then snapshot end,
    'building_count',jsonb_array_length(coalesce(snapshot->'buildings','[]')),
    'decoration_count',jsonb_array_length(coalesce(snapshot->'decorations','[]')))
  from catalog c where is_published or is_owned order by is_owned desc nulls last,sales_count desc,id
$$;
revoke all on function public.list_blueprint_catalog() from public;
grant execute on function public.list_blueprint_catalog() to authenticated, anon;

drop policy if exists "Admins view all blueprints" on public.blueprints;
drop policy if exists "Admins moderate blueprints" on public.blueprints;
create or replace function public.guard_blueprint_row()
returns trigger language plpgsql set search_path = public as $$
begin
  if not public.is_api_caller() then return new; end if;
  if tg_op = 'INSERT' then new.sales_count := 0; new.created_at := now();
  else new.id := old.id; new.creator_id := old.creator_id; new.sales_count := old.sales_count; new.created_at := old.created_at; end if;
  perform public.validate_world_unlocks(new.creator_id, new.snapshot->'meta'->>'weather', new.snapshot);
  return new;
end; $$;

delete from public.blueprint_purchases where blueprint_id is null or not exists (select 1 from public.profiles p where p.id = buyer_id);
alter table public.blueprint_purchases drop constraint if exists blueprint_purchases_blueprint_id_fkey;
alter table public.blueprint_purchases alter column blueprint_id set not null;
alter table public.blueprint_purchases add constraint blueprint_purchases_blueprint_id_fkey foreign key (blueprint_id) references public.blueprints(id) on delete cascade;
alter table public.blueprint_purchases drop constraint if exists blueprint_purchases_buyer_id_fkey;
alter table public.blueprint_purchases add constraint blueprint_purchases_buyer_id_fkey foreign key (buyer_id) references public.profiles(id) on delete cascade;
alter table public.blueprint_purchases
  drop column if exists purchased_snapshot,
  drop column if exists purchased_title,
  drop column if exists purchased_creator_username;

-- 7. Restore Season Pass
create or replace function public.grant_season_xp(p_user_id uuid, p_xp integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_season_id text;
begin
  if p_user_id is null or coalesce(p_xp, 0) <= 0 then return; end if;
  select id into v_season_id from public.seasons where is_active = true order by starts_at desc limit 1;
  if v_season_id is null then return; end if;
  insert into public.season_progress (season_id, user_id, xp) values (v_season_id, p_user_id, p_xp)
    on conflict (season_id, user_id) do update set xp = public.season_progress.xp + excluded.xp, updated_at = now();
end; $$;
create or replace function public.trg_duel_vote_season_xp()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.grant_season_xp(new.voter_id, 25); return new; end; $$;

create or replace function public.unlock_season_pass(p_season_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_season public.seasons%rowtype; v_prof public.profiles%rowtype; v_prog public.season_progress%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_season from public.seasons where id = p_season_id and is_active = true;
  if v_season.id is null then raise exception 'Active season not found'; end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  insert into public.season_progress (season_id, user_id) values (p_season_id, v_uid) on conflict do nothing;
  select * into v_prog from public.season_progress where season_id = p_season_id and user_id = v_uid for update;
  if v_prog.has_premium then raise exception 'Season Pass already unlocked'; end if;
  if v_prof.gems < v_season.pass_cost_gems then raise exception 'Not enough Astral Gems'; end if;
  update public.profiles set gems = gems - v_season.pass_cost_gems where id = v_uid returning * into v_prof;
  update public.season_progress set has_premium = true, updated_at = now() where season_id = p_season_id and user_id = v_uid;
  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'gems', -v_season.pass_cost_gems, v_prof.gems, 'season_pass', p_season_id);
  return jsonb_build_object('gems', v_prof.gems, 'has_premium', true);
end; $$;

create or replace function public.claim_season_reward(p_season_id text, p_level integer, p_track text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_season public.seasons%rowtype; v_prog public.season_progress%rowtype; v_prof public.profiles%rowtype; v_tier jsonb; v_xp_req integer; v_sd_reward integer := 0; v_ai_reward integer := 0; v_item_key text := null;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_track not in ('free', 'premium') then raise exception 'Invalid reward track'; end if;
  select * into v_season from public.seasons where id = p_season_id;
  if v_season.id is null then raise exception 'Season not found'; end if;
  select elem into v_tier from jsonb_array_elements(v_season.tiers) elem where (elem->>'level')::integer = p_level limit 1;
  if v_tier is null then raise exception 'Season level not found'; end if;
  v_xp_req := coalesce((v_tier->>'xpRequired')::integer, 0);
  select * into v_prof from public.profiles where id = v_uid for update;
  select * into v_prog from public.season_progress where season_id = p_season_id and user_id = v_uid for update;
  if v_prog.user_id is null or v_prog.xp < v_xp_req then raise exception 'Not enough Season XP'; end if;
  if p_track = 'free' then
    if p_level = any(v_prog.claimed_free_levels) then raise exception 'Reward already claimed'; end if;
    v_sd_reward := coalesce((v_tier->>'freeRewardStardust')::integer, 0);
    update public.season_progress set claimed_free_levels = array_append(claimed_free_levels, p_level), updated_at = now() where season_id = p_season_id and user_id = v_uid;
  else
    if not v_prog.has_premium then raise exception 'Premium Season Pass required'; end if;
    if p_level = any(v_prog.claimed_premium_levels) then raise exception 'Reward already claimed'; end if;
    v_sd_reward := coalesce((v_tier->>'premiumRewardStardust')::integer, 0);
    v_ai_reward := coalesce((v_tier->>'premiumRewardAiCredits')::integer, 0);
    v_item_key := nullif(trim(coalesce(v_tier->>'premiumRewardItemKey', '')), '');
    update public.season_progress set claimed_premium_levels = array_append(claimed_premium_levels, p_level), updated_at = now() where season_id = p_season_id and user_id = v_uid;
  end if;
  update public.profiles set stardust = stardust + v_sd_reward, ai_credits = ai_credits + v_ai_reward,
    unlocked_items = case when v_item_key is not null and not (v_item_key = any(unlocked_items)) then array_append(unlocked_items, v_item_key) else unlocked_items end
    where id = v_uid returning * into v_prof;
  if v_sd_reward > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'stardust', v_sd_reward, v_prof.stardust, 'season_reward', format('%s:%s:%s', p_season_id, p_track, p_level)); end if;
  if v_ai_reward > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'ai_credits', v_ai_reward, v_prof.ai_credits, 'season_reward', format('%s:%s:%s', p_season_id, p_track, p_level)); end if;
  return jsonb_build_object('ok', true, 'stardust', v_prof.stardust, 'unlocked_items', v_prof.unlocked_items, 'ai_credits', v_prof.ai_credits);
end; $$;

-- 6. Restore challenge_entries policy, duel & finalize
drop policy if exists "Challenge entries for public worlds are readable" on public.challenge_entries;
create policy "Challenge entries are publicly readable" on public.challenge_entries for select using (true);

-- 5. Restore guest_lanterns & release_premium_lantern (008 version without creator_stardust_earned / account_frozen)
drop policy if exists "Admins can moderate guest lanterns" on public.guest_lanterns;
alter table public.guest_lanterns drop constraint if exists guest_lanterns_orbit_bounds;
create or replace function public.guard_guest_lantern_rate()
returns trigger language plpgsql set search_path = public as $$
declare v_recent integer;
begin
  if not public.is_api_caller() then return new; end if;
  new.tier := 'standard'; new.gems_spent := 0; new.creator_reward_stardust := 0;
  select count(*) into v_recent from public.guest_lanterns where world_id = new.world_id and created_at > now() - interval '1 minute';
  if v_recent >= 8 then raise exception 'Too many lanterns released recently — please wait a moment'; end if;
  return new;
end; $$;

create or replace function public.release_premium_lantern(p_world_id uuid, p_author_name text, p_message text, p_color text, p_tier text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_name text := trim(coalesce(p_author_name, '')); v_msg text := trim(coalesce(p_message, '')); v_color text := left(coalesce(nullif(trim(p_color), ''), 'gold'), 24); v_cost integer; v_creator_reward integer; v_world public.worlds%rowtype; v_sender public.profiles%rowtype; v_owner public.profiles%rowtype; v_lantern public.guest_lanterns%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 32 then raise exception 'Invalid author name'; end if;
  if char_length(v_msg) < 1 or char_length(v_msg) > 140 then raise exception 'Invalid lantern message'; end if;
  if p_tier = 'golden' then v_cost := 15; v_creator_reward := 35; elsif p_tier = 'fireworks' then v_cost := 35; v_creator_reward := 85; elsif p_tier = 'dragon' then v_cost := 70; v_creator_reward := 180; else raise exception 'Unknown premium lantern tier'; end if;
  select * into v_world from public.worlds where id = p_world_id and is_public = true;
  if v_world.id is null then raise exception 'Public world not found'; end if;
  if v_uid < v_world.owner_id then select * into v_sender from public.profiles where id = v_uid for update; select * into v_owner from public.profiles where id = v_world.owner_id for update;
  elsif v_uid > v_world.owner_id then select * into v_owner from public.profiles where id = v_world.owner_id for update; select * into v_sender from public.profiles where id = v_uid for update;
  else select * into v_sender from public.profiles where id = v_uid for update; v_creator_reward := 0; end if;
  if v_sender.id is null then raise exception 'Profile not found'; end if;
  if v_sender.gems < v_cost then raise exception 'Not enough Astral Gems'; end if;
  update public.profiles set gems = gems - v_cost where id = v_uid returning * into v_sender;
  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata) values (v_uid, 'gems', -v_cost, v_sender.gems, 'premium_lantern', p_world_id::text, jsonb_build_object('tier', p_tier));
  if v_creator_reward > 0 and v_owner.id is not null then
    update public.profiles set stardust = stardust + v_creator_reward, creator_credits = creator_credits + v_creator_reward where id = v_owner.id returning * into v_owner;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata) values (v_owner.id, 'stardust', v_creator_reward, v_owner.stardust, 'lantern_tip_received', p_world_id::text, jsonb_build_object('tier', p_tier, 'from', v_uid));
  end if;
  insert into public.guest_lanterns (world_id, author_name, author_user_id, message, color, tier, gems_spent, creator_reward_stardust, orbit_angle, orbit_height)
    values (p_world_id, v_name, v_uid, v_msg, v_color, p_tier, v_cost, v_creator_reward, random() * 6.283185, 6.2 + random() * 4.5) returning * into v_lantern;
  return to_jsonb(v_lantern) || jsonb_build_object('senderGemsAfter', v_sender.gems);
end; $$;

-- 4. Restore worlds constraint & triggers & 007 functions (without account_frozen / promo_attempts)
create or replace function public.purchase_utility_pack(p_pack_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_pack public.utility_packs%rowtype; v_prof public.profiles%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_pack from public.utility_packs where pack_key = p_pack_key;
  if v_pack.pack_key is null then raise exception 'Unknown utility pack'; end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if v_prof.gems < v_pack.cost_gems then raise exception 'Not enough Astral Gems'; end if;
  if v_pack.grants_world_slots > 0 and v_prof.max_world_slots + v_pack.grants_world_slots > 20 then raise exception 'Maximum world slot limit reached (20)'; end if;
  update public.profiles set gems = gems - v_pack.cost_gems, ai_credits = ai_credits + v_pack.grants_ai_credits, max_world_slots = max_world_slots + v_pack.grants_world_slots where id = v_uid returning * into v_prof;
  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'gems', -v_pack.cost_gems, v_prof.gems, 'utility_pack', p_pack_key);
  if v_pack.grants_ai_credits > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'ai_credits', v_pack.grants_ai_credits, v_prof.ai_credits, 'utility_pack', p_pack_key); end if;
  return jsonb_build_object('gems', v_prof.gems, 'ai_credits', v_prof.ai_credits, 'max_world_slots', v_prof.max_world_slots);
end; $$;

create or replace function public.unlock_cosmetic(p_item_key text, p_cost integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_prof public.profiles%rowtype; v_cost integer; v_currency text;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select cost, currency into v_cost, v_currency from public.cosmetic_prices where item_key = p_item_key;
  if v_cost is null then raise exception 'Unknown item'; end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if p_item_key = any(v_prof.unlocked_items) then raise exception 'Already unlocked'; end if;
  if v_currency = 'gems' then
    if v_prof.gems < v_cost then raise exception 'Not enough Astral Gems'; end if;
    update public.profiles set gems = gems - v_cost, unlocked_items = array_append(unlocked_items, p_item_key) where id = v_uid returning * into v_prof;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'gems', -v_cost, v_prof.gems, 'unlock_cosmetic', p_item_key);
  else
    if v_prof.stardust < v_cost then raise exception 'Not enough Stardust'; end if;
    update public.profiles set stardust = stardust - v_cost, unlocked_items = array_append(unlocked_items, p_item_key) where id = v_uid returning * into v_prof;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'stardust', -v_cost, v_prof.stardust, 'unlock_cosmetic', p_item_key);
  end if;
  return jsonb_build_object('stardust', v_prof.stardust, 'gems', v_prof.gems, 'unlocked_items', v_prof.unlocked_items);
end; $$;

create or replace function public.redeem_promo_code(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_clean text := upper(trim(coalesce(p_code, ''))); v_row public.redeem_codes%rowtype; v_prof public.profiles%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_clean = '' then raise exception 'Invalid promo code'; end if;
  select * into v_row from public.redeem_codes where code = v_clean for update;
  if v_row.code is null or not v_row.is_active then raise exception 'Promo code not found or inactive'; end if;
  if v_row.expires_at is not null and v_row.expires_at < now() then raise exception 'Promo code has expired'; end if;
  if v_row.used_count >= v_row.max_uses then raise exception 'Promo code usage limit reached'; end if;
  if exists (select 1 from public.redeem_claims where code = v_clean and user_id = v_uid) then raise exception 'Promo code already redeemed'; end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  insert into public.redeem_claims (code, user_id) values (v_clean, v_uid);
  update public.redeem_codes set used_count = used_count + 1 where code = v_clean;
  update public.profiles set gems = gems + v_row.gems_reward, stardust = stardust + v_row.stardust_reward, ai_credits = ai_credits + v_row.ai_credits_reward where id = v_uid returning * into v_prof;
  if v_row.gems_reward > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'gems', v_row.gems_reward, v_prof.gems, 'promo_code', v_clean); end if;
  if v_row.stardust_reward > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'stardust', v_row.stardust_reward, v_prof.stardust, 'promo_code', v_clean); end if;
  if v_row.ai_credits_reward > 0 then insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id) values (v_uid, 'ai_credits', v_row.ai_credits_reward, v_prof.ai_credits, 'promo_code', v_clean); end if;
  return jsonb_build_object('gemsAwarded', v_row.gems_reward, 'stardustAwarded', v_row.stardust_reward, 'aiCreditsAwarded', v_row.ai_credits_reward, 'message', format('Redeemed %s', v_clean));
end; $$;

alter table public.worlds drop constraint if exists worlds_payload_size;
alter table public.worlds add constraint worlds_payload_size check (
  octet_length(snapshot::text) <= 524288 and octet_length(action_log::text) <= 524288 and coalesce(octet_length(thumbnail_data_url), 0) <= 262144
) not valid;
create or replace function public.touch_world_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

create or replace function public.guard_world_columns()
returns trigger language plpgsql set search_path = public as $$
declare v_slots integer; v_owned integer;
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.elo_rating := 1200; new.crown_rank := null; new.visit_count := 0; new.is_featured_event := false;
      perform public.validate_world_unlocks(new.owner_id, new.weather, new.snapshot);
      select coalesce(max_world_slots, 2) into v_slots from public.profiles where id = new.owner_id for update;
      select count(*) into v_owned from public.worlds where owner_id = new.owner_id;
      if v_owned >= coalesce(v_slots, 2) then raise exception 'World slot limit reached (% slots)', coalesce(v_slots, 2); end if;
    else
      new.id := old.id; new.owner_id := old.owner_id; new.elo_rating := old.elo_rating;
      new.crown_rank := old.crown_rank; new.visit_count := old.visit_count; new.created_at := old.created_at;
      if old.owner_id is distinct from auth.uid() then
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
end; $$;

-- 3. Drop promo_attempts
drop table if exists public.promo_attempts;

-- 2. Restore topup functions & constraints
drop function if exists public.credit_topup_order(uuid, text, text, integer, text);
create or replace function public.credit_topup_order(p_order_id uuid, p_provider_event_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.topup_orders%rowtype; v_prof public.profiles%rowtype; v_total_gems integer; v_first_bonus integer := 0;
begin
  if current_user in ('anon', 'authenticated') then raise exception 'Service role required'; end if;
  select * into v_order from public.topup_orders where id = p_order_id for update;
  if v_order.id is null then raise exception 'Top-up order not found'; end if;
  if v_order.status in ('paid','refunded') then
    select * into v_prof from public.profiles where id = v_order.user_id;
    return jsonb_build_object('ok', true, 'idempotent', true, 'gemsCredited', 0, 'newGemsBalance', coalesce(v_prof.gems, 0));
  end if;
  if v_order.status <> 'pending' then raise exception 'Order is not payable (status=%)', v_order.status; end if;
  select * into v_prof from public.profiles where id = v_order.user_id for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if not v_prof.first_topup_claimed then v_first_bonus := v_order.first_bonus_expected; end if;
  v_total_gems := v_order.gems_expected + v_first_bonus;
  update public.profiles set gems = gems + v_total_gems, first_topup_claimed = true where id = v_order.user_id returning * into v_prof;
  update public.topup_orders set status = 'paid', gems_credited = v_total_gems, provider_event_id = coalesce(nullif(trim(p_provider_event_id), ''), provider_event_id), paid_at = now() where id = v_order.id;
  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata) values (v_order.user_id, 'gems', v_total_gems, v_prof.gems, 'topup_paid', v_order.id::text, jsonb_build_object('packageId', v_order.package_id, 'firstTopUpBonus', v_first_bonus, 'eventId', p_provider_event_id));
  return jsonb_build_object('ok', true, 'idempotent', false, 'gemsCredited', v_total_gems, 'firstTopUpBonus', v_first_bonus, 'newGemsBalance', v_prof.gems);
end; $$;
revoke all on function public.credit_topup_order(uuid, text) from public, anon, authenticated;
grant execute on function public.credit_topup_order(uuid, text) to service_role;

create or replace function public.reconcile_topup_reversal(p_order_id uuid, p_event_id text, p_amount_satang integer, p_dispute_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.topup_orders%rowtype; loss bigint; target integer; deduction integer; balance integer;
begin
  select * into strict o from public.topup_orders where id=p_order_id for update;
  if o.status not in ('paid','refunded') then raise exception 'Order has not settled'; end if;
  if p_amount_satang is null or p_amount_satang < 0 or p_amount_satang > o.amount_thb_satang then raise exception 'Invalid reversal amount'; end if;
  if p_dispute_id is null then o.refunded_satang := greatest(o.refunded_satang,p_amount_satang);
  else insert into public.topup_lost_disputes values(p_dispute_id,o.id,p_amount_satang) on conflict do nothing; end if;
  select least(o.amount_thb_satang, o.refunded_satang + coalesce(sum(amount_satang),0)) into loss from public.topup_lost_disputes where order_id=o.id;
  target := floor(o.gems_credited::numeric * loss / o.amount_thb_satang);
  select gems into strict balance from public.profiles where id=o.user_id for update;
  deduction := least(balance, greatest(0,target-o.reversal_target_gems));
  if deduction > 0 then
    update public.profiles set gems=gems-deduction where id=o.user_id returning gems into balance;
    insert into public.wallet_ledger(user_id,currency,delta,balance_after,reason,ref_id,metadata) values(o.user_id,'gems',-deduction,balance,'topup_refund',o.id::text,jsonb_build_object('eventId',p_event_id));
  end if;
  update public.topup_orders set refunded_satang=o.refunded_satang, reversal_target_gems=target, status=case when loss=amount_thb_satang then 'refunded' else 'paid' end where id=o.id;
  return jsonb_build_object('ok',true,'gemsDeducted',deduction,'newGemsBalance',balance,'idempotent',target=o.reversal_target_gems);
end; $$;
revoke all on function public.reconcile_topup_reversal(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.reconcile_topup_reversal(uuid, text, integer, text) to service_role;

create or replace function public.refund_topup_order(p_order_id uuid, p_provider_event_id text) returns jsonb
language sql security definer set search_path = public as $$
  select public.reconcile_topup_reversal(id,p_provider_event_id,amount_thb_satang) from public.topup_orders where id=p_order_id
$$;
revoke all on function public.refund_topup_order(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_topup_order(uuid, text) to service_role;

alter table public.topup_orders drop constraint if exists topup_orders_nonneg_fields;
alter table public.topup_orders drop column if exists gems_reversed_actual;

-- 1. Restore profiles privileges, FKs & columns
drop function if exists public.get_my_profile();
drop function if exists public.get_owner_world_slots(uuid);
drop function if exists public.is_account_deleted(uuid);
grant select on public.profiles to anon, authenticated;

drop policy if exists "Only admins can insert challenges" on public.challenges;
create policy "Only admins can insert challenges"
  on public.challenges for insert
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));

drop policy if exists "Only admins can update challenges" on public.challenges;
create policy "Only admins can update challenges"
  on public.challenges for update
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));

create or replace function public.guard_profile_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.stardust := 120; new.gems := 0; new.ai_credits := 0; new.max_world_slots := 2;
      new.first_topup_claimed := false; new.creator_credits := 0; new.unlocked_items := '{}'::text[];
      new.badges := '{}'::text[]; new.is_admin := false;
    else
      new.id := old.id; new.stardust := old.stardust; new.gems := old.gems; new.ai_credits := old.ai_credits;
      new.max_world_slots := old.max_world_slots; new.first_topup_claimed := old.first_topup_claimed;
      new.creator_credits := old.creator_credits; new.unlocked_items := old.unlocked_items;
      new.badges := old.badges; new.is_admin := old.is_admin; new.created_at := old.created_at;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.delete_my_account_data()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_worlds integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select count(*) into v_worlds from public.worlds where owner_id = v_uid;
  delete from public.guest_lanterns where author_user_id = v_uid;
  delete from public.profiles where id = v_uid;
  return jsonb_build_object('deleted', true, 'worldsRemoved', v_worlds);
end; $$;

delete from public.wallet_ledger where user_id is null or not exists (select 1 from public.profiles p where p.id = user_id);
alter table public.wallet_ledger drop constraint if exists wallet_ledger_user_id_fkey;
alter table public.wallet_ledger alter column user_id set not null;
alter table public.wallet_ledger add constraint wallet_ledger_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

delete from public.topup_orders where user_id is null or not exists (select 1 from public.profiles p where p.id = user_id);
alter table public.topup_orders drop constraint if exists topup_orders_user_id_fkey;
alter table public.topup_orders alter column user_id set not null;
alter table public.topup_orders add constraint topup_orders_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

delete from public.redeem_claims where not exists (select 1 from public.profiles p where p.id = user_id);
alter table public.redeem_claims drop constraint if exists redeem_claims_user_id_fkey;
alter table public.redeem_claims add constraint redeem_claims_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;
delete from public.magic_wand_usage where not exists (select 1 from public.profiles p where p.id = user_id);
alter table public.magic_wand_usage drop constraint if exists magic_wand_usage_user_id_fkey;
alter table public.magic_wand_usage add constraint magic_wand_usage_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;
delete from public.duel_votes where not exists (select 1 from public.profiles p where p.id = voter_id);
alter table public.duel_votes drop constraint if exists duel_votes_voter_id_fkey;
alter table public.duel_votes add constraint duel_votes_voter_id_fkey foreign key (voter_id) references public.profiles(id) on delete cascade;
delete from public.blitz_rewards where not exists (select 1 from public.profiles p where p.id = user_id);
alter table public.blitz_rewards drop constraint if exists blitz_rewards_user_id_fkey;
alter table public.blitz_rewards add constraint blitz_rewards_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

alter table public.profiles
  drop column if exists gem_debt,
  drop column if exists account_frozen,
  drop column if exists creator_stardust_earned;

drop table if exists public.deleted_accounts;

commit;
