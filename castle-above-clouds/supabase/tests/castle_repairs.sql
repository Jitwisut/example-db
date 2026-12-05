-- Exercise normal editor and purchase flows in an isolated transaction.
begin;
insert into auth.users(id) values ('30000000-0000-4000-8000-000000000001'),('30000000-0000-4000-8000-000000000002');
insert into public.profiles(id,username,display_name,ai_credits) values
  ('30000000-0000-4000-8000-000000000001','repair_buyer','Buyer',2),
  ('30000000-0000-4000-8000-000000000002','repair_seller','Seller',0);
set local request.jwt.claim.sub = '30000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.worlds(owner_id,slug,title,snapshot) values
  (auth.uid(),'repair-first','First','{}'),(auth.uid(),'repair-second','Second','{}');
update public.worlds set title='Edited',slug='repair-renamed' where slug='repair-first';
do $$begin
  assert (select count(*) from public.worlds where slug='repair-renamed' and title='Edited')=1;
end$$;
reset role;
do $$
declare
  buyer uuid := auth.uid();
  oid uuid;
  bp uuid;
  usage_id bigint;
  result jsonb;
begin
  insert into public.topup_orders(user_id,package_id,amount_thb_satang,gems_expected,idempotency_key)
    values(buyer,'gems_popular_99',9900,130,'repair-order') returning id into oid;
  update public.topup_packages set gems_amount=900,first_topup_bonus_gems=800 where id='gems_popular_99';
  result := public.credit_topup_order(oid,'repair-payment');
  assert (result->>'gemsCredited')::int=160;
  result := public.reconcile_topup_reversal(oid,'repair-half',4950);
  assert (result->>'gemsDeducted')::int=80;
  result := public.reconcile_topup_reversal(oid,'repair-half-retry',4950);
  assert (result->>'gemsDeducted')::int=0;
  result := public.reconcile_topup_reversal(oid,'repair-loss',2475,'repair-dispute');
  assert (result->>'gemsDeducted')::int=40;
  result := public.reconcile_topup_reversal(oid,'repair-loss-retry',2475,'repair-dispute');
  assert (result->>'gemsDeducted')::int=0;

  insert into public.blueprints(creator_id,title,price_gems,snapshot)
    values('30000000-0000-4000-8000-000000000002','Fixture',10,'{"buildings":[],"decorations":[]}')
    returning id into bp;
  select x into result from public.list_blueprint_catalog() x where x->>'id'=bp::text;
  assert result->'snapshot'='null'::jsonb;
  result := public.purchase_blueprint(bp);
  assert result->'blueprint'->>'creator_username'='repair_seller';
  select x into result from public.list_blueprint_catalog() x where x->>'id'=bp::text;
  assert (result->>'owned')::boolean and result->'snapshot'->'buildings'='[]'::jsonb;

  insert into public.magic_wand_usage(user_id,created_at) select buyer,now()-interval '2 minutes' from generate_series(1,5);
  result := public.reserve_magic_wand_attempt();
  assert (result->>'allowed')::boolean;
  usage_id := (result->>'usage_id')::bigint;
  assert (select ai_credits from public.profiles where id=buyer)=2;
  assert public.settle_magic_wand_attempt(usage_id);
  assert public.settle_magic_wand_attempt(usage_id);
  assert (select ai_credits from public.profiles where id=buyer)=1;

  perform public.award_blitz_stardust(1,2);
  perform public.award_blitz_stardust(1,2);
  assert (select xp from public.season_progress where user_id=buyer)=40;
end;
$$;
rollback;
