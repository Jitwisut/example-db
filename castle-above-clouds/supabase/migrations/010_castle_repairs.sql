begin;

-- Capture the quoted first-purchase bonus alongside the base grant on each order.
alter table public.topup_orders add column first_bonus_expected integer;
update public.topup_orders o set first_bonus_expected = p.first_topup_bonus_gems
  from public.topup_packages p where p.id = o.package_id;
create function public.snapshot_order_bonus() returns trigger language plpgsql set search_path = public as $$
begin
  if new.first_bonus_expected is null then
    select first_topup_bonus_gems into new.first_bonus_expected from public.topup_packages where id = new.package_id;
  end if;
  return new;
end;
$$;
create trigger snapshot_order_bonus before insert on public.topup_orders for each row execute function public.snapshot_order_bonus();
alter table public.topup_orders alter column first_bonus_expected set not null;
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
  if v_order.status in ('paid','refunded') then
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

  select * into v_prof from public.profiles where id = v_order.user_id for update;
  if v_prof.id is null then
    raise exception 'Profile not found';
  end if;

  if not v_prof.first_topup_claimed then
    v_first_bonus := v_order.first_bonus_expected;
  end if;

  v_total_gems := v_order.gems_expected + v_first_bonus;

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

-- Refund totals on Charges are cumulative. A lost dispute has its own Stripe ID.
alter table public.topup_orders
  add column refunded_satang integer not null default 0,
  add column reversal_target_gems integer not null default 0;
update public.topup_orders set refunded_satang = amount_thb_satang, reversal_target_gems = gems_credited where status = 'refunded';
create table public.topup_lost_disputes (
  dispute_id text primary key,
  order_id uuid not null references public.topup_orders on delete cascade,
  amount_satang integer not null check(amount_satang > 0)
);
alter table public.topup_lost_disputes enable row level security;
revoke all on public.topup_lost_disputes from public, anon, authenticated;

create function public.reconcile_topup_reversal(p_order_id uuid, p_event_id text,
  p_amount_satang integer, p_dispute_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o public.topup_orders%rowtype;
  loss bigint;
  target integer;
  deduction integer;
  balance integer;
begin
  select * into strict o from public.topup_orders where id=p_order_id for update;
  if o.status not in ('paid','refunded') then raise exception 'Order has not settled'; end if;
  if p_amount_satang is null or p_amount_satang < 0 or p_amount_satang > o.amount_thb_satang then
    raise exception 'Invalid reversal amount';
  end if;
  if p_dispute_id is null then
    o.refunded_satang := greatest(o.refunded_satang,p_amount_satang);
  else
    insert into public.topup_lost_disputes values(p_dispute_id,o.id,p_amount_satang) on conflict do nothing;
  end if;
  select least(o.amount_thb_satang, o.refunded_satang + coalesce(sum(amount_satang),0)) into loss
    from public.topup_lost_disputes where order_id=o.id;
  target := floor(o.gems_credited::numeric * loss / o.amount_thb_satang);
  select gems into strict balance from public.profiles where id=o.user_id for update;
  deduction := least(balance, greatest(0,target-o.reversal_target_gems));
  if deduction > 0 then
    update public.profiles set gems=gems-deduction where id=o.user_id returning gems into balance;
    insert into public.wallet_ledger(user_id,currency,delta,balance_after,reason,ref_id,metadata)
      values(o.user_id,'gems',-deduction,balance,'topup_refund',o.id::text,jsonb_build_object('eventId',p_event_id));
  end if;
  update public.topup_orders set refunded_satang=o.refunded_satang, reversal_target_gems=target,
    status=case when loss=amount_thb_satang then 'refunded' else 'paid' end where id=o.id;
  return jsonb_build_object('ok',true,'gemsDeducted',deduction,'newGemsBalance',balance,'idempotent',target=o.reversal_target_gems);
end;
$$;
revoke all on function public.reconcile_topup_reversal(uuid,text,integer,text) from public, anon, authenticated;
grant execute on function public.reconcile_topup_reversal(uuid,text,integer,text) to service_role;

create or replace function public.refund_topup_order(p_order_id uuid, p_provider_event_id text) returns jsonb
language sql security definer set search_path = public as $$
  select public.reconcile_topup_reversal(id,p_provider_event_id,amount_thb_satang) from public.topup_orders where id=p_order_id
$$;

-- Only entitled users may read a full blueprint directly. The catalog supplies preview counts.
drop policy "Published blueprints or own blueprints are readable" on public.blueprints;
-- The purchases policy references blueprints. Check the current buyer without
-- re-entering that policy when Postgres evaluates a blueprint row.
create function public.owns_blueprint_purchase(p_blueprint_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.blueprint_purchases
    where blueprint_id=p_blueprint_id and buyer_id=auth.uid())
$$;
revoke all on function public.owns_blueprint_purchase(uuid) from public;
grant execute on function public.owns_blueprint_purchase(uuid) to anon,authenticated;
create policy "Owned blueprints are readable" on public.blueprints for select using (
  creator_id=auth.uid() or public.owns_blueprint_purchase(id)
);
create function public.list_blueprint_catalog() returns setof jsonb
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
grant execute on function public.list_blueprint_catalog() to authenticated,anon;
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
    'blueprint', to_jsonb(v_bp) || jsonb_build_object('creator_username',v_creator.username)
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

  perform public.grant_season_xp(v_uid,40);
  return jsonb_build_object('stardustAwarded', v_reward, 'newBalance', v_balance);
end;
$$;

alter table public.magic_wand_usage
  add column needs_credit boolean not null default false,
  add column settled boolean not null default true;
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
  v_today integer;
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
    v_used_paid_credit := true;
  end if;

  insert into public.magic_wand_usage (user_id, needs_credit, settled) values (v_uid,v_used_paid_credit,false) returning id into v_usage_id;

  return jsonb_build_object(
    'allowed', true,
    'usage_id',v_usage_id,
    'used_paid_credit', v_used_paid_credit,
    'ai_credits', v_prof.ai_credits,
    'unlocked_items', coalesce(v_prof.unlocked_items, '{}'::text[]),
    'used_today', v_today + 1,
    'remaining_today', greatest(0, v_day_cap - (v_today + 1)),
    'limit_per_day', v_day_cap
  );
end;
$$;

revoke all on function public.reserve_magic_wand_attempt() from public,anon;
grant execute on function public.reserve_magic_wand_attempt() to authenticated;
create function public.settle_magic_wand_attempt(p_usage_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare attempt public.magic_wand_usage%rowtype; balance integer;
begin
  select * into strict attempt from public.magic_wand_usage where id=p_usage_id for update;
  if attempt.settled then return true; end if;
  if attempt.needs_credit then
    update public.profiles set ai_credits=ai_credits-1 where id=attempt.user_id and ai_credits>0 returning ai_credits into balance;
    if not found then return false; end if;
    insert into public.wallet_ledger(user_id,currency,delta,balance_after,reason,ref_id)
      values(attempt.user_id,'ai_credits',-1,balance,'magic_wand_ai',attempt.id::text);
  end if;
  update public.magic_wand_usage set settled=true where id=p_usage_id;
  return true;
end;
$$;
revoke all on function public.settle_magic_wand_attempt(bigint) from public,anon,authenticated;
grant execute on function public.settle_magic_wand_attempt(bigint) to service_role;
commit;
