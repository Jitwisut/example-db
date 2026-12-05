-- =====================================================================
--  Castle Above Clouds · 006 Production scale, matchmaking & trust
--
--  Closes Phase 1 production readiness gaps:
--    - CAC-025: Lightweight summary RPC (list_public_worlds_summary) &
--               Supabase Storage thumbnail_url column
--    - CAC-022 / CAC-025: Server-side duel matchmaking RPC (pick_duel_matchup)
--               so clients never download all contest worlds or cherry-pick pairs
--    - CAC-030: Burst rate limits on anonymous guest_lanterns & visit counts
--    - CAC-028: UGC content_reports moderation queue + PDPA delete_my_account_data()
--
--  Non-destructive, idempotent, API-compatible.
--  Rollback: supabase/rollback/006_production_scale_and_trust_down.sql
-- =====================================================================

-- 1. Storage-backed thumbnail URL on worlds (avoids storing 20-250 KB base64 inline)
alter table public.worlds
  add column if not exists thumbnail_url text;

-- 2. CAC-025: Lightweight summary listing (omits snapshot & action_log payloads)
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
      case when p_sort = 'elo' then w.elo_rating end desc nulls last,
      case when p_sort = 'popular' then w.visit_count end desc nulls last,
      w.updated_at desc
    limit v_lim
  ) sub;

  return v_out;
end;
$$;

grant execute on function public.list_public_worlds_summary(text, integer) to anon, authenticated;

