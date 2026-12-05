-- =====================================================================
--  Rollback for migrations/006_production_scale_and_trust.sql
-- =====================================================================
begin;

drop function if exists public.delete_my_account_data();
drop trigger if exists trg_guard_content_report on public.content_reports;
drop function if exists public.guard_content_report();
drop table if exists public.content_reports;

drop trigger if exists trg_guard_guest_lantern_rate on public.guest_lanterns;
drop function if exists public.guard_guest_lantern_rate();
drop table if exists public.world_visit_burst;

create or replace function public.increment_world_visit(p_world_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.worlds
  set visit_count = visit_count + 1
  where id = p_world_id and is_public = true;
end;
$$;

drop function if exists public.pick_duel_matchup(uuid, text[]);
drop function if exists public.list_public_worlds_summary(text, integer);

alter table public.worlds drop column if exists thumbnail_url;

commit;
