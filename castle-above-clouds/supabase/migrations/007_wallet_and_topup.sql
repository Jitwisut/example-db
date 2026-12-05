-- =====================================================================
--  Castle Above Clouds · 007 Dual-Currency Wallet, Top-Up & AI Credits
--
--  Adds:
--    - Dual currency: profiles.gems (paid) alongside profiles.stardust (free),
--      plus profiles.ai_credits, max_world_slots, first_topup_claimed, creator_credits
--    - Server-authoritative topup_packages, topup_orders, immutable wallet_ledger,
--      utility_packs, redeem_codes & redeem_claims
--    - service_role-only idempotent credit_topup_order() & refund_topup_order() RPCs
--    - Expanded cosmetic_prices (Stardust + Gems, Island Biomes + Mythic 3D props)
--    - AI Magic Wand quota integrated with paid ai_credits
--    - World slot cap enforcement on public.worlds
--
--  Rollback: supabase/rollback/007_wallet_and_topup_down.sql
-- =====================================================================

-- 1. Extend profiles with paid wallet & utility columns (all server-managed)
alter table public.profiles
  add column if not exists gems integer not null default 0 check (gems >= 0),
  add column if not exists ai_credits integer not null default 0 check (ai_credits >= 0),
  add column if not exists max_world_slots integer not null default 2 check (max_world_slots between 1 and 20),
  add column if not exists first_topup_claimed boolean not null default false,
  add column if not exists creator_credits integer not null default 0 check (creator_credits >= 0);

create or replace function public.guard_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.stardust := 120;
      new.gems := 0;
      new.ai_credits := 0;
      new.max_world_slots := 2;
      new.first_topup_claimed := false;
      new.creator_credits := 0;
      new.unlocked_items := '{}'::text[];
      new.badges := '{}'::text[];
      new.is_admin := false;
    else
      new.id := old.id;
      new.stardust := old.stardust;
      new.gems := old.gems;
      new.ai_credits := old.ai_credits;
      new.max_world_slots := old.max_world_slots;
      new.first_topup_claimed := old.first_topup_claimed;
      new.creator_credits := old.creator_credits;
      new.unlocked_items := old.unlocked_items;
      new.badges := old.badges;
      new.is_admin := old.is_admin;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;

