-- =====================================================================
--  Rollback for migrations/007_wallet_and_topup.sql
-- =====================================================================
begin;

drop function if exists public.redeem_promo_code(text);
drop table if exists public.redeem_claims;
drop table if exists public.redeem_codes;

drop function if exists public.purchase_utility_pack(text);
drop table if exists public.utility_packs;

drop function if exists public.refund_topup_order(uuid, text);
drop function if exists public.credit_topup_order(uuid, text);
drop table if exists public.topup_orders;
drop table if exists public.topup_packages;
drop table if exists public.wallet_ledger;

delete from public.cosmetic_prices where item_key in (
  'biome:crystal', 'biome:sakura', 'biome:obsidian', 'biome:glacier',
  'decor:sky_phoenix', 'decor:astral_whale', 'decor:star_orrery'
);
alter table public.cosmetic_prices drop column if exists currency;

-- Restore 004/005 unlock_cosmetic & guard_profile_columns & guard_world_columns & consume_magic_wand_quota
create or replace function public.guard_profile_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.stardust := 120; new.unlocked_items := '{}'::text[]; new.badges := '{}'::text[]; new.is_admin := false;
    else
      new.id := old.id; new.stardust := old.stardust; new.unlocked_items := old.unlocked_items;
      new.badges := old.badges; new.is_admin := old.is_admin; new.created_at := old.created_at;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.unlock_cosmetic(p_item_key text, p_cost integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_prof public.profiles%rowtype; v_cost integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select cost into v_cost from public.cosmetic_prices where item_key = p_item_key;
  if v_cost is null then raise exception 'Unknown item'; end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if p_item_key = any(v_prof.unlocked_items) then raise exception 'Already unlocked'; end if;
  if v_prof.stardust < v_cost then raise exception 'Not enough Stardust'; end if;
  update public.profiles set stardust = stardust - v_cost, unlocked_items = array_append(unlocked_items, p_item_key)
    where id = v_uid returning * into v_prof;
  return jsonb_build_object('stardust', v_prof.stardust, 'unlocked_items', v_prof.unlocked_items);
end; $$;

create or replace function public.validate_world_unlocks(
  p_owner_id uuid, p_weather text, p_snapshot jsonb
) returns void language plpgsql stable security definer set search_path = public as $$
declare v_unlocked text[]; v_snap_weather text; v_item text; v_locked_key text; v_trigger_sql text; v_match text[]; v_lit_norm text;
begin
  select coalesce(unlocked_items, '{}'::text[]) into v_unlocked from public.profiles where id = p_owner_id;
  v_unlocked := coalesce(v_unlocked, '{}'::text[]);
  if p_weather is not null then
    v_locked_key := 'weather:' || lower(trim(p_weather));
    if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key) and not (v_locked_key = any(v_unlocked)) then
      raise exception 'Locked cosmetic item: %', v_locked_key;
    end if;
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then return; end if;
  v_snap_weather := p_snapshot->'meta'->>'weather';
  if v_snap_weather is not null then
    v_locked_key := 'weather:' || lower(trim(v_snap_weather));
    if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key) and not (v_locked_key = any(v_unlocked)) then
      raise exception 'Locked cosmetic item: %', v_locked_key;
    end if;
  end if;
  if jsonb_typeof(p_snapshot->'decorations') = 'array' then
    for v_item in select distinct lower(trim(elem->>'kind')) from jsonb_array_elements(p_snapshot->'decorations') as elem where elem ? 'kind' and elem->>'kind' is not null loop
      v_locked_key := 'decor:' || v_item;
      if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key) and not (v_locked_key = any(v_unlocked)) then
        raise exception 'Locked cosmetic item: %', v_locked_key;
      end if;
    end loop;
  end if;
  if jsonb_typeof(p_snapshot->'buildings') = 'array' then
    for v_item in select distinct lower(trim(elem->>'roof_color')) from jsonb_array_elements(p_snapshot->'buildings') as elem where elem ? 'roof_color' and elem->>'roof_color' is not null loop
      v_locked_key := 'roof:' || v_item;
      if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key) and not (v_locked_key = any(v_unlocked)) then
        raise exception 'Locked cosmetic item: %', v_locked_key;
      end if;
    end loop;
  end if;
  if jsonb_typeof(p_snapshot->'triggers') = 'array' then
    for v_trigger_sql in select elem->>'sql_action' from jsonb_array_elements(p_snapshot->'triggers') as elem where elem ? 'sql_action' and elem->>'sql_action' is not null loop
      for v_match in select regexp_matches(v_trigger_sql, '''((?:''''|[^''])*)''', 'g') loop
        v_lit_norm := lower(trim(replace(v_match[1], '''''', '''')));
        select cp.item_key into v_locked_key from public.cosmetic_prices cp where lower(cp.item_key) = v_lit_norm or lower(split_part(cp.item_key, ':', 2)) = v_lit_norm limit 1;
        if v_locked_key is not null and not (v_locked_key = any(v_unlocked)) then raise exception 'Locked cosmetic item: %', v_locked_key; end if;
      end loop;
    end loop;
  end if;
end; $$;

create or replace function public.guard_world_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.elo_rating := 1200; new.crown_rank := null; new.visit_count := 0;
      perform public.validate_world_unlocks(new.owner_id, new.weather, new.snapshot);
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
        perform public.validate_world_unlocks(old.owner_id, new.weather, new.snapshot);
      end if;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.consume_magic_wand_quota()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_unlocked text[];
  v_min_cap constant integer := 5; v_day_cap constant integer := 30;
  v_last_minute integer; v_today integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select coalesce(unlocked_items, '{}'::text[]) into v_unlocked from public.profiles where id = v_uid for update;
  if not found then raise exception 'Profile not found'; end if;
  select count(*) into v_last_minute from public.magic_wand_usage where user_id = v_uid and created_at > now() - interval '1 minute';
  if v_last_minute >= v_min_cap then
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited_minute', 'unlocked_items', v_unlocked, 'limit_per_minute', v_min_cap, 'limit_per_day', v_day_cap);
  end if;
  select count(*) into v_today from public.magic_wand_usage where user_id = v_uid and created_at >= date_trunc('day', now());
  if v_today >= v_day_cap then
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited_day', 'unlocked_items', v_unlocked, 'used_today', v_today, 'limit_per_day', v_day_cap);
  end if;
  insert into public.magic_wand_usage (user_id) values (v_uid);
  return jsonb_build_object('allowed', true, 'unlocked_items', v_unlocked, 'used_today', v_today + 1, 'remaining_today', greatest(0, v_day_cap - (v_today + 1)), 'limit_per_day', v_day_cap);
end; $$;

alter table public.profiles
  drop column if exists gems,
  drop column if exists ai_credits,
  drop column if exists max_world_slots,
  drop column if exists first_topup_claimed,
  drop column if exists creator_credits;

commit;
