-- =====================================================================
--  Castle Above Clouds · 011 Comprehensive Security & Bug Remediation
--
--  Closes all CRITICAL / HIGH / MEDIUM database vulnerabilities & bugs:
--    - CRITICAL-01: Account-reset exploit chain in delete_my_account_data()
--                   (tombstone table, preserve financial/anti-abuse/purchased rows)
--    - CRITICAL-02: Stripe session/amount/currency binding in credit_topup_order()
--    - CRITICAL-04: Sky Blitz min-duration, phase transitions, cooldown & XP cap
--    - HIGH-01:     guest_lanterns created_at forced server-side + advisory lock + finite bounds
--    - HIGH-02:     list_blueprint_catalog() JSONB array guard + pagination + per-user cap
--    - HIGH-03:     magic-wand in-flight credit accounting + failed-attempt separation
--    - HIGH-04:     out-of-order topup payment recovery, chargeback debt/freeze, reversal fixes
--    - HIGH-05:     frozen purchased_snapshot, price-change guard, source_world_id ownership
--    - HIGH-06:     pick_duel_matchup bounded/volatile/blind, cast_duel_vote UUID lock order,
--                   is_public check in duel/finalize, 1200 contest starting Elo
--    - HIGH-07:     'crystal' collision & trigger expression bypasses in validate_world_unlocks()
--    - HIGH-11:     snapshot.pins https:// URL validation server-side
--    - MEDIUM-01:   revoke anon/authenticated SELECT on private wallet/admin profile columns + get_my_profile()
--    - MEDIUM-02:   sky_guilds CHECK constraints + open/closed toggle + admin moderation
--    - MEDIUM-03:   worlds stats/thumbnail_url constraints, created_at/updated_at guards, upsert slot fix
--    - MEDIUM-04:   increment_world_visit() public check first + burst pruning
--    - MEDIUM-05:   Season Pass NULL track fix, starts_at/ends_at check, duel XP daily cap, dup compensation
--    - MEDIUM-06:   creator_stardust_earned separation, wallet_ledger completeness, ACL revokes, UGC admin policies
--    - MEDIUM-07:   create_blitz_match regex order fix, bidirectional bridge uniqueness, promo rate limit
--
--  Rollback: supabase/rollback/011_security_and_bug_fixes_down.sql
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Account deletion tombstones & wallet/debt/creator columns on profiles
-- ---------------------------------------------------------------------
create table if not exists public.deleted_accounts (
  user_id uuid primary key,
  deleted_at timestamptz not null default now()
);
alter table public.deleted_accounts enable row level security;
revoke all on public.deleted_accounts from public, anon, authenticated;

alter table public.profiles
  add column if not exists gem_debt integer not null default 0 check (gem_debt >= 0),
  add column if not exists account_frozen boolean not null default false,
  add column if not exists creator_stardust_earned integer not null default 0 check (creator_stardust_earned >= 0);

-- Re-point financial & anti-abuse tables so deleting public.profiles does NOT wipe
-- financial history, Stripe reconciliation orders, or promo/quota/duel abuse guards.
alter table public.wallet_ledger alter column user_id drop not null;
alter table public.wallet_ledger drop constraint if exists wallet_ledger_user_id_fkey;
alter table public.wallet_ledger
  add constraint wallet_ledger_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

alter table public.topup_orders alter column user_id drop not null;
alter table public.topup_orders drop constraint if exists topup_orders_user_id_fkey;
alter table public.topup_orders
  add constraint topup_orders_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

alter table public.redeem_claims drop constraint if exists redeem_claims_user_id_fkey;
alter table public.redeem_claims
  add constraint redeem_claims_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

alter table public.magic_wand_usage drop constraint if exists magic_wand_usage_user_id_fkey;
alter table public.magic_wand_usage
  add constraint magic_wand_usage_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

alter table public.duel_votes drop constraint if exists duel_votes_voter_id_fkey;
alter table public.duel_votes
  add constraint duel_votes_voter_id_fkey
  foreign key (voter_id) references auth.users(id) on delete cascade;

alter table public.blitz_rewards drop constraint if exists blitz_rewards_user_id_fkey;
alter table public.blitz_rewards
  add constraint blitz_rewards_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete cascade;

-- Column-level privacy on public.profiles: hide wallet & privilege fields from public queries.
-- Signed-in users fetch their own private wallet fields via public.get_my_profile().
revoke select on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, badges, created_at)
  on public.profiles to anon, authenticated;