-- 2. Immutable Wallet Ledger (append-only audit log for every balance change)
create table if not exists public.wallet_ledger (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  currency text not null check (currency in ('stardust', 'gems', 'ai_credits')),
  delta integer not null,
  balance_after integer not null check (balance_after >= 0),
  reason text not null check (char_length(reason) between 2 and 64),
  ref_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_wallet_ledger_user
  on public.wallet_ledger(user_id, created_at desc);

alter table public.wallet_ledger enable row level security;
drop policy if exists "Players view own wallet ledger" on public.wallet_ledger;
create policy "Players view own wallet ledger"
  on public.wallet_ledger for select using (auth.uid() = user_id);
revoke insert, update, delete on public.wallet_ledger from anon, authenticated;

-- 3. Server-authoritative Top-Up Packages (THB in satang)
create table if not exists public.topup_packages (
  id text primary key,
  label text not null,
  thai_label text not null,
  price_thb_satang integer not null check (price_thb_satang > 0),
  gems_amount integer not null check (gems_amount > 0),
  bonus_gems integer not null default 0 check (bonus_gems >= 0),
  first_topup_bonus_gems integer not null default 0 check (first_topup_bonus_gems >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0
);

insert into public.topup_packages (id, label, thai_label, price_thb_satang, gems_amount, bonus_gems, first_topup_bonus_gems, sort_order) values
  ('gems_starter_39',  'Starlight Pouch',   'ถุงอัญมณีเริ่มต้น',   3900,  45,  0,   15, 1),
  ('gems_popular_99',  'Astral Chest',      'หีบดารายอดนิยม',     9900, 120,  10,  30, 2),
  ('gems_royal_199',   'Crown Vault',       'คลังมงกุฎฟ้า',      19900, 260,  30,  60, 3),
  ('gems_sovereign_499','Celestial Treasury','มหาสมบัติแห่งเมฆา', 49900, 700, 100, 150, 4)
on conflict (id) do update set
  label = excluded.label,
  thai_label = excluded.thai_label,
  price_thb_satang = excluded.price_thb_satang,
  gems_amount = excluded.gems_amount,
  bonus_gems = excluded.bonus_gems,
  first_topup_bonus_gems = excluded.first_topup_bonus_gems,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;

alter table public.topup_packages enable row level security;
drop policy if exists "Top-up packages are publicly readable" on public.topup_packages;
create policy "Top-up packages are publicly readable"
  on public.topup_packages for select using (is_active = true);
revoke insert, update, delete on public.topup_packages from anon, authenticated;

-- 4. Top-Up Orders (written only by checkout/webhook Edge Functions via service_role)
create table if not exists public.topup_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id text not null references public.topup_packages(id),
  provider text not null default 'stripe' check (provider in ('stripe', 'omise', 'local_sim')),
  provider_session_id text unique,
  provider_event_id text unique,
  amount_thb_satang integer not null check (amount_thb_satang > 0),
  gems_expected integer not null check (gems_expected > 0),
  gems_credited integer not null default 0 check (gems_credited >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired', 'refunded')),
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists idx_topup_orders_user
  on public.topup_orders(user_id, created_at desc);

alter table public.topup_orders enable row level security;
drop policy if exists "Players view own topup orders" on public.topup_orders;
create policy "Players view own topup orders"
  on public.topup_orders for select using (auth.uid() = user_id);
revoke insert, update, delete on public.topup_orders from anon, authenticated;

-- 5. service_role-only Webhook Crediting & Refund RPCs (strictly idempotent)
create or replace function public.credit_topup_order(
  p_order_id uuid,
  p_provider_event_id text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.topup_orders%rowtype;
  v_pkg public.topup_packages%rowtype;
  v_prof public.profiles%rowtype;
  v_total_gems integer;
  v_first_bonus integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Service role required';
  end if;

  select * into v_order from public.topup_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Top-up order not found';
  end if;

  -- Idempotency guard: replay of same webhook never double-credits
  if v_order.status = 'paid' then
    select * into v_prof from public.profiles where id = v_order.user_id;
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'gemsCredited', 0,
      'newGemsBalance', coalesce(v_prof.gems, 0)
    );
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Order is not payable (status=%)', v_order.status;
  end if;

  select * into v_pkg from public.topup_packages where id = v_order.package_id;
  select * into v_prof from public.profiles where id = v_order.user_id for update;
  if v_prof.id is null then
    raise exception 'Profile not found';
  end if;

  if not v_prof.first_topup_claimed then
    v_first_bonus := coalesce(v_pkg.first_topup_bonus_gems, 0);
  end if;

  v_total_gems := v_pkg.gems_amount + v_pkg.bonus_gems + v_first_bonus;

  update public.profiles
    set gems = gems + v_total_gems,
        first_topup_claimed = true
    where id = v_order.user_id
    returning * into v_prof;

  update public.topup_orders
    set status = 'paid',
        gems_credited = v_total_gems,
        provider_event_id = coalesce(nullif(trim(p_provider_event_id), ''), provider_event_id),
        paid_at = now()
    where id = v_order.id;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
    values (
      v_order.user_id,
      'gems',
      v_total_gems,
      v_prof.gems,
      'topup_paid',
      v_order.id::text,
      jsonb_build_object('packageId', v_order.package_id, 'firstTopUpBonus', v_first_bonus, 'eventId', p_provider_event_id)
    );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'gemsCredited', v_total_gems,
    'firstTopUpBonus', v_first_bonus,
    'newGemsBalance', v_prof.gems
  );
end;
$$;

revoke execute on function public.credit_topup_order(uuid, text) from public, anon, authenticated;
grant execute on function public.credit_topup_order(uuid, text) to service_role;

create or replace function public.refund_topup_order(
  p_order_id uuid,
  p_provider_event_id text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.topup_orders%rowtype;
  v_prof public.profiles%rowtype;
  v_deduct integer;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Service role required';
  end if;

  select * into v_order from public.topup_orders where id = p_order_id for update;
  if v_order.id is null then raise exception 'Top-up order not found'; end if;
  if v_order.status = 'refunded' then
    return jsonb_build_object('ok', true, 'idempotent', true);
  end if;
  if v_order.status <> 'paid' then
    raise exception 'Only paid orders can be refunded';
  end if;

  select * into v_prof from public.profiles where id = v_order.user_id for update;
  v_deduct := least(v_prof.gems, v_order.gems_credited);

  update public.profiles
    set gems = gems - v_deduct
    where id = v_order.user_id
    returning * into v_prof;

  update public.topup_orders
    set status = 'refunded'
    where id = v_order.id;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
    values (
      v_order.user_id,
      'gems',
      -v_deduct,
      v_prof.gems,
      'topup_refund',
      v_order.id::text,
      jsonb_build_object('eventId', p_provider_event_id, 'creditedOriginal', v_order.gems_credited)
    );

  return jsonb_build_object('ok', true, 'idempotent', false, 'gemsDeducted', v_deduct, 'newGemsBalance', v_prof.gems);
end;
$$;

revoke execute on function public.refund_topup_order(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_topup_order(uuid, text) to service_role;

-- 6. Utility Packs (AI Magic Credits & Extra Cloud World Slots)
create table if not exists public.utility_packs (
  pack_key text primary key,
  cost_gems integer not null check (cost_gems > 0),
  grants_ai_credits integer not null default 0 check (grants_ai_credits >= 0),
  grants_world_slots integer not null default 0 check (grants_world_slots >= 0)
);

insert into public.utility_packs (pack_key, cost_gems, grants_ai_credits, grants_world_slots) values
  ('ai_credits_25',  25, 25, 0),
  ('ai_credits_100', 80, 100, 0),
  ('world_slot_1',   60, 0, 1),
  ('world_slot_3',  150, 0, 3)
on conflict (pack_key) do update set
  cost_gems = excluded.cost_gems,
  grants_ai_credits = excluded.grants_ai_credits,
  grants_world_slots = excluded.grants_world_slots;

alter table public.utility_packs enable row level security;
drop policy if exists "Utility packs are public" on public.utility_packs;
create policy "Utility packs are public" on public.utility_packs for select using (true);
revoke insert, update, delete on public.utility_packs from anon, authenticated;

create or replace function public.purchase_utility_pack(p_pack_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_pack public.utility_packs%rowtype;
  v_prof public.profiles%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_pack from public.utility_packs where pack_key = p_pack_key;
  if v_pack.pack_key is null then raise exception 'Unknown utility pack'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if v_prof.gems < v_pack.cost_gems then raise exception 'Not enough Astral Gems'; end if;
  if v_pack.grants_world_slots > 0 and v_prof.max_world_slots + v_pack.grants_world_slots > 20 then
    raise exception 'Maximum world slot limit reached (20)';
  end if;

  update public.profiles
    set gems = gems - v_pack.cost_gems,
        ai_credits = ai_credits + v_pack.grants_ai_credits,
        max_world_slots = max_world_slots + v_pack.grants_world_slots
    where id = v_uid
    returning * into v_prof;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
    values (v_uid, 'gems', -v_pack.cost_gems, v_prof.gems, 'utility_pack', p_pack_key);

  if v_pack.grants_ai_credits > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'ai_credits', v_pack.grants_ai_credits, v_prof.ai_credits, 'utility_pack', p_pack_key);
  end if;

  return jsonb_build_object(
    'gems', v_prof.gems,
    'ai_credits', v_prof.ai_credits,
    'max_world_slots', v_prof.max_world_slots
  );
end;
$$;

revoke execute on function public.purchase_utility_pack(text) from public, anon;
grant execute on function public.purchase_utility_pack(text) to authenticated;

-- 7. Redeem Promo Codes
create table if not exists public.redeem_codes (
  code text primary key check (code = upper(trim(code)) and char_length(code) between 4 and 32),
  gems_reward integer not null default 0 check (gems_reward >= 0),
  stardust_reward integer not null default 0 check (stardust_reward >= 0),
  ai_credits_reward integer not null default 0 check (ai_credits_reward >= 0),
  max_uses integer not null default 100 check (max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  expires_at timestamptz,
  is_active boolean not null default true
);

create table if not exists public.redeem_claims (
  code text not null references public.redeem_codes(code) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (code, user_id)
);

alter table public.redeem_codes enable row level security;
alter table public.redeem_claims enable row level security;
revoke all on public.redeem_codes from anon, authenticated;
drop policy if exists "Players view own redeem claims" on public.redeem_claims;
create policy "Players view own redeem claims" on public.redeem_claims for select using (auth.uid() = user_id);
revoke insert, update, delete on public.redeem_claims from anon, authenticated;

insert into public.redeem_codes (code, gems_reward, stardust_reward, ai_credits_reward, max_uses) values
  ('SKYLAUNCH', 20, 100, 10, 5000)
on conflict (code) do nothing;

create or replace function public.redeem_promo_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_row public.redeem_codes%rowtype;
  v_prof public.profiles%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_clean = '' then raise exception 'Invalid promo code'; end if;

  select * into v_row from public.redeem_codes where code = v_clean for update;
  if v_row.code is null or not v_row.is_active then
    raise exception 'Promo code not found or inactive';
  end if;
  if v_row.expires_at is not null and v_row.expires_at < now() then
    raise exception 'Promo code has expired';
  end if;
  if v_row.used_count >= v_row.max_uses then
    raise exception 'Promo code usage limit reached';
  end if;
  if exists (select 1 from public.redeem_claims where code = v_clean and user_id = v_uid) then
    raise exception 'Promo code already redeemed';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;

  insert into public.redeem_claims (code, user_id) values (v_clean, v_uid);
  update public.redeem_codes set used_count = used_count + 1 where code = v_clean;

  update public.profiles
    set gems = gems + v_row.gems_reward,
        stardust = stardust + v_row.stardust_reward,
        ai_credits = ai_credits + v_row.ai_credits_reward
    where id = v_uid
    returning * into v_prof;

  if v_row.gems_reward > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'gems', v_row.gems_reward, v_prof.gems, 'promo_code', v_clean);
  end if;
  if v_row.stardust_reward > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'stardust', v_row.stardust_reward, v_prof.stardust, 'promo_code', v_clean);
  end if;
  if v_row.ai_credits_reward > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'ai_credits', v_row.ai_credits_reward, v_prof.ai_credits, 'promo_code', v_clean);
  end if;

  return jsonb_build_object(
    'gemsAwarded', v_row.gems_reward,
    'stardustAwarded', v_row.stardust_reward,
    'aiCreditsAwarded', v_row.ai_credits_reward,
    'message', format('Redeemed %s', v_clean)
  );
end;
$$;

revoke execute on function public.redeem_promo_code(text) from public, anon;
grant execute on function public.redeem_promo_code(text) to authenticated;

-- 8. Expand cosmetic_prices with dual currency, Island Biomes & Mythic 3D props
alter table public.cosmetic_prices
  add column if not exists currency text not null default 'stardust' check (currency in ('stardust', 'gems'));

insert into public.cosmetic_prices (item_key, cost, currency) values
  ('biome:crystal',      45, 'gems'),
  ('biome:sakura',       45, 'gems'),
  ('biome:obsidian',     55, 'gems'),
  ('biome:glacier',      50, 'gems'),
  ('decor:sky_phoenix',  75, 'gems'),
  ('decor:astral_whale', 90, 'gems'),
  ('decor:star_orrery',  65, 'gems')
on conflict (item_key) do update set cost = excluded.cost, currency = excluded.currency;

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
  v_currency text;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select cost, currency into v_cost, v_currency from public.cosmetic_prices where item_key = p_item_key;
  if v_cost is null then raise exception 'Unknown item'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if p_item_key = any(v_prof.unlocked_items) then raise exception 'Already unlocked'; end if;

  if v_currency = 'gems' then
    if v_prof.gems < v_cost then raise exception 'Not enough Astral Gems'; end if;
    update public.profiles
      set gems = gems - v_cost,
          unlocked_items = array_append(unlocked_items, p_item_key)
      where id = v_uid
      returning * into v_prof;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'gems', -v_cost, v_prof.gems, 'unlock_cosmetic', p_item_key);
  else
    if v_prof.stardust < v_cost then raise exception 'Not enough Stardust'; end if;
    update public.profiles
      set stardust = stardust - v_cost,
          unlocked_items = array_append(unlocked_items, p_item_key)
      where id = v_uid
      returning * into v_prof;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'stardust', -v_cost, v_prof.stardust, 'unlock_cosmetic', p_item_key);
  end if;

  return jsonb_build_object(
    'stardust', v_prof.stardust,
    'gems', v_prof.gems,
    'unlocked_items', v_prof.unlocked_items
  );
