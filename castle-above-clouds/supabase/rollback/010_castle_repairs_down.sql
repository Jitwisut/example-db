begin;
drop function if exists public.settle_magic_wand_attempt(bigint);
drop function if exists public.reserve_magic_wand_attempt();
alter table public.magic_wand_usage drop column if exists needs_credit, drop column if exists settled;
drop function if exists public.list_blueprint_catalog();
drop policy if exists "Owned blueprints are readable" on public.blueprints;
drop function if exists public.owns_blueprint_purchase(uuid);
drop policy if exists "Published blueprints or own blueprints are readable" on public.blueprints;
create policy "Published blueprints or own blueprints are readable" on public.blueprints for select using (is_published or creator_id=auth.uid());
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

drop function if exists public.reconcile_topup_reversal(uuid,text,integer,text);
drop table if exists public.topup_lost_disputes;
drop trigger if exists snapshot_order_bonus on public.topup_orders;
drop function if exists public.snapshot_order_bonus();
alter table public.topup_orders drop column if exists first_bonus_expected, drop column if exists refunded_satang, drop column if exists reversal_target_gems;
commit;
