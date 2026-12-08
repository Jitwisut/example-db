-- Exercise normal editor, purchase, and role-enforced flows in an isolated transaction.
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
  buyer uuid := '30000000-0000-4000-8000-000000000001';
  seller uuid := '30000000-0000-4000-8000-000000000002';
  oid uuid;
  bp uuid;
  usage_id bigint;
  result jsonb;
  denied boolean;
begin
  insert into public.topup_orders(user_id,package_id,amount_thb_satang,gems_expected,idempotency_key)
    values(buyer,'gems_popular_99',9900,130,'repair-order') returning id into oid;
  update public.topup_packages set gems_amount=900,first_topup_bonus_gems=800 where id='gems_popular_99';

  -- Verify authenticated cannot call service-only reversal/settlement RPCs
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  denied := false;
  begin
    perform public.reconcile_topup_reversal(oid,'forged',4950);
  exception when insufficient_privilege or raise_exception then denied := true; end;
  assert denied, 'authenticated must not call reconcile_topup_reversal';

  -- Run service_role top-up & reversal flows under service_role
  set local role service_role;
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

  -- Seller publishes a blueprint as authenticated
  perform set_config('request.jwt.claim.sub', seller::text, true);
  set local role authenticated;
  insert into public.blueprints(creator_id,title,price_gems,snapshot)
    values(seller,'Fixture',10,'{"buildings":[],"decorations":[]}')
    returning id into bp;

  -- Buyer inspects catalog & purchases under authenticated role
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  assert (select count(*) from public.blueprints where id=bp)=0, 'unowned blueprint must be hidden by RLS';
  select x into result from public.list_blueprint_catalog() x where x->>'id'=bp::text;
  assert result->'snapshot'='null'::jsonb;
  result := public.purchase_blueprint(bp, 10);
  assert result->'blueprint'->>'creator_username'='repair_seller';
  assert (select count(*) from public.blueprints where id=bp)=1, 'owned blueprint must be readable by RLS';
  select x into result from public.list_blueprint_catalog() x where x->>'id'=bp::text;
  assert (result->>'owned')::boolean and result->'snapshot'->'buildings'='[]'::jsonb;

  -- Seed 5 prior settled casts as superuser, then test reserve (authenticated) & settle (service_role)
  reset role;
  insert into public.magic_wand_usage(user_id,created_at,settled) select buyer,now()-interval '2 minutes',true from generate_series(1,5);
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  result := public.reserve_magic_wand_attempt();
  assert (result->>'allowed')::boolean;
  usage_id := (result->>'usage_id')::bigint;

  denied := false;
  begin
    perform public.settle_magic_wand_attempt(usage_id);
  exception when insufficient_privilege or raise_exception then denied := true; end;
  assert denied, 'authenticated must not call settle_magic_wand_attempt';

  reset role;
  assert (select ai_credits from public.profiles where id=buyer)=2;
  set local role service_role;
  assert public.settle_magic_wand_attempt(usage_id);
  assert public.settle_magic_wand_attempt(usage_id);
  reset role;
  assert (select ai_credits from public.profiles where id=buyer)=1;

  perform set_config('request.jwt.claim.sub', buyer::text, true);
  set local role authenticated;
  perform public.award_blitz_stardust(1,2);
  perform public.award_blitz_stardust(1,2);
  reset role;
  assert (select xp from public.season_progress where user_id=buyer)=40;
end;
$$;
rollback;
