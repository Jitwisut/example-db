-- =====================================================================
--  Rollback for migrations/009_creator_marketplace_and_blitz.sql
-- =====================================================================
begin;

drop function if exists public.claim_server_blitz_reward(uuid);
drop function if exists public.finalize_blitz_match(uuid);
drop function if exists public.submit_blitz_vote(uuid, uuid, integer);
drop function if exists public.join_blitz_match(uuid);
drop function if exists public.create_blitz_match(text, text, integer);
drop table if exists public.blitz_votes;
drop table if exists public.blitz_participants;
drop table if exists public.blitz_matches;

drop function if exists public.purchase_blueprint(uuid);
drop trigger if exists trg_guard_blueprint_row on public.blueprints;
drop function if exists public.guard_blueprint_row();
drop table if exists public.blueprint_purchases;
drop table if exists public.blueprints;

-- Restore 007 guard_world_columns (without is_featured_event)
create or replace function public.guard_world_columns()
returns trigger language plpgsql set search_path = public as $$
declare v_slots integer; v_owned integer;
begin
  if public.is_api_caller() then
    if tg_op = 'INSERT' then
      new.elo_rating := 1200; new.crown_rank := null; new.visit_count := 0;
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
        perform public.validate_world_unlocks(old.owner_id, new.weather, new.snapshot);
      end if;
    end if;
  end if;
  return new;
end; $$;

alter table public.worlds drop column if exists is_featured_event;

commit;