-- 3. CAC-022 / CAC-025: Server-side Blind 1v1 Duel matchup selector
--    Returns only the 2 chosen entries (with frozen submitted_snapshot),
--    excluding the caller's own world and any pair already judged in the last 24h.
create or replace function public.pick_duel_matchup(
  p_challenge_id uuid,
  p_exclude_pairs text[] default '{}'::text[]
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_ch public.challenges%rowtype;
  v_pair record;
  v_entry_a jsonb;
  v_entry_b jsonb;
  v_flip boolean := (random() < 0.5);
begin
  select * into v_ch from public.challenges where id = p_challenge_id;
  if v_ch.id is null then
    return null;
  end if;

  with eligible as (
    select
      e.id, e.challenge_id, e.world_id, e.owner_id,
      e.elo_rating, e.wins, e.losses, e.matches, e.submitted_at,
      coalesce(e.submitted_snapshot, w.snapshot) as eff_snapshot,
      coalesce(e.submitted_weather, w.weather) as eff_weather,
      coalesce(e.submitted_stats, w.stats) as eff_stats,
      w.slug, w.title, w.is_public, w.visit_count, w.crown_rank,
      w.thumbnail_url, w.thumbnail_data_url, w.created_at as w_created_at, w.updated_at as w_updated_at,
      p.username, p.display_name
    from public.challenge_entries e
    join public.worlds w on w.id = e.world_id
    join public.profiles p on p.id = e.owner_id
    where e.challenge_id = p_challenge_id
      and w.is_public = true
      and (v_uid is null or e.owner_id <> v_uid)
  ),
  pairs as (
    select
      a.id as id_a,
      b.id as id_b,
      (case
        when (least(a.id::text, b.id::text) || '::' || greatest(a.id::text, b.id::text)) = any(coalesce(p_exclude_pairs, '{}'::text[]))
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

  select jsonb_build_object(
    'id', e.id,
    'challenge_id', e.challenge_id,
    'world_id', e.world_id,
    'owner_id', e.owner_id,
    'elo_rating', e.elo_rating,
    'wins', e.wins,
    'losses', e.losses,
    'matches', e.matches,
    'submitted_at', e.submitted_at,
    'world', jsonb_build_object(
      'id', w.id,
      'owner_id', w.owner_id,
      'owner_username', p.username,
      'owner_display_name', p.display_name,
      'slug', w.slug,
      'title', w.title,
      'weather', coalesce(e.submitted_weather, w.weather),
      'snapshot', coalesce(e.submitted_snapshot, w.snapshot),
      'action_log', '[]'::jsonb,
      'stats', coalesce(e.submitted_stats, w.stats),
      'thumbnail_url', w.thumbnail_url,
      'thumbnail_data_url', w.thumbnail_data_url,
      'is_public', w.is_public,
      'visit_count', w.visit_count,
      'elo_rating', w.elo_rating,
      'crown_rank', w.crown_rank,
      'created_at', w.created_at,
      'updated_at', w.updated_at
    )
  ) into v_entry_a
  from public.challenge_entries e
  join public.worlds w on w.id = e.world_id
  join public.profiles p on p.id = e.owner_id
  where e.id = case when v_flip then v_pair.id_b else v_pair.id_a end;

  select jsonb_build_object(
    'id', e.id,
    'challenge_id', e.challenge_id,
    'world_id', e.world_id,
    'owner_id', e.owner_id,
    'elo_rating', e.elo_rating,
    'wins', e.wins,
    'losses', e.losses,
    'matches', e.matches,
    'submitted_at', e.submitted_at,
    'world', jsonb_build_object(
      'id', w.id,
      'owner_id', w.owner_id,
      'owner_username', p.username,
      'owner_display_name', p.display_name,
      'slug', w.slug,
      'title', w.title,
      'weather', coalesce(e.submitted_weather, w.weather),
      'snapshot', coalesce(e.submitted_snapshot, w.snapshot),
      'action_log', '[]'::jsonb,
      'stats', coalesce(e.submitted_stats, w.stats),
      'thumbnail_url', w.thumbnail_url,
      'thumbnail_data_url', w.thumbnail_data_url,
      'is_public', w.is_public,
      'visit_count', w.visit_count,
      'elo_rating', w.elo_rating,
      'crown_rank', w.crown_rank,
      'created_at', w.created_at,
      'updated_at', w.updated_at
    )
  ) into v_entry_b
  from public.challenge_entries e
  join public.worlds w on w.id = e.world_id
  join public.profiles p on p.id = e.owner_id
  where e.id = case when v_flip then v_pair.id_a else v_pair.id_b end;

  return jsonb_build_object(
    'challenge', to_jsonb(v_ch),
    'entryA', v_entry_a,
    'entryB', v_entry_b
  );
end;
$$;

grant execute on function public.pick_duel_matchup(uuid, text[]) to anon, authenticated;

-- 4. CAC-030: Burst rate limits on anonymous guest_lanterns & visit increments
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

drop trigger if exists trg_guard_guest_lantern_rate on public.guest_lanterns;
create trigger trg_guard_guest_lantern_rate
  before insert on public.guest_lanterns
  for each row execute function public.guard_guest_lantern_rate();

create table if not exists public.world_visit_burst (
  world_id uuid not null references public.worlds(id) on delete cascade,
  minute_bucket timestamptz not null,
  hits integer not null default 1,
  primary key (world_id, minute_bucket)
);

alter table public.world_visit_burst enable row level security;
revoke all on public.world_visit_burst from anon, authenticated;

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
  insert into public.world_visit_burst (world_id, minute_bucket, hits)
    values (p_world_id, v_bucket, 1)
    on conflict (world_id, minute_bucket) do update
      set hits = public.world_visit_burst.hits + 1
    returning hits into v_hits;

  -- Cap visit count bursts per world at 60/min to deter automated popularity pumping
  if v_hits <= 60 then
    update public.worlds
      set visit_count = visit_count + 1
      where id = p_world_id and is_public = true;
  end if;
end;
$$;

grant execute on function public.increment_world_visit(uuid) to anon, authenticated;

-- 5. CAC-028: UGC Content Reports & PDPA account data deletion
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('world', 'lantern', 'guild', 'blueprint')),
  target_id text not null check (char_length(target_id) between 1 and 80),
  reason text not null check (char_length(reason) between 3 and 300),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution_note text,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_content_reports_status on public.content_reports(status, created_at desc);
create index if not exists idx_content_reports_reporter on public.content_reports(reporter_id, created_at desc);

alter table public.content_reports enable row level security;

drop policy if exists "Reporters view own reports or admins view all" on public.content_reports;
create policy "Reporters view own reports or admins view all"
  on public.content_reports for select
  using (auth.uid() = reporter_id or public.is_admin());

drop policy if exists "Authenticated users submit content reports" on public.content_reports;
create policy "Authenticated users submit content reports"
  on public.content_reports for insert
  with check (auth.uid() = reporter_id);

drop policy if exists "Only admins resolve content reports" on public.content_reports;
create policy "Only admins resolve content reports"
  on public.content_reports for update
  using (public.is_admin())
  with check (public.is_admin());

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
    new.resolved_by := auth.uid();
    new.resolved_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_content_report on public.content_reports;
create trigger trg_guard_content_report
  before insert or update on public.content_reports
  for each row execute function public.guard_content_report();

-- PDPA Right to Erasure: removes the authenticated user's profile & cascaded worlds/data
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

  delete from public.guest_lanterns where author_user_id = v_uid;
  delete from public.profiles where id = v_uid;

  return jsonb_build_object('deleted', true, 'worldsRemoved', v_worlds);
end;
$$;

revoke execute on function public.delete_my_account_data() from public, anon;
grant execute on function public.delete_my_account_data() to authenticated;
