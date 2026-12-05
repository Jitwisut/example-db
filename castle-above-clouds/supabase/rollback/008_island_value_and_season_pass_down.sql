-- =====================================================================
--  Rollback for migrations/008_island_value_and_season_pass.sql
-- =====================================================================
begin;

drop trigger if exists trg_duel_vote_season_xp on public.duel_votes;
drop function if exists public.trg_duel_vote_season_xp();
drop function if exists public.claim_season_reward(text, integer, text);
drop function if exists public.unlock_season_pass(text);
drop function if exists public.grant_season_xp(uuid, integer);
drop table if exists public.season_progress;
drop table if exists public.seasons;

drop table if exists public.world_trophies;
alter table public.worlds drop constraint if exists worlds_gift_meta_size;
alter table public.worlds drop column if exists gift_meta;

drop function if exists public.release_premium_lantern(uuid, text, text, text, text);
alter table public.guest_lanterns
  drop column if exists tier,
  drop column if exists gems_spent,
  drop column if exists creator_reward_stardust;

-- Restore 006 guard_guest_lantern_rate
create or replace function public.guard_guest_lantern_rate()
returns trigger language plpgsql set search_path = public as $$
declare v_recent integer;
begin
  if not public.is_api_caller() then return new; end if;
  select count(*) into v_recent from public.guest_lanterns where world_id = new.world_id and created_at > now() - interval '1 minute';
  if v_recent >= 8 then raise exception 'Too many lanterns released recently — please wait a moment'; end if;
  return new;
end; $$;

-- Restore 004 finalize_challenge
create or replace function public.finalize_challenge(p_challenge_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_ch public.challenges%rowtype; v_rec record;
  v_rank integer := 0; v_winner_world uuid := null; v_payout integer;
begin
  if not coalesce((select is_admin from public.profiles where id = v_uid), false) then raise exception 'Admin privileges required'; end if;
  select * into v_ch from public.challenges where id = p_challenge_id for update;
  if v_ch.id is null then raise exception 'Challenge not found'; end if;
  if v_ch.status = 'completed' then raise exception 'Contest already finalised'; end if;
  update public.worlds set crown_rank = null where crown_rank is not null;
  for v_rec in select * from public.challenge_entries where challenge_id = p_challenge_id order by elo_rating desc, wins desc limit 3 loop
    v_rank := v_rank + 1;
    if v_rank = 1 then v_winner_world := v_rec.world_id; v_payout := 300;
    elsif v_rank = 2 then v_payout := 200;
    else v_payout := 120; end if;
    update public.worlds set crown_rank = v_rank where id = v_rec.world_id;
    update public.profiles set stardust = stardust + v_payout, badges = array_append(badges, format('Top #%s · %s', v_rank, v_ch.title)) where id = v_rec.owner_id;
  end loop;
  update public.challenges set status = 'completed', winner_world_id = v_winner_world where id = p_challenge_id;
  return jsonb_build_object('ok', true, 'winner_world_id', v_winner_world, 'awarded', v_rank);
end; $$;

commit;
