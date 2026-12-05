-- =====================================================================
--  Castle Above Clouds · 005 Security hardening part 2
--
--  Closes remaining server-side integrity & pre-monetization gaps:
--    - CAC-020: Enforce Stardust Shop cosmetic unlocks on public.worlds
--               (weather, decorations, building roofs, and trigger SQL)
--    - CAC-021: Enforce Weekly Build-Off budget caps server-side and
--               freeze submitted_snapshot on public.challenge_entries
--    - CAC-029: Per-user Magic Wand AI rate limiting + server-side
--               unlocked_items lookup via consume_magic_wand_quota()
--    - CAC-039: Atomic Sky Guild creation via create_sky_guild() RPC
--
--  Non-destructive, idempotent, and API-compatible with existing clients.
--  Rollback: supabase/rollback/005_security_hardening_part2_down.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. CAC-020: Validate locked cosmetics against profiles.unlocked_items
-- ---------------------------------------------------------------------
create or replace function public.validate_world_unlocks(
  p_owner_id uuid,
  p_weather text,
  p_snapshot jsonb
) returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_unlocked text[];
  v_snap_weather text;
  v_item text;
  v_locked_key text;
  v_trigger_sql text;
  v_match text[];
  v_lit_norm text;
begin
  select coalesce(unlocked_items, '{}'::text[])
    into v_unlocked
    from public.profiles
    where id = p_owner_id;

  v_unlocked := coalesce(v_unlocked, '{}'::text[]);

  -- Column weather
  if p_weather is not null then
    v_locked_key := 'weather:' || lower(trim(p_weather));
    if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key)
       and not (v_locked_key = any(v_unlocked)) then
      raise exception 'Locked cosmetic item: %', v_locked_key;
    end if;
  end if;

  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    return;
  end if;

  -- Snapshot meta.weather (must not bypass column weather check)
  v_snap_weather := p_snapshot->'meta'->>'weather';
  if v_snap_weather is not null then
    v_locked_key := 'weather:' || lower(trim(v_snap_weather));
    if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key)
       and not (v_locked_key = any(v_unlocked)) then
      raise exception 'Locked cosmetic item: %', v_locked_key;
    end if;
  end if;

  -- Snapshot decorations[].kind
  if jsonb_typeof(p_snapshot->'decorations') = 'array' then
    for v_item in
      select distinct lower(trim(elem->>'kind'))
      from jsonb_array_elements(p_snapshot->'decorations') as elem
      where elem ? 'kind' and elem->>'kind' is not null
    loop
      v_locked_key := 'decor:' || v_item;
      if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key)
         and not (v_locked_key = any(v_unlocked)) then
        raise exception 'Locked cosmetic item: %', v_locked_key;
      end if;
    end loop;
  end if;

  -- Snapshot buildings[].roof_color
  if jsonb_typeof(p_snapshot->'buildings') = 'array' then
    for v_item in
      select distinct lower(trim(elem->>'roof_color'))
      from jsonb_array_elements(p_snapshot->'buildings') as elem
      where elem ? 'roof_color' and elem->>'roof_color' is not null
    loop
      v_locked_key := 'roof:' || v_item;
      if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key)
         and not (v_locked_key = any(v_unlocked)) then
        raise exception 'Locked cosmetic item: %', v_locked_key;
      end if;
    end loop;
  end if;

  -- Snapshot triggers[].sql_action: reject single-quoted SQL literals naming locked cosmetics
  if jsonb_typeof(p_snapshot->'triggers') = 'array' then
    for v_trigger_sql in
      select elem->>'sql_action'
      from jsonb_array_elements(p_snapshot->'triggers') as elem
      where elem ? 'sql_action' and elem->>'sql_action' is not null
    loop
      for v_match in
        select regexp_matches(v_trigger_sql, '''((?:''''|[^''])*)''', 'g')
      loop
        v_lit_norm := lower(trim(replace(v_match[1], '''''', '''')));
        select cp.item_key into v_locked_key
          from public.cosmetic_prices cp
          where lower(cp.item_key) = v_lit_norm
             or lower(split_part(cp.item_key, ':', 2)) = v_lit_norm
          limit 1;
        if v_locked_key is not null and not (v_locked_key = any(v_unlocked)) then
          raise exception 'Locked cosmetic item: %', v_locked_key;
        end if;
      end loop;
    end loop;
  end if;
end;
$$;

-- Upgrade guard_world_columns to enforce cosmetic unlocks on owner writes
-- (Admin visibility-only moderation does not re-check the owner's snapshot.)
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
      perform public.validate_world_unlocks(new.owner_id, new.weather, new.snapshot);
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
      else
        perform public.validate_world_unlocks(old.owner_id, new.weather, new.snapshot);
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. CAC-021: Frozen contest submission snapshot + server-side budget check
-- ---------------------------------------------------------------------
alter table public.challenge_entries
  add column if not exists submitted_snapshot jsonb,
  add column if not exists submitted_weather text,
  add column if not exists submitted_stats jsonb;

create or replace function public.guard_challenge_entry()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_budget jsonb;
  v_world public.worlds%rowtype;
  v_islands integer;
  v_buildings integer;
  v_decorations integer;
  v_lanterns integer;
  v_max_islands integer;
  v_max_buildings integer;
  v_max_decorations integer;
  v_max_lanterns integer;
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

  select c.status, c.budget into v_status, v_budget
    from public.challenges c where c.id = new.challenge_id;
  if v_status is distinct from 'active' then
    raise exception 'This contest is not accepting entries';
  end if;

  select * into v_world from public.worlds w where w.id = new.world_id;
  if v_world.id is null or v_world.owner_id is distinct from auth.uid() then
    raise exception 'You can only enter your own world';
  end if;
  if not coalesce(v_world.is_public, false) then
    raise exception 'World must be public to enter a contest';
  end if;

  -- Re-verify cosmetics in case an older world bypassed client checks
  perform public.validate_world_unlocks(v_world.owner_id, v_world.weather, v_world.snapshot);

  -- Count actual entities directly from the world snapshot
  v_islands := case
    when jsonb_typeof(v_world.snapshot->'islands') = 'array' then jsonb_array_length(v_world.snapshot->'islands')
    else 0
  end;
  v_buildings := case
    when jsonb_typeof(v_world.snapshot->'buildings') = 'array' then jsonb_array_length(v_world.snapshot->'buildings')
    else 0
  end;
  v_decorations := case
    when jsonb_typeof(v_world.snapshot->'decorations') = 'array' then jsonb_array_length(v_world.snapshot->'decorations')
    else 0
  end;
  v_lanterns := case
    when jsonb_typeof(v_world.snapshot->'lanterns') = 'array' then jsonb_array_length(v_world.snapshot->'lanterns')
    else 0
  end;

  v_max_islands := coalesce((v_budget->>'maxIslands')::integer, 3);
  v_max_buildings := coalesce((v_budget->>'maxBuildings')::integer, 15);
  v_max_decorations := coalesce((v_budget->>'maxDecorations')::integer, 25);
  v_max_lanterns := coalesce((v_budget->>'maxLanterns')::integer, 15);

  if v_islands < 1 then
    raise exception 'World exceeds contest budget: at least 1 island required';
  end if;
  if v_buildings < 1 then
    raise exception 'World exceeds contest budget: at least 1 building required';
  end if;
  if v_islands > v_max_islands
     or v_buildings > v_max_buildings
     or v_decorations > v_max_decorations
     or v_lanterns > v_max_lanterns then
    raise exception 'World exceeds contest budget';
  end if;

  -- Freeze submitted state on entry so post-submission edits cannot cheat budget caps
  new.submitted_snapshot := v_world.snapshot;
  new.submitted_weather := v_world.weather;
  new.submitted_stats := jsonb_build_object(
    'islands', v_islands,
    'buildings', v_buildings,
    'decorations', v_decorations,
    'lanterns', v_lanterns
  );

  if tg_op = 'INSERT' then
    new.elo_rating := coalesce(v_world.elo_rating, 1200);
    new.wins := 0;
    new.losses := 0;
    new.matches := 0;
    new.submitted_at := now();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. CAC-039: Atomic Sky Guild creation (no orphan guild on member error)
-- ---------------------------------------------------------------------
create or replace function public.create_sky_guild(
  p_slug text,
  p_name text,
  p_emblem text default '✦',
  p_crest_color text default '#7be8ff',
  p_world_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := trim(coalesce(p_name, ''));
  v_slug text := lower(trim(coalesce(p_slug, '')));
  v_emblem text := left(coalesce(nullif(trim(p_emblem), ''), '✦'), 8);
  v_crest text := coalesce(nullif(trim(p_crest_color), ''), '#7be8ff');
  v_guild public.sky_guilds%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'Guild name must be between 2 and 40 characters';
  end if;
  if v_slug !~ '^[a-z0-9-]{3,48}$' then
    raise exception 'Invalid guild slug';
  end if;
  if v_crest !~ '^#[0-9a-fA-F]{6}$' then
    v_crest := '#7be8ff';
  end if;
  if p_world_id is null or not exists (
    select 1 from public.worlds w where w.id = p_world_id and w.owner_id = v_uid
  ) then
    raise exception 'You can only found a guild with your own world';
  end if;

  insert into public.sky_guilds (slug, name, emblem, crest_color, owner_id)
    values (v_slug, v_name, v_emblem, v_crest, v_uid)
    returning * into v_guild;

  insert into public.sky_guild_members (guild_id, world_id, user_id, role)
    values (v_guild.id, p_world_id, v_uid, 'leader');

  return jsonb_build_object(
    'id', v_guild.id,
    'slug', v_guild.slug,
    'name', v_guild.name,
    'emblem', v_guild.emblem,
    'crest_color', v_guild.crest_color,
    'owner_id', v_guild.owner_id,
    'created_at', v_guild.created_at
  );
end;
$$;

revoke execute on function public.create_sky_guild(text, text, text, text, uuid) from public, anon;
grant execute on function public.create_sky_guild(text, text, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4. CAC-029: Magic Wand AI per-user rate limit & authoritative unlocks
-- ---------------------------------------------------------------------
create table if not exists public.magic_wand_usage (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_magic_wand_usage_user
  on public.magic_wand_usage(user_id, created_at desc);

alter table public.magic_wand_usage enable row level security;
drop policy if exists "Players view own magic wand usage" on public.magic_wand_usage;
create policy "Players view own magic wand usage"
  on public.magic_wand_usage for select using (auth.uid() = user_id);
revoke insert, update, delete on public.magic_wand_usage from anon, authenticated;

-- Server-managed limits (5 requests/min, 30 requests/day) with no client-supplied cap.
-- Called by supabase/functions/magic-wand using the authenticated user's JWT.
create or replace function public.consume_magic_wand_quota()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_unlocked text[];
  v_min_cap constant integer := 5;
  v_day_cap constant integer := 30;
  v_last_minute integer;
  v_today integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select coalesce(unlocked_items, '{}'::text[]) into v_unlocked
    from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'Profile not found';
  end if;

  select count(*) into v_last_minute
    from public.magic_wand_usage
    where user_id = v_uid and created_at > now() - interval '1 minute';
  if v_last_minute >= v_min_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'rate_limited_minute',
      'unlocked_items', v_unlocked,
      'limit_per_minute', v_min_cap,
      'limit_per_day', v_day_cap
    );
  end if;

  select count(*) into v_today
    from public.magic_wand_usage
    where user_id = v_uid and created_at >= date_trunc('day', now());
  if v_today >= v_day_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'rate_limited_day',
      'unlocked_items', v_unlocked,
      'used_today', v_today,
      'limit_per_day', v_day_cap
    );
  end if;

  insert into public.magic_wand_usage (user_id) values (v_uid);

  return jsonb_build_object(
    'allowed', true,
    'unlocked_items', v_unlocked,
    'used_today', v_today + 1,
    'remaining_today', greatest(0, v_day_cap - (v_today + 1)),
    'limit_per_day', v_day_cap
  );
end;
$$;

revoke execute on function public.consume_magic_wand_quota() from public, anon;
grant execute on function public.consume_magic_wand_quota() to authenticated;
