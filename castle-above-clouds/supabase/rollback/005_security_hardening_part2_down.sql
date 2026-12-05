-- =====================================================================
--  Rollback for migrations/005_security_hardening_part2.sql
--  Restores the 004 trigger bodies and drops the tables/columns/RPCs
--  introduced in 005. Emergency use only: re-opens CAC-020, CAC-021,
--  CAC-029 DB quota, and CAC-039.
-- =====================================================================
begin;

drop function if exists public.consume_magic_wand_quota();
drop table if exists public.magic_wand_usage;
drop function if exists public.create_sky_guild(text, text, text, text, uuid);

-- Restore 004 guard_world_columns (without validate_world_unlocks)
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
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Restore 004 guard_challenge_entry (without server budget/frozen snapshot)
create or replace function public.guard_challenge_entry()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_world_owner uuid;
  v_world_elo integer;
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

  select c.status into v_status from public.challenges c where c.id = new.challenge_id;
  if v_status is distinct from 'active' then
    raise exception 'This contest is not accepting entries';
  end if;

  select w.owner_id, w.elo_rating into v_world_owner, v_world_elo
    from public.worlds w where w.id = new.world_id;
  if v_world_owner is distinct from auth.uid() then
    raise exception 'You can only enter your own world';
  end if;

  if tg_op = 'INSERT' then
    new.elo_rating := coalesce(v_world_elo, 1200);
    new.wins := 0;
    new.losses := 0;
    new.matches := 0;
    new.submitted_at := now();
  end if;
  return new;
end;
$$;

drop function if exists public.validate_world_unlocks(uuid, text, jsonb);

alter table public.challenge_entries
  drop column if exists submitted_snapshot,
  drop column if exists submitted_weather,
  drop column if exists submitted_stats;

commit;