create or replace function public.is_account_deleted(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (auth.uid() is null or (p_uid is distinct from auth.uid() and not public.is_admin())) then
    raise exception 'Forbidden';
  end if;
  return exists (select 1 from public.deleted_accounts where user_id = p_uid);
end;
$$;
revoke all on function public.is_account_deleted(uuid) from public, anon;
grant execute on function public.is_account_deleted(uuid) to authenticated, service_role;

create or replace function public.get_owner_world_slots(p_uid uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slots integer;
begin
  if current_user in ('anon', 'authenticated')
     and (auth.uid() is null or (p_uid is distinct from auth.uid() and not public.is_admin())) then
    raise exception 'Forbidden';
  end if;
  select coalesce(max_world_slots, 2)
    into v_slots
    from public.profiles
    where id = p_uid
    for update;
  return coalesce(v_slots, 2);
end;
$$;
revoke all on function public.get_owner_world_slots(uuid) from public, anon;
grant execute on function public.get_owner_world_slots(uuid) to authenticated, service_role;

-- Update challenge admin policies from 002 to use SECURITY DEFINER public.is_admin()
drop policy if exists "Only admins can insert challenges" on public.challenges;
create policy "Only admins can insert challenges"
  on public.challenges for insert
  with check (public.is_admin());

drop policy if exists "Only admins can update challenges" on public.challenges;
create policy "Only admins can update challenges"
  on public.challenges for update
  using (public.is_admin())
  with check (public.is_admin());

create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
begin
  if v_uid is null then
    return null;
  end if;
  select * into v_prof from public.profiles where id = v_uid;
  if v_prof.id is null then
    return null;
  end if;
  return to_jsonb(v_prof);
end;
$$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

create or replace function public.guard_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_api_caller() then
    if new.avatar_url is not null then
      if char_length(new.avatar_url) > 512 or new.avatar_url !~ '^https://[^\s"''<>()]+$' then
        raise exception 'Invalid avatar URL';
      end if;
    end if;

    if tg_op = 'INSERT' then
      if public.is_account_deleted(new.id) then
        raise exception 'This account has been permanently deleted';
      end if;
      new.stardust := 120;
      new.gems := 0;
      new.ai_credits := 0;
      new.max_world_slots := 2;
      new.first_topup_claimed := false;
      new.creator_credits := 0;
      new.creator_stardust_earned := 0;
      new.gem_debt := 0;
      new.account_frozen := false;
      new.unlocked_items := '{}'::text[];
      new.badges := '{}'::text[];
      new.is_admin := false;
      new.created_at := now();
    else
      new.id := old.id;
      new.stardust := old.stardust;
      new.gems := old.gems;
      new.ai_credits := old.ai_credits;
      new.max_world_slots := old.max_world_slots;
      new.first_topup_claimed := old.first_topup_claimed;
      new.creator_credits := old.creator_credits;
      new.creator_stardust_earned := old.creator_stardust_earned;
      new.gem_debt := old.gem_debt;
      new.account_frozen := old.account_frozen;
      new.unlocked_items := old.unlocked_items;
      new.badges := old.badges;
      new.is_admin := old.is_admin;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.delete_my_account_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_worlds integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select count(*) into v_worlds from public.worlds where owner_id = v_uid;

  -- Permanent tombstone prevents same auth.uid() from recreating a profile to farm promos/quotas
  insert into public.deleted_accounts (user_id) values (v_uid)
    on conflict (user_id) do nothing;

  delete from public.guest_lanterns where author_user_id = v_uid;
  delete from public.worlds where owner_id = v_uid;
  delete from public.profiles where id = v_uid;

  return jsonb_build_object('deleted', true, 'worldsRemoved', v_worlds);
end;
$$;
revoke all on function public.delete_my_account_data() from public, anon;
grant execute on function public.delete_my_account_data() to authenticated;

-- ---------------------------------------------------------------------
-- 2. Top-up orders, Stripe payment binding, out-of-order recovery & chargeback debt
-- ---------------------------------------------------------------------
alter table public.topup_orders
  add column if not exists gems_reversed_actual integer not null default 0;

alter table public.topup_orders drop constraint if exists topup_orders_nonneg_fields;
alter table public.topup_orders
  add constraint topup_orders_nonneg_fields check (
    first_bonus_expected >= 0
    and refunded_satang >= 0
    and reversal_target_gems >= 0
    and gems_reversed_actual >= 0
  ) not valid;

drop function if exists public.credit_topup_order(uuid, text);
create or replace function public.credit_topup_order(
  p_order_id uuid,
  p_provider_event_id text,
  p_provider_session_id text default null,
  p_amount_total_satang integer default null,
  p_currency text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.topup_orders%rowtype;
  v_prof public.profiles%rowtype;
  v_total_gems integer;
  v_first_bonus integer := 0;
  v_debt_paid integer := 0;
  v_net_gems integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Service role required';
  end if;

  select * into v_order from public.topup_orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception 'Top-up order not found';
  end if;

  -- Idempotency guard: replay of same webhook never double-credits
  if v_order.status in ('paid', 'refunded') then
    select * into v_prof from public.profiles where id = v_order.user_id;
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'gemsCredited', 0,
      'newGemsBalance', coalesce(v_prof.gems, 0)
    );
  end if;

  -- Allow 'expired'/'failed' recovery when Stripe confirms actual payment out-of-order (e.g. PromptPay)
  if v_order.status not in ('pending', 'expired', 'failed') then
    raise exception 'Order is not payable (status=%)', v_order.status;
  end if;

  -- Bind Stripe session, amount, and currency when supplied by webhook
  if p_provider_session_id is not null and trim(p_provider_session_id) <> '' then
    if v_order.provider_session_id is not null and v_order.provider_session_id <> trim(p_provider_session_id) then
      raise exception 'Checkout session mismatch';
    end if;
  end if;
  if p_currency is not null and lower(trim(p_currency)) <> 'thb' then
    raise exception 'Currency mismatch: %', p_currency;
  end if;
  if p_amount_total_satang is not null and p_amount_total_satang <> v_order.amount_thb_satang then
    raise exception 'Amount mismatch (expected %, got %)', v_order.amount_thb_satang, p_amount_total_satang;
  end if;

  select * into v_prof from public.profiles where id = v_order.user_id for update;
  if v_prof.id is null then
    raise exception 'Profile not found';
  end if;

  if not v_prof.first_topup_claimed then
    v_first_bonus := v_order.first_bonus_expected;
  end if;

  v_total_gems := v_order.gems_expected + v_first_bonus;
  v_debt_paid := least(v_prof.gem_debt, v_total_gems);
  v_net_gems := v_total_gems - v_debt_paid;

  update public.profiles
    set gems = gems + v_net_gems,
        gem_debt = gem_debt - v_debt_paid,
        account_frozen = case when (gem_debt - v_debt_paid) = 0 then false else account_frozen end,
        first_topup_claimed = true
    where id = v_order.user_id
    returning * into v_prof;

  update public.topup_orders
    set status = 'paid',
        gems_credited = v_total_gems,
        provider_session_id = coalesce(provider_session_id, nullif(trim(coalesce(p_provider_session_id, '')), '')),
        provider_event_id = coalesce(nullif(trim(p_provider_event_id), ''), provider_event_id),
        paid_at = now()
    where id = v_order.id;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
    values (
      v_order.user_id,
      'gems',
      v_net_gems,
      v_prof.gems,
      'topup_paid',
      v_order.id::text,
      jsonb_build_object(
        'packageId', v_order.package_id,
        'firstTopUpBonus', v_first_bonus,
        'debtSettled', v_debt_paid,
        'eventId', p_provider_event_id
      )
    );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'gemsCredited', v_total_gems,
    'debtSettled', v_debt_paid,
    'firstTopUpBonus', v_first_bonus,
    'newGemsBalance', v_prof.gems
  );
end;
$$;
revoke all on function public.credit_topup_order(uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.credit_topup_order(uuid, text, text, integer, text) to service_role;

create or replace function public.reconcile_topup_reversal(
  p_order_id uuid,
  p_event_id text,
  p_amount_satang integer,
  p_dispute_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.topup_orders%rowtype;
  v_prof public.profiles%rowtype;
  v_clean_dispute text := nullif(trim(coalesce(p_dispute_id, '')), '');
  v_clamped_amt integer;
  loss bigint;
  target integer;
  v_owed integer;
  deduction integer := 0;
  shortfall integer := 0;
  balance integer := 0;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Service role required';
  end if;

  select * into o from public.topup_orders where id = p_order_id for update;
  if o.id is null then
    raise exception 'Top-up order not found';
  end if;
  if o.status not in ('paid', 'refunded') then
    raise exception 'Order has not settled';
  end if;

  if v_clean_dispute is not null then
    if p_amount_satang is null or p_amount_satang <= 0 then
      raise exception 'Invalid dispute reversal amount';
    end if;
    -- Clamp FX conversion variance above original order amount to order total
    v_clamped_amt := least(o.amount_thb_satang, p_amount_satang);
    insert into public.topup_lost_disputes (dispute_id, order_id, amount_satang)
      values (v_clean_dispute, o.id, v_clamped_amt)
      on conflict (dispute_id) do nothing;
  else
    if p_amount_satang is null or p_amount_satang < 0 or p_amount_satang > o.amount_thb_satang then
      raise exception 'Invalid reversal amount';
    end if;
    o.refunded_satang := greatest(o.refunded_satang, p_amount_satang);
  end if;

  select least(o.amount_thb_satang, o.refunded_satang + coalesce(sum(amount_satang), 0)) into loss
    from public.topup_lost_disputes where order_id = o.id;
  target := floor(o.gems_credited::numeric * loss / o.amount_thb_satang)::integer;
  v_owed := greatest(0, target - o.reversal_target_gems);

  if o.user_id is not null then
    select * into v_prof from public.profiles where id = o.user_id for update;
  end if;

  if v_prof.id is not null then
    balance := v_prof.gems;
    deduction := least(balance, v_owed);
    shortfall := greatest(0, v_owed - deduction);

    if deduction > 0 or shortfall > 0 then
      update public.profiles
        set gems = gems - deduction,
            gem_debt = gem_debt + shortfall,
            account_frozen = case when shortfall > 0 then true else account_frozen end
        where id = v_prof.id
        returning gems into balance;

      insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
        values (
          v_prof.id,
          'gems',
          -deduction,
          balance,
          case when v_clean_dispute is not null then 'topup_dispute' else 'topup_refund' end,
          o.id::text,
          jsonb_build_object(
            'eventId', p_event_id,
            'disputeId', v_clean_dispute,
            'shortfallDebt', shortfall
          )
        );
    end if;
  else
    shortfall := v_owed;
  end if;

  update public.topup_orders
    set refunded_satang = o.refunded_satang,
        reversal_target_gems = target,
        gems_reversed_actual = gems_reversed_actual + deduction,
        status = case when loss >= amount_thb_satang then 'refunded' else 'paid' end
    where id = o.id;

  return jsonb_build_object(
    'ok', true,
    'gemsDeducted', deduction,
    'shortfallDebt', shortfall,
    'newGemsBalance', balance,
    'idempotent', target = o.reversal_target_gems
  );
end;
$$;
revoke all on function public.reconcile_topup_reversal(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.reconcile_topup_reversal(uuid, text, integer, text) to service_role;

create or replace function public.refund_topup_order(
  p_order_id uuid,
  p_provider_event_id text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amt integer;
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Service role required';
  end if;
  select amount_thb_satang into v_amt from public.topup_orders where id = p_order_id;
  if v_amt is null then
    raise exception 'Top-up order not found';
  end if;
  return public.reconcile_topup_reversal(p_order_id, p_provider_event_id, v_amt, null);
end;
$$;
revoke all on function public.refund_topup_order(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_topup_order(uuid, text) to service_role;

-- Guard frozen accounts across paid Gem-spending RPCs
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
  if v_prof.account_frozen then raise exception 'Account is frozen due to an unresolved billing reversal'; end if;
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
revoke all on function public.purchase_utility_pack(text) from public, anon;
grant execute on function public.purchase_utility_pack(text) to authenticated;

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
    if v_prof.account_frozen then raise exception 'Account is frozen due to an unresolved billing reversal'; end if;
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
revoke all on function public.unlock_cosmetic(text, integer) from public, anon;
grant execute on function public.unlock_cosmetic(text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Promo code brute-force rate limiting
-- ---------------------------------------------------------------------
create table if not exists public.promo_attempts (
  id bigserial primary key,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_promo_attempts_user on public.promo_attempts(user_id, created_at desc);
alter table public.promo_attempts enable row level security;
revoke all on public.promo_attempts from public, anon, authenticated;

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
  v_recent integer;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_clean = '' then raise exception 'Invalid promo code'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;

  select count(*) into v_recent
    from public.promo_attempts
    where user_id = v_uid and created_at > now() - interval '10 minutes';
  if v_recent >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Too many promo code attempts — please wait a few minutes');
  end if;
  insert into public.promo_attempts (user_id) values (v_uid);

  select * into v_row from public.redeem_codes where code = v_clean for update;
  if v_row.code is null
     or not v_row.is_active
     or (v_row.expires_at is not null and v_row.expires_at < now())
     or v_row.used_count >= v_row.max_uses then
    -- Return JSON error (do NOT raise exception) so the promo_attempts row commits and brute-force throttling persists
    return jsonb_build_object('ok', false, 'error', 'Promo code not found or inactive');
  end if;
  if exists (select 1 from public.redeem_claims where code = v_clean and user_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'Promo code already redeemed');
  end if;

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
    'ok', true,
    'gemsAwarded', v_row.gems_reward,
    'stardustAwarded', v_row.stardust_reward,
    'aiCreditsAwarded', v_row.ai_credits_reward,
    'message', format('Redeemed %s', v_clean)
  );
end;
$$;
revoke all on function public.redeem_promo_code(text) from public, anon;
grant execute on function public.redeem_promo_code(text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Worlds validation, cosmetic ambiguity/trigger/pin guards, & updated_at fix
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
  v_snap_biome text;
  v_item text;
  v_locked_key text;
  v_trigger_sql text;
  v_stmts text[];
  v_stmt text;
  v_buf text;
  v_in_str boolean;
  v_idx integer;
  v_len integer;
  v_ch text;
  v_match text[];
  v_lit_norm text;
  v_pin jsonb;
  v_pin_url text;
  v_pin_label text;
  v_matched_keys text[];
  v_k text;
begin
  if current_user in ('anon', 'authenticated')
     and (auth.uid() is null or (p_owner_id is distinct from auth.uid() and not public.is_admin())) then
    raise exception 'Forbidden';
  end if;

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

  -- HIGH-11: Validate snapshot.pins URLs server-side (strictly https://)
  if jsonb_typeof(p_snapshot->'pins') = 'array' then
    if jsonb_array_length(p_snapshot->'pins') > 12 then
      raise exception 'Too many building link pins (max 12)';
    end if;
    for v_pin in select elem from jsonb_array_elements(p_snapshot->'pins') as elem loop
      v_pin_label := trim(coalesce(v_pin->>'label', ''));
      v_pin_url := trim(coalesce(v_pin->>'url', ''));
      if char_length(v_pin_label) < 1 or char_length(v_pin_label) > 40 then
        raise exception 'Invalid building pin label';
      end if;
      if char_length(v_pin_url) > 240 or v_pin_url !~* '^https://[^\s"''<>]+$' then
        raise exception 'Building pin URL must use https://';
      end if;
    end loop;
  end if;

  -- HIGH-07 & HIGH-11: Harden Living Trigger SQL inspection
  if jsonb_typeof(p_snapshot->'triggers') = 'array' then
    if jsonb_array_length(p_snapshot->'triggers') > 12 then
      raise exception 'Too many triggers (max 12)';
    end if;
    for v_trigger_sql in
      select elem->>'sql_action'
      from jsonb_array_elements(p_snapshot->'triggers') as elem
      where elem ? 'sql_action' and elem->>'sql_action' is not null
    loop
      -- Reject SQL comments (prevents comment quote-desync), quoted identifiers, hex blobs (X'...'),
      -- string-synthesis functions (SQLite 3.49+), and DDL/system/meta-table vectors
      -- Note: PostgreSQL POSIX regex word boundary is \y (not \b)
      if v_trigger_sql ~ '(--|/\*|\*/|["`\[]|\y[xX]'')'
         or v_trigger_sql ~* '\|\||\y(char|unicode|hex|unhex|concat|concat_ws|printf|format|replace|substr|substring|trim|ltrim|rtrim|json[a-z0-9_]*|zeroblob|randomblob|load_extension|recursive|pragma[a-z0-9_]*|attach|detach|drop|alter|create|vacuum|reindex|world_pins|world_triggers|action_log|sqlite_master|sqlite_schema|sqlite_temp_master)\y' then
        raise exception 'Unsafe SQL construct in trigger action';
      end if;

      -- Quote-aware statement split (prevents `;` inside string literals from desyncing quote scanning)
      v_stmts := array[]::text[];
      v_buf := '';
      v_in_str := false;
      v_idx := 1;
      v_len := char_length(v_trigger_sql);
      while v_idx <= v_len loop
        v_ch := substr(v_trigger_sql, v_idx, 1);
        if v_ch = '''' then
          v_buf := v_buf || '''';
          if v_in_str and v_idx < v_len and substr(v_trigger_sql, v_idx + 1, 1) = '''' then
            v_buf := v_buf || '''';
            v_idx := v_idx + 2;
            continue;
          end if;
          v_in_str := not v_in_str;
          v_idx := v_idx + 1;
          continue;
        end if;
        if not v_in_str and v_ch = ';' then
          if trim(v_buf) <> '' then
            v_stmts := array_append(v_stmts, v_buf);
          end if;
          v_buf := '';
          v_idx := v_idx + 1;
          continue;
        end if;
        v_buf := v_buf || v_ch;
        v_idx := v_idx + 1;
      end loop;
      if v_in_str then
        raise exception 'Unsafe SQL construct in trigger action';
      end if;
      if trim(v_buf) <> '' then
        v_stmts := array_append(v_stmts, v_buf);
      end if;

      -- Disambiguate per statement so e.g. a weather meta update + crystal roof update in one trigger does not false-positive
      foreach v_stmt in array v_stmts loop
        for v_match in
          select regexp_matches(v_stmt, '''((?:''''|[^''])*)''', 'g')
        loop
          v_lit_norm := lower(trim(replace(v_match[1], '''''', '''')));
          select array_agg(cp.item_key order by cp.item_key) into v_matched_keys
            from public.cosmetic_prices cp
            where lower(cp.item_key) = v_lit_norm
               or lower(split_part(cp.item_key, ':', 2)) = v_lit_norm;

          if v_matched_keys is not null then
            -- Resolve ambiguous short keys (e.g. 'crystal' = roof:crystal vs biome:crystal) by per-statement context
            foreach v_k in array v_matched_keys loop
              if array_length(v_matched_keys, 1) > 1 then
                if v_k like 'biome:%' and v_stmt !~* '\y(world_meta|biome)\y' then
                  continue;
                end if;
                if v_k like 'roof:%' and v_stmt !~* '\y(buildings|roof_color)\y' then
                  continue;
                end if;
              end if;
              if not (v_k = any(v_unlocked)) then
                raise exception 'Locked cosmetic item: %', v_k;
              end if;
            end loop;
          end if;
        end loop;
      end loop;
    end loop;
  end if;
end;
$$;
revoke all on function public.validate_world_unlocks(uuid, text, jsonb) from public, anon;
grant execute on function public.validate_world_unlocks(uuid, text, jsonb) to authenticated;

create or replace function public.touch_world_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Only bump updated_at when island content or visibility actually changes
  -- (not on anonymous visit counts, duel Elo updates, or crown changes)
  if (new.slug, new.title, new.weather, new.snapshot, new.action_log, new.stats,
      new.thumbnail_url, new.thumbnail_data_url, new.gift_meta, new.is_public)
     is distinct from
     (old.slug, old.title, old.weather, old.snapshot, old.action_log, old.stats,
      old.thumbnail_url, old.thumbnail_data_url, old.gift_meta, old.is_public) then
    new.updated_at = now();
  end if;
  return new;
end;
$$;

alter table public.worlds drop constraint if exists worlds_payload_size;
alter table public.worlds
  add constraint worlds_payload_size check (
    octet_length(snapshot::text) <= 524288
    and octet_length(action_log::text) <= 524288
    and octet_length(stats::text) <= 8192
    and coalesce(octet_length(thumbnail_data_url), 0) <= 262144
    and coalesce(char_length(thumbnail_url), 0) <= 512
  ) not valid;

create or replace function public.guard_world_columns()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_slots integer;
  v_owned integer;
  v_is_admin boolean := public.is_admin();
begin
  if public.is_api_caller() then
    -- Validate thumbnail URL / data URL and gift_meta types
    if new.thumbnail_url is not null and new.thumbnail_url !~* '^https://[^\s"''<>()]+$' then
      raise exception 'Invalid thumbnail URL';
    end if;
    if new.thumbnail_data_url is not null
       and new.thumbnail_data_url !~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$' then
      raise exception 'Invalid thumbnail data URL';
    end if;
    if new.gift_meta is not null then
      if jsonb_typeof(new.gift_meta) <> 'object' then
        raise exception 'Invalid gift_meta payload';
      end if;
      if (new.gift_meta ? 'recipientName' and new.gift_meta->'recipientName' <> 'null'::jsonb and jsonb_typeof(new.gift_meta->'recipientName') <> 'string')
         or (new.gift_meta ? 'occasion' and new.gift_meta->'occasion' <> 'null'::jsonb and jsonb_typeof(new.gift_meta->'occasion') <> 'string')
         or (new.gift_meta ? 'note' and new.gift_meta->'note' <> 'null'::jsonb and jsonb_typeof(new.gift_meta->'note') <> 'string') then
        raise exception 'Invalid gift_meta field types';
      end if;
    end if;

    if tg_op = 'INSERT' then
      new.elo_rating := 1200;
      new.crown_rank := null;
      new.visit_count := 0;
      new.created_at := now();
      new.updated_at := now();
      if not v_is_admin then
        new.is_featured_event := false;
      end if;
      perform public.validate_world_unlocks(new.owner_id, new.weather, new.snapshot);

      v_slots := public.get_owner_world_slots(new.owner_id);
      -- Exclude same-owner slug so ON CONFLICT (slug) DO UPDATE succeeds when already at slot cap
      select count(*) into v_owned from public.worlds where owner_id = new.owner_id and slug <> new.slug;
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
        if (new.slug, new.title, new.weather, new.snapshot, new.action_log, new.stats,
            new.thumbnail_url, new.thumbnail_data_url, new.gift_meta)
           is distinct from
           (old.slug, old.title, old.weather, old.snapshot, old.action_log, old.stats,
            old.thumbnail_url, old.thumbnail_data_url, old.gift_meta) then
          raise exception 'Moderators can only change a world''s visibility';
        end if;
      else
        if not v_is_admin then
          new.is_featured_event := old.is_featured_event;
        end if;
        perform public.validate_world_unlocks(old.owner_id, new.weather, new.snapshot);
      end if;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.list_public_worlds_summary(
  p_sort text default 'popular',
  p_limit integer default 40
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_lim integer := greatest(1, least(60, coalesce(p_limit, 40)));
  v_out jsonb;
begin
  select coalesce(jsonb_agg(row_obj), '[]'::jsonb) into v_out
  from (
    select jsonb_build_object(
      'id', w.id,
      'owner_id', w.owner_id,
      'owner_username', p.username,
      'owner_display_name', p.display_name,
      'slug', w.slug,
      'title', w.title,
      'weather', w.weather,
      'stats', w.stats,
      'thumbnail_url', w.thumbnail_url,
      'thumbnail_data_url', case when w.thumbnail_url is not null then null else w.thumbnail_data_url end,
      'is_public', w.is_public,
      'is_featured_event', w.is_featured_event,
      'gift_meta', w.gift_meta,
      'visit_count', w.visit_count,
      'elo_rating', w.elo_rating,
      'crown_rank', w.crown_rank,
      'created_at', w.created_at,
      'updated_at', w.updated_at
    ) as row_obj
    from public.worlds w
    join public.profiles p on p.id = w.owner_id
    where w.is_public = true
    order by
      w.is_featured_event desc,
      case when p_sort = 'elo' then w.elo_rating end desc nulls last,
      case when p_sort = 'popular' then w.visit_count end desc nulls last,
      w.updated_at desc
    limit v_lim
  ) sub;

  return v_out;
end;
$$;
grant execute on function public.list_public_worlds_summary(text, integer) to anon, authenticated;

-- MEDIUM-04: Public check before touching world_visit_burst + prune old buckets
create or replace function public.increment_world_visit(p_world_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bucket timestamptz := date_trunc('minute', now());
  v_hits integer;
begin
  if not exists (select 1 from public.worlds where id = p_world_id and is_public = true) then
    return;
  end if;

  insert into public.world_visit_burst (world_id, minute_bucket, hits)
    values (p_world_id, v_bucket, 1)
    on conflict (world_id, minute_bucket) do update
      set hits = public.world_visit_burst.hits + 1
    returning hits into v_hits;

  if v_hits <= 60 then
    update public.worlds
      set visit_count = visit_count + 1
      where id = p_world_id and is_public = true;
  end if;

  -- Opportunistically prune stale burst buckets
  delete from public.world_visit_burst
    where minute_bucket < v_bucket - interval '10 minutes';
end;
$$;
grant execute on function public.increment_world_visit(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Guest lanterns hardening (HIGH-01) + creator_stardust_earned separation
-- ---------------------------------------------------------------------
alter table public.guest_lanterns drop constraint if exists guest_lanterns_orbit_bounds;
alter table public.guest_lanterns
  add constraint guest_lanterns_orbit_bounds check (
    orbit_angle = orbit_angle and orbit_angle between -100 and 100
    and orbit_height = orbit_height and orbit_height between 1 and 30
  ) not valid;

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

  -- Force server timestamp and free standard tier on direct API inserts
  new.created_at := now();
  new.tier := 'standard';
  new.gems_spent := 0;
  new.creator_reward_stardust := 0;

  if new.orbit_angle is null or new.orbit_angle <> new.orbit_angle then
    new.orbit_angle := 0;
  end if;
  if new.orbit_height is null or new.orbit_height <> new.orbit_height then
    new.orbit_height := 6.0;
  end if;

  perform pg_advisory_xact_lock(hashtext('guest_lantern:' || new.world_id::text));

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

drop policy if exists "Admins can moderate guest lanterns" on public.guest_lanterns;
create policy "Admins can moderate guest lanterns"
  on public.guest_lanterns for delete
  using (public.is_admin());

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

  if v_uid < v_world.owner_id then
    select * into v_sender from public.profiles where id = v_uid for update;
    select * into v_owner from public.profiles where id = v_world.owner_id for update;
  elsif v_uid > v_world.owner_id then
    select * into v_owner from public.profiles where id = v_world.owner_id for update;
    select * into v_sender from public.profiles where id = v_uid for update;
  else
    select * into v_sender from public.profiles where id = v_uid for update;
    v_creator_reward := 0;
  end if;

  if v_sender.id is null then raise exception 'Profile not found'; end if;
  if v_sender.account_frozen then raise exception 'Account is frozen due to an unresolved billing reversal'; end if;
  if v_sender.gems < v_cost then raise exception 'Not enough Astral Gems'; end if;

  update public.profiles
    set gems = gems - v_cost
    where id = v_uid
    returning * into v_sender;

  insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id, metadata)
    values (v_uid, 'gems', -v_cost, v_sender.gems, 'premium_lantern', p_world_id::text, jsonb_build_object('tier', p_tier));

  if v_creator_reward > 0 and v_owner.id is not null then
    -- Keep Stardust tips separate from Gem blueprint earnings (creator_credits)
    update public.profiles
      set stardust = stardust + v_creator_reward,
          creator_stardust_earned = creator_stardust_earned + v_creator_reward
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
revoke all on function public.release_premium_lantern(uuid, text, text, text, text) from public, anon;
grant execute on function public.release_premium_lantern(uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Weekly Contest & Blind 1v1 Duel hardening (HIGH-06)
-- ---------------------------------------------------------------------
drop policy if exists "Challenge entries are publicly readable" on public.challenge_entries;
create policy "Challenge entries for public worlds are readable"
  on public.challenge_entries for select
  using (
    owner_id = auth.uid()
    or public.is_admin()
    or exists (select 1 from public.worlds w where w.id = challenge_entries.world_id and w.is_public = true)
  );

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
  v_residents integer;
  v_routes integer;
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

  perform public.validate_world_unlocks(v_world.owner_id, v_world.weather, v_world.snapshot);

  v_islands := case when jsonb_typeof(v_world.snapshot->'islands') = 'array' then jsonb_array_length(v_world.snapshot->'islands') else 0 end;
  v_buildings := case when jsonb_typeof(v_world.snapshot->'buildings') = 'array' then jsonb_array_length(v_world.snapshot->'buildings') else 0 end;
  v_decorations := case when jsonb_typeof(v_world.snapshot->'decorations') = 'array' then jsonb_array_length(v_world.snapshot->'decorations') else 0 end;
  v_lanterns := case when jsonb_typeof(v_world.snapshot->'lanterns') = 'array' then jsonb_array_length(v_world.snapshot->'lanterns') else 0 end;
  v_residents := case when jsonb_typeof(v_world.snapshot->'residents') = 'array' then jsonb_array_length(v_world.snapshot->'residents') else 0 end;
  v_routes := case when jsonb_typeof(v_world.snapshot->'routes') = 'array' then jsonb_array_length(v_world.snapshot->'routes') else 0 end;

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

  new.submitted_snapshot := v_world.snapshot;
  new.submitted_weather := v_world.weather;
  new.submitted_stats := jsonb_build_object(
    'islands', v_islands,
    'buildings', v_buildings,
    'decorations', v_decorations,
    'lanterns', v_lanterns,
    'residents', v_residents,
    'routes', v_routes,
    'maxAltitude', coalesce((v_world.stats->>'maxAltitude')::integer, 1200)
  );

  if tg_op = 'INSERT' then
    -- Every weekly contest starts fresh at 1200 Elo (no prior-season carryover)
    new.elo_rating := 1200;
    new.wins := 0;
    new.losses := 0;
    new.matches := 0;
    new.submitted_at := now();
  end if;
  return new;
end;
$$;

create or replace function public.pick_duel_matchup(
  p_challenge_id uuid,
  p_exclude_pairs text[] default '{}'::text[]
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ch public.challenges%rowtype;
  v_exclude text[] := coalesce(p_exclude_pairs[1:50], '{}'::text[]);
  v_pair record;
  v_entry_a jsonb;
  v_entry_b jsonb;
  v_flip boolean := (random() < 0.5);
begin
  select * into v_ch from public.challenges where id = p_challenge_id;
  if v_ch.id is null or v_ch.status not in ('active', 'voting') then
    return null;
  end if;

  -- Cap candidate pool to 40 entries before pairing to prevent O(N^2) CPU DoS
  with eligible as (
    select
      e.id, e.elo_rating, e.matches
    from public.challenge_entries e
    join public.worlds w on w.id = e.world_id
    where e.challenge_id = p_challenge_id
      and w.is_public = true
      and (v_uid is null or e.owner_id <> v_uid)
    order by e.matches asc, random()
    limit 40
  ),
  pairs as (
    select
      a.id as id_a,
      b.id as id_b,
      (case
        when (least(a.id::text, b.id::text) || '::' || greatest(a.id::text, b.id::text)) = any(v_exclude)
          then 1000.0
        else 0.0
      end)
      + abs(a.elo_rating - b.elo_rating) * 0.5
      + (a.matches + b.matches) * 6.0
      + random() * 80.0 as score
    from eligible a
    join eligible b on a.id < b.id
    where v_uid is null or not exists (
      select 1 from public.duel_votes dv
      where dv.voter_id = v_uid
        and dv.challenge_id = p_challenge_id
        and least(dv.winner_entry_id, dv.loser_entry_id) = least(a.id, b.id)
        and greatest(dv.winner_entry_id, dv.loser_entry_id) = greatest(a.id, b.id)
        and dv.created_at > now() - interval '24 hours'
    )
    order by score asc
    limit 1
  )
  select id_a, id_b into v_pair from pairs;

  if v_pair.id_a is null or v_pair.id_b is null then
    return null;
  end if;

  -- Preserve true Blind 1v1 anonymity: redact owner identity, title, slug & Elo pre-vote
  select jsonb_build_object(
    'id', e.id,
    'challenge_id', e.challenge_id,
    'world_id', e.world_id,
    'owner_id', null,
    'elo_rating', 1200,
    'wins', 0,
    'losses', 0,
    'matches', e.matches,
    'submitted_at', e.submitted_at,
    'world', jsonb_build_object(
      'id', w.id,
      'owner_id', null,
      'owner_username', 'anonymous',
      'owner_display_name', 'Contender A',
      'slug', '',
      'title', 'Contender A',
      'weather', coalesce(e.submitted_weather, w.weather),
      'snapshot', coalesce(e.submitted_snapshot, w.snapshot),
      'action_log', '[]'::jsonb,
      'stats', coalesce(w.stats, '{}'::jsonb) || coalesce(e.submitted_stats, '{}'::jsonb),
      'thumbnail_url', null,
      'thumbnail_data_url', null,
      'is_public', w.is_public,
      'visit_count', 0,
      'elo_rating', 1200,
      'crown_rank', null,
      'created_at', w.created_at,
      'updated_at', w.updated_at
    )
  ) into v_entry_a
  from public.challenge_entries e
  join public.worlds w on w.id = e.world_id
  where e.id = case when v_flip then v_pair.id_b else v_pair.id_a end;

  select jsonb_build_object(
    'id', e.id,
    'challenge_id', e.challenge_id,
    'world_id', e.world_id,
    'owner_id', null,
    'elo_rating', 1200,
    'wins', 0,
    'losses', 0,
    'matches', e.matches,
    'submitted_at', e.submitted_at,
    'world', jsonb_build_object(
      'id', w.id,
      'owner_id', null,
      'owner_username', 'anonymous',
      'owner_display_name', 'Contender B',
      'slug', '',
      'title', 'Contender B',
      'weather', coalesce(e.submitted_weather, w.weather),
      'snapshot', coalesce(e.submitted_snapshot, w.snapshot),
      'action_log', '[]'::jsonb,
      'stats', coalesce(w.stats, '{}'::jsonb) || coalesce(e.submitted_stats, '{}'::jsonb),
      'thumbnail_url', null,
      'thumbnail_data_url', null,
      'is_public', w.is_public,
      'visit_count', 0,
      'elo_rating', 1200,
      'crown_rank', null,
      'created_at', w.created_at,
      'updated_at', w.updated_at
    )
  ) into v_entry_b
  from public.challenge_entries e
  join public.worlds w on w.id = e.world_id
  where e.id = case when v_flip then v_pair.id_a else v_pair.id_b end;

  return jsonb_build_object(
    'challenge', to_jsonb(v_ch),
    'entryA', v_entry_a,
    'entryB', v_entry_b
  );
end;
$$;
grant execute on function public.pick_duel_matchup(uuid, text[]) to anon, authenticated;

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
  v_first public.challenge_entries%rowtype;
  v_second public.challenge_entries%rowtype;
  v_win public.challenge_entries%rowtype;
  v_lose public.challenge_entries%rowtype;
  v_win_pub boolean;
  v_lose_pub boolean;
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

  -- Deterministic UUID lock ordering prevents 40P01 deadlocks on concurrent opposing votes
  if p_winner_entry_id < p_loser_entry_id then
    select * into v_win from public.challenge_entries
      where id = p_winner_entry_id and challenge_id = p_challenge_id for update;
    select * into v_lose from public.challenge_entries
      where id = p_loser_entry_id and challenge_id = p_challenge_id for update;
  else
    select * into v_lose from public.challenge_entries
      where id = p_loser_entry_id and challenge_id = p_challenge_id for update;
    select * into v_win from public.challenge_entries
      where id = p_winner_entry_id and challenge_id = p_challenge_id for update;
  end if;

  if v_win.id is null or v_lose.id is null then
    raise exception 'Challenge entries not found';
  end if;
  if v_win.owner_id = v_uid or v_lose.owner_id = v_uid then
    raise exception 'You cannot vote on a matchup containing your own castle';
  end if;

  -- Lock worlds in deterministic UUID order & verify both are public
  if v_win.world_id < v_lose.world_id then
    select is_public into v_win_pub from public.worlds where id = v_win.world_id for update;
    select is_public into v_lose_pub from public.worlds where id = v_lose.world_id for update;
  else
    select is_public into v_lose_pub from public.worlds where id = v_lose.world_id for update;
    select is_public into v_win_pub from public.worlds where id = v_win.world_id for update;
  end if;
  if not coalesce(v_win_pub, false) or not coalesce(v_lose_pub, false) then
    raise exception 'World must be public to be judged';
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
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason, ref_id)
      values (v_uid, 'stardust', v_award, v_new_balance, 'duel_vote', p_challenge_id::text);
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
revoke all on function public.cast_duel_vote(uuid, uuid, uuid) from public, anon;
grant execute on function public.cast_duel_vote(uuid, uuid, uuid) to authenticated;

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

  -- Only public worlds remain eligible to win prizes and trophies
  for v_rec in
    select e.*
    from public.challenge_entries e
    join public.worlds w on w.id = e.world_id
    where e.challenge_id = p_challenge_id
      and w.is_public = true
    order by e.elo_rating desc, e.wins desc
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
revoke all on function public.finalize_challenge(uuid) from public, anon;
grant execute on function public.finalize_challenge(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Season Pass fixes (MEDIUM-05)
-- ---------------------------------------------------------------------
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
  select id into v_season_id
    from public.seasons
    where is_active = true and now() between starts_at and ends_at
    order by starts_at desc
    limit 1;
  if v_season_id is null then return; end if;

  insert into public.season_progress (season_id, user_id, xp)
    values (v_season_id, p_user_id, p_xp)
    on conflict (season_id, user_id) do update
      set xp = public.season_progress.xp + excluded.xp,
          updated_at = now();
end;
$$;
revoke all on function public.grant_season_xp(uuid, integer) from public, anon, authenticated;
grant execute on function public.grant_season_xp(uuid, integer) to service_role;

create or replace function public.trg_duel_vote_season_xp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Cap Season XP from duels to rewarded votes (max 10/day = 250 XP/day)
  if coalesce(new.stardust_awarded, 0) > 0 then
    perform public.grant_season_xp(new.voter_id, 25);
  end if;
  return new;
end;
$$;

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
  select * into v_season
    from public.seasons
    where id = p_season_id and is_active = true and now() between starts_at and ends_at;
  if v_season.id is null then raise exception 'Active season not found'; end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then raise exception 'Profile not found'; end if;
  if v_prof.account_frozen then raise exception 'Account is frozen due to an unresolved billing reversal'; end if;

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
revoke all on function public.unlock_season_pass(text) from public, anon;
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
  v_dup_comp integer := 0;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  -- Fix SQL 3-valued logic: explicitly reject NULL p_track
  if p_track is null or p_track not in ('free', 'premium') then
    raise exception 'Invalid reward track';
  end if;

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
    if v_item_key is not null and (v_item_key = any(v_prof.unlocked_items)) then
      v_dup_comp := 100;
      v_sd_reward := v_sd_reward + v_dup_comp;
    end if;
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
    'ai_credits', v_prof.ai_credits,
    'duplicateCompensationStardust', v_dup_comp
  );
end;
$$;
revoke all on function public.claim_season_reward(text, integer, text) from public, anon;
grant execute on function public.claim_season_reward(text, integer, text) to authenticated;

-- ---------------------------------------------------------------------
-- 8. Creator Blueprint Marketplace hardening (HIGH-02 & HIGH-05)
-- ---------------------------------------------------------------------
alter table public.blueprint_purchases
  add column if not exists purchased_snapshot jsonb,
  add column if not exists purchased_title text,
  add column if not exists purchased_creator_username text;

update public.blueprint_purchases bp
  set purchased_snapshot = coalesce(bp.purchased_snapshot, b.snapshot),
      purchased_title = coalesce(bp.purchased_title, b.title),
      purchased_creator_username = coalesce(bp.purchased_creator_username, u.username)
  from public.blueprints b
  join public.profiles u on u.id = b.creator_id
  where b.id = bp.blueprint_id and bp.purchased_snapshot is null;

alter table public.blueprint_purchases alter column blueprint_id drop not null;
alter table public.blueprint_purchases drop constraint if exists blueprint_purchases_blueprint_id_fkey;
alter table public.blueprint_purchases
  add constraint blueprint_purchases_blueprint_id_fkey
  foreign key (blueprint_id) references public.blueprints(id) on delete set null;

alter table public.blueprint_purchases drop constraint if exists blueprint_purchases_buyer_id_fkey;
alter table public.blueprint_purchases
  add constraint blueprint_purchases_buyer_id_fkey
  foreign key (buyer_id) references auth.users(id) on delete cascade;

drop policy if exists "Admins view all blueprints" on public.blueprints;
create policy "Admins view all blueprints"
  on public.blueprints for select
  using (public.is_admin());

drop policy if exists "Admins moderate blueprints" on public.blueprints;
create policy "Admins moderate blueprints"
  on public.blueprints for update
  using (public.is_admin())
  with check (public.is_admin());

create or replace function public.guard_blueprint_row()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_cnt integer;
begin
  if not public.is_api_caller() then
    return new;
  end if;

  if new.snapshot is null or jsonb_typeof(new.snapshot) <> 'object' then
    raise exception 'Invalid blueprint snapshot';
  end if;
  if (new.snapshot ? 'buildings' and jsonb_typeof(new.snapshot->'buildings') <> 'array')
     or (new.snapshot ? 'decorations' and jsonb_typeof(new.snapshot->'decorations') <> 'array')
     or (new.snapshot ? 'islands' and jsonb_typeof(new.snapshot->'islands') <> 'array') then
    raise exception 'Blueprint snapshot arrays must be valid JSON arrays';
  end if;

  if tg_op = 'INSERT' then
    new.sales_count := 0;
    new.created_at := now();
    if new.source_world_id is not null and not exists (
      select 1 from public.worlds w where w.id = new.source_world_id and w.owner_id = new.creator_id
    ) then
      raise exception 'Source world must belong to the creator';
    end if;
    select count(*) into v_cnt from public.blueprints where creator_id = new.creator_id;
    if v_cnt >= 50 then
      raise exception 'Maximum blueprint listing limit reached (50)';
    end if;
  else
    new.id := old.id;
    new.creator_id := old.creator_id;
    new.sales_count := old.sales_count;
    new.created_at := old.created_at;
    if old.creator_id is distinct from auth.uid() then
      -- Admin moderation may only toggle is_published
      if (new.title, new.description, new.kind, new.snapshot, new.price_gems, new.source_world_id)
         is distinct from
         (old.title, old.description, old.kind, old.snapshot, old.price_gems, old.source_world_id) then
        raise exception 'Moderators can only change blueprint publication status';
      end if;
      return new;
    end if;
    if old.sales_count > 0 and new.snapshot is distinct from old.snapshot then
      raise exception 'Published blueprint snapshot cannot be altered after purchases';
    end if;
    if new.source_world_id is distinct from old.source_world_id and new.source_world_id is not null then
      if not exists (
        select 1 from public.worlds w where w.id = new.source_world_id and w.owner_id = new.creator_id
      ) then
        raise exception 'Source world must belong to the creator';
      end if;
    end if;
  end if;

  perform public.validate_world_unlocks(new.creator_id, new.snapshot->'meta'->>'weather', new.snapshot);
  return new;
end;
$$;

drop function if exists public.list_blueprint_catalog();
create or replace function public.list_blueprint_catalog(
  p_limit integer default 50,
  p_offset integer default 0
) returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  with catalog as (
    select
      b.id,
      b.creator_id,
      b.source_world_id,
      b.title,
      b.description,
      b.kind,
      b.price_gems,
      b.sales_count,
      b.is_published,
      b.created_at,
      u.username,
      bp.purchased_snapshot,
      b.snapshot as live_snapshot,
      (b.creator_id = auth.uid() or bp.id is not null) as is_owned
    from public.blueprints b
    join public.profiles u on u.id = b.creator_id
    left join public.blueprint_purchases bp
      on bp.blueprint_id = b.id and bp.buyer_id = auth.uid()
    where b.is_published or b.creator_id = auth.uid() or bp.id is not null

    union all

    -- Preserve buyers' paid blueprints even after the original creator deletes their account (blueprint_id set NULL)
    select
      bp.id as id,
      null::uuid as creator_id,
      null::uuid as source_world_id,
      coalesce(bp.purchased_title, 'Archived Blueprint') as title,
      'Archived purchased blueprint' as description,
      'island'::text as kind,
      bp.price_paid as price_gems,
      1 as sales_count,
      false as is_published,
      bp.purchased_at as created_at,
      coalesce(bp.purchased_creator_username, 'former_creator') as username,
      bp.purchased_snapshot,
      coalesce(bp.purchased_snapshot, '{}'::jsonb) as live_snapshot,
      true as is_owned
    from public.blueprint_purchases bp
    where bp.buyer_id = auth.uid()
      and bp.blueprint_id is null
  )
  select jsonb_build_object(
    'id', c.id,
    'creator_id', c.creator_id,
    'source_world_id', c.source_world_id,
    'title', c.title,
    'description', c.description,
    'kind', c.kind,
    'price_gems', c.price_gems,
    'sales_count', c.sales_count,
    'is_published', c.is_published,
    'created_at', c.created_at,
    'creator_username', c.username,
    'owned', coalesce(c.is_owned, false),
    'snapshot', case when c.is_owned then coalesce(c.purchased_snapshot, c.live_snapshot) else null end,
    'building_count', case when jsonb_typeof(c.live_snapshot->'buildings') = 'array' then jsonb_array_length(c.live_snapshot->'buildings') else 0 end,
    'decoration_count', case when jsonb_typeof(c.live_snapshot->'decorations') = 'array' then jsonb_array_length(c.live_snapshot->'decorations') else 0 end
  )
  from catalog c
  order by c.is_owned desc nulls last, c.sales_count desc, c.id
  limit greatest(1, least(100, coalesce(p_limit, 50)))
  offset greatest(0, coalesce(p_offset, 0))
$$;
revoke all on function public.list_blueprint_catalog(integer, integer) from public;
grant execute on function public.list_blueprint_catalog(integer, integer) to authenticated, anon;

drop function if exists public.purchase_blueprint(uuid);
create or replace function public.purchase_blueprint(
  p_blueprint_id uuid,
  p_expected_price_gems integer default null
) returns jsonb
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
  if p_expected_price_gems is not null and v_bp.price_gems <> p_expected_price_gems then
    raise exception 'Blueprint price has changed';
  end if;
  if exists (select 1 from public.blueprint_purchases where blueprint_id = p_blueprint_id and buyer_id = v_uid) then
    raise exception 'Blueprint already purchased';
  end if;

  if v_uid < v_bp.creator_id then
    select * into v_buyer from public.profiles where id = v_uid for update;
    select * into v_creator from public.profiles where id = v_bp.creator_id for update;
  else
    select * into v_creator from public.profiles where id = v_bp.creator_id for update;
    select * into v_buyer from public.profiles where id = v_uid for update;
  end if;

  if v_buyer.id is null then raise exception 'Profile not found'; end if;
  if v_buyer.account_frozen then raise exception 'Account is frozen due to an unresolved billing reversal'; end if;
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

  insert into public.blueprint_purchases (
    blueprint_id, buyer_id, price_paid, creator_share, platform_fee,
    purchased_snapshot, purchased_title, purchased_creator_username
  ) values (
    v_bp.id, v_uid, v_bp.price_gems, v_creator_share, v_platform_fee,
    v_bp.snapshot, v_bp.title, v_creator.username
  );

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
    'blueprint', to_jsonb(v_bp) || jsonb_build_object('creator_username', v_creator.username)
  );
end;
$$;
revoke all on function public.purchase_blueprint(uuid, integer) from public, anon;
grant execute on function public.purchase_blueprint(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 9. Server-Authoritative Sky Blitz & Legacy Blitz Hardening (CRITICAL-04)
-- ---------------------------------------------------------------------
alter table public.blitz_matches
  add column if not exists started_at timestamptz;

alter table public.blitz_matches drop constraint if exists blitz_matches_theme_len;
alter table public.blitz_matches
  add constraint blitz_matches_theme_len check (char_length(theme_id) between 1 and 48) not valid;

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
  -- Fix regex order: uppercase BEFORE filtering A-Z0-9 so lowercase codes work
  v_code text := regexp_replace(upper(coalesce(p_room_code, '')), '[^A-Z0-9]', '', 'g');
  v_theme text := left(coalesce(nullif(trim(p_theme_id), ''), 'aurora-citadel'), 48);
  v_name text;
  v_recent integer;
  v_match public.blitz_matches%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_code) < 4 or char_length(v_code) > 12 then raise exception 'Invalid room code'; end if;
  select left(display_name, 24) into v_name from public.profiles where id = v_uid for update;
  if v_name is null then raise exception 'Profile not found'; end if;

  select count(*) into v_recent
    from public.blitz_matches
    where host_id = v_uid and created_at > now() - interval '5 minutes';
  if v_recent >= 5 then
    raise exception 'Too many Blitz matches created recently — please wait';
  end if;

  insert into public.blitz_matches (room_code, host_id, theme_id, duration_sec)
    values (v_code, v_uid, v_theme, greatest(60, least(600, coalesce(p_duration_sec, 180))))
    returning * into v_match;

  insert into public.blitz_participants (match_id, user_id, display_name)
    values (v_match.id, v_uid, v_name);

  return to_jsonb(v_match);
end;
$$;
revoke all on function public.create_blitz_match(text, text, integer) from public, anon;
grant execute on function public.create_blitz_match(text, text, integer) to authenticated;

create or replace function public.join_blitz_match_by_code(p_room_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := regexp_replace(upper(coalesce(p_room_code, '')), '[^A-Z0-9]', '', 'g');
  v_match public.blitz_matches%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if char_length(v_code) < 4 or char_length(v_code) > 12 then return null; end if;

  select * into v_match
    from public.blitz_matches
    where room_code = v_code
      and phase in ('lobby', 'building')
      and created_at > now() - interval '2 hours'
    order by created_at desc
    limit 1;

  if v_match.id is null then return null; end if;
  perform public.join_blitz_match(v_match.id);
  return to_jsonb(v_match);
end;
$$;
revoke all on function public.join_blitz_match_by_code(text) from public, anon;
grant execute on function public.join_blitz_match_by_code(text) to authenticated;

create or replace function public.advance_blitz_phase(
  p_match_id uuid,
  p_phase text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.blitz_matches%rowtype;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_phase is null or p_phase not in ('building', 'touring') then
    raise exception 'Invalid blitz phase transition';
  end if;
  select * into v_match from public.blitz_matches where id = p_match_id for update;
  if v_match.id is null then raise exception 'Blitz match not found'; end if;
  if v_match.host_id <> v_uid then raise exception 'Only the match host can change phase'; end if;

  if (v_match.phase = 'lobby' and p_phase = 'building') then
    update public.blitz_matches
      set phase = 'building', started_at = coalesce(started_at, now())
      where id = p_match_id
      returning * into v_match;
  elsif (v_match.phase = 'building' and p_phase = 'touring') then
    update public.blitz_matches
      set phase = 'touring'
      where id = p_match_id
      returning * into v_match;
  elsif v_match.phase = p_phase then
    null;
  else
    raise exception 'Illegal blitz phase transition from % to %', v_match.phase, p_phase;
  end if;

  return to_jsonb(v_match);
end;
$$;
revoke all on function public.advance_blitz_phase(uuid, text) from public, anon;
grant execute on function public.advance_blitz_phase(uuid, text) to authenticated;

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
  v_started timestamptz;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_match from public.blitz_matches where id = p_match_id for update;
  if v_match.id is null then raise exception 'Blitz match not found'; end if;
  if v_match.host_id <> v_uid then raise exception 'Only the match host can finalize'; end if;
  if v_match.phase = 'results' then
    return jsonb_build_object('ok', true, 'alreadyFinalized', true);
  end if;

  -- Enforce minimum elapsed match time (60s) to block 0-second farming loops
  v_started := coalesce(v_match.started_at, v_match.created_at);
  if now() < v_started + interval '60 seconds' then
    raise exception 'Blitz match cannot be finalized before minimum duration (60s)';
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
revoke all on function public.finalize_blitz_match(uuid) from public, anon;
grant execute on function public.finalize_blitz_match(uuid) to authenticated;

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

  -- Enforce 150-second per-player reward cooldown across Blitz matches
  if exists (
    select 1 from public.blitz_rewards
    where user_id = v_uid and created_at > now() - interval '150 seconds'
  ) then
    return jsonb_build_object('stardustAwarded', 0, 'newBalance', v_balance, 'limited', true);
  end if;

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
    -- Tie Season XP to actual rewarded matches (prevents infinite XP after daily cap)
    perform public.grant_season_xp(v_uid, 40);
  end if;

  return jsonb_build_object(
    'stardustAwarded', v_reward,
    'newBalance', v_balance,
    'placement', v_part.placement
  );
end;
$$;
revoke all on function public.claim_server_blitz_reward(uuid) from public, anon;
grant execute on function public.claim_server_blitz_reward(uuid) to authenticated;

create or replace function public.award_blitz_stardust(
  p_placement integer,
  p_participants integer
) returns jsonb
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

  select stardust into v_balance from public.profiles where id = v_uid for update;
  if v_balance is null then raise exception 'Profile not found'; end if;

  if exists (select 1 from public.blitz_rewards
             where user_id = v_uid and created_at > now() - interval '150 seconds') then
    return jsonb_build_object('stardustAwarded', 0, 'newBalance', v_balance, 'limited', true);
  end if;

  select coalesce(sum(amount), 0) into v_today from public.blitz_rewards
    where user_id = v_uid and created_at >= date_trunc('day', now());

  if v_participants < 2 then v_reward := 15;
  elsif v_placement = 1 then v_reward := 80;
  elsif v_placement = 2 then v_reward := 50;
  elsif v_placement = 3 then v_reward := 35;
  else v_reward := 20; end if;

  v_reward := least(v_reward, greatest(0, 400 - v_today));

  insert into public.blitz_rewards (user_id, placement, participants, amount)
    values (v_uid, v_placement, v_participants, v_reward);

  if v_reward > 0 then
    update public.profiles set stardust = stardust + v_reward where id = v_uid returning stardust into v_balance;
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason)
      values (v_uid, 'stardust', v_reward, v_balance, 'blitz_match_reward');
    -- Only grant Season XP when within daily reward cap
    perform public.grant_season_xp(v_uid, 40);
  end if;

  return jsonb_build_object('stardustAwarded', v_reward, 'newBalance', v_balance);
end;
$$;
revoke all on function public.award_blitz_stardust(integer, integer) from public, anon;
grant execute on function public.award_blitz_stardust(integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 10. Magic Wand in-flight credit accounting & failed-attempt release (HIGH-03)
-- ---------------------------------------------------------------------
alter table public.magic_wand_usage
  add column if not exists failed boolean not null default false;

create or replace function public.reserve_magic_wand_attempt()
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
  v_attempts_today integer;
  v_settled_today integer;
  v_inflight_credits integer;
  v_usage_id bigint;
  v_used_paid_credit boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if v_prof.id is null then
    raise exception 'Profile not found';
  end if;
  if v_prof.account_frozen then
    raise exception 'Account is frozen due to an unresolved billing reversal';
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

  select
    count(*),
    count(*) filter (where settled = true or (needs_credit = false and failed = false and created_at > now() - interval '2 minutes')),
    count(*) filter (where needs_credit = true and settled = false and failed = false and created_at > now() - interval '2 minutes')
  into v_attempts_today, v_settled_today, v_inflight_credits
  from public.magic_wand_usage
  where user_id = v_uid and created_at >= date_trunc('day', now());

  if v_attempts_today >= v_day_cap then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'rate_limited_day',
      'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
      'ai_credits', v_prof.ai_credits,
      'used_today', v_attempts_today,
      'limit_per_day', v_day_cap
    );
  end if;

  if v_settled_today >= v_free_day_cap then
    -- Prevent concurrent oversubscription: require free credits > active in-flight reservations
    if (v_prof.ai_credits - v_inflight_credits) <= 0 then
      return jsonb_build_object(
        'allowed', false,
        'reason', 'ai_credits_exhausted',
        'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
        'ai_credits', v_prof.ai_credits,
        'used_today', v_settled_today,
        'limit_per_day', v_day_cap
      );
    end if;
    v_used_paid_credit := true;
  end if;

  insert into public.magic_wand_usage (user_id, needs_credit, settled, failed)
    values (v_uid, v_used_paid_credit, false, false)
    returning id into v_usage_id;

  return jsonb_build_object(
    'allowed', true,
    'usage_id', v_usage_id,
    'used_paid_credit', v_used_paid_credit,
    'ai_credits', v_prof.ai_credits,
    'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
    'used_today', v_settled_today + 1,
    'remaining_today', greatest(0, v_day_cap - (v_attempts_today + 1)),
    'limit_per_day', v_day_cap
  );
end;
$$;
revoke all on function public.reserve_magic_wand_attempt() from public, anon;
grant execute on function public.reserve_magic_wand_attempt() to authenticated;

create or replace function public.release_magic_wand_attempt(p_usage_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Service role required';
  end if;
  update public.magic_wand_usage
    set failed = true
    where id = p_usage_id and settled = false;
end;
$$;
revoke all on function public.release_magic_wand_attempt(bigint) from public, anon, authenticated;
grant execute on function public.release_magic_wand_attempt(bigint) to service_role;

-- Revoke deprecated consume_magic_wand_quota() from clients
revoke all on function public.consume_magic_wand_quota() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 11. Sky Guilds, Sky Bridges & Content Reports hardening (MEDIUM-02/06/07)
-- ---------------------------------------------------------------------
alter table public.sky_guilds
  add column if not exists is_open boolean not null default true;

alter table public.sky_guilds drop constraint if exists sky_guilds_format_check;
alter table public.sky_guilds
  add constraint sky_guilds_format_check check (
    slug ~ '^[a-z0-9-]{3,48}$'
    and char_length(emblem) between 1 and 8
    and crest_color ~ '^#[0-9a-fA-F]{6}$'
  ) not valid;

create or replace function public.guard_sky_guild_row()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.created_at := now();
    else
      new.id := old.id;
      new.owner_id := old.owner_id;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_sky_guild_row on public.sky_guilds;
create trigger trg_guard_sky_guild_row
  before insert or update on public.sky_guilds
  for each row execute function public.guard_sky_guild_row();

drop policy if exists "Admins can moderate sky guilds" on public.sky_guilds;
create policy "Admins can moderate sky guilds"
  on public.sky_guilds for delete
  using (public.is_admin());

create or replace function public.enforce_sky_guild_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_guild public.sky_guilds%rowtype;
  v_world_pub boolean;
  member_count integer;
begin
  select * into v_guild from public.sky_guilds where id = new.guild_id for update;
  if v_guild.id is null then
    raise exception 'Sky Guild not found';
  end if;
  if not v_guild.is_open and v_guild.owner_id <> new.user_id then
    raise exception 'This Sky Guild is closed to new members';
  end if;
  select is_public into v_world_pub from public.worlds where id = new.world_id;
  if not coalesce(v_world_pub, false) and v_guild.owner_id <> new.user_id then
    raise exception 'World must be public to join a Sky Guild';
  end if;

  select count(*) into member_count from public.sky_guild_members where guild_id = new.guild_id;
  if member_count >= 5 then
    raise exception 'Sky Guild เต็มแล้ว (สูงสุด 5 เกาะต่อกิลด์)';
  end if;
  return new;
end;
$$;

-- Prevent bidirectional duplicate sky bridges (A->B and B->A) and private-world targeting
create unique index if not exists idx_sky_bridges_undirected_pair
  on public.sky_bridges (least(from_world_id, to_world_id), greatest(from_world_id, to_world_id));

create or replace function public.guard_sky_bridge()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_today integer;
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.status := 'pending';
      new.created_at := now();
      if not exists (select 1 from public.worlds w where w.id = new.to_world_id and w.is_public = true) then
        raise exception 'Target world must be public';
      end if;
      select count(*) into v_today
        from public.sky_bridges
        where requester_id = auth.uid() and created_at >= date_trunc('day', now());
      if v_today >= 20 then
        raise exception 'Daily bridge request limit reached';
      end if;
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

alter table public.content_reports drop constraint if exists content_reports_resolution_note_len;
alter table public.content_reports
  add constraint content_reports_resolution_note_len check (
    resolution_note is null or char_length(resolution_note) <= 500
  ) not valid;

create or replace function public.guard_content_report()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_today integer;
begin
  if not public.is_api_caller() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'open';
    new.resolution_note := null;
    new.resolved_by := null;
    new.resolved_at := null;
    new.created_at := now();

    perform pg_advisory_xact_lock(hashtext('report:' || coalesce(auth.uid()::text, '')));
    select count(*) into v_today
      from public.content_reports
      where reporter_id = auth.uid() and created_at >= date_trunc('day', now());
    if v_today >= 10 then
      raise exception 'Daily report limit reached';
    end if;
  else
    new.id := old.id;
    new.reporter_id := old.reporter_id;
    new.target_type := old.target_type;
    new.target_id := old.target_id;
    new.reason := old.reason;
    new.created_at := old.created_at;
    if new.status = 'open' then
      new.resolved_by := null;
      new.resolved_at := null;
    else
      new.resolved_by := auth.uid();
      new.resolved_at := now();
    end if;
  end if;
  return new;
end;
$$;

commit;