end;
$$;

-- Extend validate_world_unlocks to also protect snapshot.meta.biome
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
  v_snap_biome text;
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

  v_snap_weather := p_snapshot->'meta'->>'weather';
  if v_snap_weather is not null then
    v_locked_key := 'weather:' || lower(trim(v_snap_weather));
    if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key)
       and not (v_locked_key = any(v_unlocked)) then
      raise exception 'Locked cosmetic item: %', v_locked_key;
    end if;
  end if;

  v_snap_biome := p_snapshot->'meta'->>'biome';
  if v_snap_biome is not null then
    v_locked_key := 'biome:' || lower(trim(v_snap_biome));
    if exists (select 1 from public.cosmetic_prices where item_key = v_locked_key)
       and not (v_locked_key = any(v_unlocked)) then
      raise exception 'Locked cosmetic item: %', v_locked_key;
    end if;
  end if;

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

-- Enforce max_world_slots on new world inserts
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

-- 9. Upgrade consume_magic_wand_quota() to spend paid ai_credits after 5 free daily casts
create or replace function public.consume_magic_wand_quota()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_min_cap constant integer := 5;
  v_free_day_cap constant integer := 5;
  v_day_cap constant integer := 30;
  v_last_minute integer;
  v_today integer;
  v_used_paid_credit boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then
    raise exception 'Profile not found';
  end if;

  select count(*) into v_last_minute
    from public.magic_wand_usage
    where user_id = v_uid and created_at > now() - interval '1 minute';
  if v_last_minute >= v_min_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'rate_limited_minute',
      'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
      'ai_credits', v_prof.ai_credits,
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
      'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
      'ai_credits', v_prof.ai_credits,
      'used_today', v_today,
      'limit_per_day', v_day_cap
    );
  end if;

  if v_today >= v_free_day_cap then
    if v_prof.ai_credits <= 0 then
      return jsonb_build_object(
        'allowed', false,
        'reason', 'ai_credits_exhausted',
        'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
        'ai_credits', 0,
        'used_today', v_today,
        'limit_per_day', v_day_cap
      );
    end if;
    update public.profiles
      set ai_credits = ai_credits - 1
      where id = v_uid
      returning * into v_prof;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason)
      values (v_uid, 'ai_credits', -1, v_prof.ai_credits, 'magic_wand_ai');
    v_used_paid_credit := true;
  end if;

  insert into public.magic_wand_usage (user_id) values (v_uid);

  return jsonb_build_object(
    'allowed', true,
    'used_paid_credit', v_used_paid_credit,
    'ai_credits', v_prof.ai_credits,
    'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
    'used_today', v_today + 1,
    'remaining_today', greatest(0, v_day_cap - (v_today + 1)),
    'limit_per_day', v_day_cap
  );
end;
$$;

revoke execute on function public.consume_magic_wand_quota() from public, anon;
grant execute on function public.consume_magic_wand_quota() to authenticated;
