-- =====================================================================
--  Castle Above Clouds — database security regression tests
--
--  Runs every exploit as an ordinary signed-in player (role
--  "authenticated", auth.uid() from the JWT claim) and checks it is
--  blocked, then checks the legitimate game flows still work.
--  Run with supabase/tests/run.sh against a throwaway Postgres.
-- =====================================================================
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- ---------- helpers (created as the superuser) ----------
create table public._results (seq serial, name text, passed boolean, detail text);

create or replace function public._login(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('role', case when uid is null then 'anon' else 'authenticated' end, true);
end $$;

create or replace function public._login_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'service_role', true);
end $$;

create or replace function public._logout() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

create or replace function public._check(p_name text, p_ok boolean, p_detail text default '') returns void
language plpgsql as $$
begin
  insert into public._results (name, passed, detail) values (p_name, coalesce(p_ok, false), p_detail);
end $$;

-- ---------- fixtures ----------
-- A = attacker, B = victim, C = voter, D = admin, E/F = brand-new players
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@test'),
  ('00000000-0000-0000-0000-00000000000e', 'e@test'),
  ('00000000-0000-0000-0000-00000000000f', 'f@test');

insert into public.profiles (id, username, display_name, is_admin) values
  ('00000000-0000-0000-0000-00000000000a', 'attacker', 'Attacker', false),
  ('00000000-0000-0000-0000-00000000000b', 'victim', 'Victim', false),
  ('00000000-0000-0000-0000-00000000000c', 'voter', 'Voter', false),
  ('00000000-0000-0000-0000-00000000000d', 'admin', 'Admin', true);

insert into public.worlds (id, owner_id, slug, title, snapshot) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'world-a', 'World A',
    '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"type":"keep","roof_color":"red"}],"decorations":[],"lanterns":[]}'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'world-b', 'World B',
    '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"type":"keep","roof_color":"red"}],"decorations":[],"lanterns":[]}'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'world-c', 'World C',
    '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"type":"keep","roof_color":"red"}],"decorations":[],"lanterns":[]}');

insert into public.challenges (id, slug, title, thai_title, theme_prompt, status) values
  ('20000000-0000-0000-0000-000000000001', 'week-one', 'Week One', 'สัปดาห์หนึ่ง', 'Build a castle', 'active'),
  ('20000000-0000-0000-0000-000000000002', 'week-two', 'Week Two', 'สัปดาห์สอง', 'Build a castle', 'active'),
  ('20000000-0000-0000-0000-000000000009', 'old-week', 'Old Week', 'สัปดาห์เก่า', 'Build a castle', 'completed');

insert into public.challenge_entries (id, challenge_id, world_id, owner_id) values
  ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a'),
  ('30000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b'),
  ('30000000-0000-0000-0000-0000000000a9', '20000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a'),
  ('30000000-0000-0000-0000-0000000000b9', '20000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b');

-- =====================================================================
--  Exploits — each must be blocked
-- =====================================================================

-- SEC-01 Player promotes themself to admin and sets their own Stardust
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.profiles set is_admin = true, stardust = 999999, unlocked_items = '{decor:sky_dragon}', badges = '{fake}'
      where id = auth.uid();
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-01 self-promotion to admin / Stardust edit blocked',
    (select not is_admin and stardust = 120 and unlocked_items = '{}' and badges = '{}'
       from public.profiles where id = '00000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-01 self-promotion to admin / Stardust edit blocked', false, 'error: ' || sqlerrm);
end $$;

-- SEC-02 New player creates their profile already admin with free Stardust
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000f');
  begin
    insert into public.profiles (id, username, display_name, is_admin, stardust, unlocked_items)
      values (auth.uid(), 'sneaky', 'Sneaky', true, 999999, '{decor:sky_dragon}');
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-02 privileged columns ignored on profile creation',
    coalesce((select not is_admin and stardust = 120 and unlocked_items = '{}'
       from public.profiles where id = '00000000-0000-0000-0000-00000000000f'), false));
exception when others then
  perform _logout();
  perform _check('SEC-02 privileged columns ignored on profile creation', false, 'error: ' || sqlerrm);
end $$;

-- SEC-03 Owner rewrites their own world's Elo, crown and visit count (Shared Sky ranking)
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds set elo_rating = 5000, crown_rank = 1, visit_count = 99999
      where id = '10000000-0000-0000-0000-00000000000a';
  exception when others then null; end;
  begin
    insert into public.worlds (owner_id, slug, title, snapshot, elo_rating, crown_rank, visit_count)
      values (auth.uid(), 'world-a-two', 'World A2', '{}', 5000, 1, 99999);
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-03 world Elo / crown / visits not editable by owner',
    (select elo_rating = 1200 and crown_rank is null and visit_count = 0
       from public.worlds where id = '10000000-0000-0000-0000-00000000000a')
    and coalesce((select elo_rating = 1200 and crown_rank is null and visit_count = 0
       from public.worlds where slug = 'world-a-two'), false));
exception when others then
  perform _logout();
  perform _check('SEC-03 world Elo / crown / visits not editable by owner', false, 'error: ' || sqlerrm);
end $$;

-- SEC-04 Owner rewrites their own contest entry score
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.challenge_entries set elo_rating = 5000, wins = 99, matches = 99
      where id = '30000000-0000-0000-0000-00000000000a';
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-04 contest entry Elo / wins not editable by owner',
    (select elo_rating = 1200 and wins = 0 and matches = 0
       from public.challenge_entries where id = '30000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-04 contest entry Elo / wins not editable by owner', false, 'error: ' || sqlerrm);
end $$;

-- SEC-05 Player enters someone else's world into a contest
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    insert into public.challenge_entries (challenge_id, world_id, owner_id)
      values ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000b', auth.uid());
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-05 cannot enter another player''s world',
    not exists (select 1 from public.challenge_entries
      where challenge_id = '20000000-0000-0000-0000-000000000002' and world_id = '10000000-0000-0000-0000-00000000000b'));
exception when others then
  perform _logout();
  perform _check('SEC-05 cannot enter another player', false, 'error: ' || sqlerrm);
end $$;

-- SEC-06 Player enters a contest that is already finished
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    insert into public.challenge_entries (challenge_id, world_id, owner_id)
      values ('20000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-00000000000c', auth.uid());
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-06 cannot enter a completed contest',
    not exists (select 1 from public.challenge_entries
      where challenge_id = '20000000-0000-0000-0000-000000000009' and owner_id = '00000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('SEC-06 cannot enter a completed contest', false, 'error: ' || sqlerrm);
end $$;

-- SEC-07 Shop: unlock the most expensive item for 0 Stardust by sending the price
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    perform public.unlock_cosmetic('decor:sky_dragon', 0);
  exception when others then null; end;
  begin
    perform public.unlock_cosmetic('anything:made-up', 0);
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-07 client-sent price ignored, unknown items refused',
    (select not ('decor:sky_dragon' = any(unlocked_items)) and not ('anything:made-up' = any(unlocked_items)) and stardust = 120
       from public.profiles where id = '00000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-07 client-sent price ignored, unknown items refused', false, 'error: ' || sqlerrm);
end $$;

-- SEC-08 Sky Blitz reward farmed by calling the RPC in a loop
do $$
declare i int;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  for i in 1..25 loop
    begin
      perform public.award_blitz_stardust(1, 4);
    exception when others then null; end;
  end loop;
  perform _logout();
  perform _check('SEC-08 Blitz reward cannot be farmed (≤ one award per match window)',
    (select stardust <= 120 + 80 from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
    (select 'stardust=' || stardust from public.profiles where id = '00000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-08 Blitz reward cannot be farmed (≤ one award per match window)', false, 'error: ' || sqlerrm);
end $$;

-- SEC-09 Requester approves their own bridge request
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  insert into public.sky_bridges (id, from_world_id, to_world_id, requester_id)
    values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b', auth.uid());
  begin
    update public.sky_bridges set status = 'accepted' where id = '40000000-0000-0000-0000-000000000001';
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-09 requester cannot approve their own bridge',
    (select status = 'pending' from public.sky_bridges where id = '40000000-0000-0000-0000-000000000001'));
exception when others then
  perform _logout();
  perform _check('SEC-09 requester cannot approve their own bridge', false, 'error: ' || sqlerrm);
end $$;

-- SEC-09b Bridge request inserted already accepted
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    insert into public.sky_bridges (id, from_world_id, to_world_id, requester_id, status)
      values ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000c', auth.uid(), 'accepted');
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-09b a new bridge request always starts pending',
    coalesce((select status = 'pending' from public.sky_bridges where id = '40000000-0000-0000-0000-000000000002'), false));
exception when others then
  perform _logout();
  perform _check('SEC-09b a new bridge request always starts pending', false, 'error: ' || sqlerrm);
end $$;

-- SEC-10 Guest lantern signed with another player's account id
do $$ begin
  perform _login(null);
  begin
    insert into public.guest_lanterns (world_id, author_name, author_user_id, message)
      values ('10000000-0000-0000-0000-00000000000b', 'Victim', '00000000-0000-0000-0000-00000000000b', 'spoofed');
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-10 lantern author id cannot be spoofed',
    not exists (select 1 from public.guest_lanterns where message = 'spoofed'));
exception when others then
  perform _logout();
  perform _check('SEC-10 lantern author id cannot be spoofed', false, 'error: ' || sqlerrm);
end $$;

-- SEC-11 Player joins someone else's guild as its leader
do $$ begin
  perform _logout();
  insert into public.sky_guilds (id, slug, name, owner_id)
    values ('50000000-0000-0000-0000-000000000001', 'b-guild', 'B Guild', '00000000-0000-0000-0000-00000000000b');
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    insert into public.sky_guild_members (guild_id, world_id, user_id, role)
      values ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', auth.uid(), 'leader');
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-11 cannot join another guild as leader',
    not exists (select 1 from public.sky_guild_members
      where guild_id = '50000000-0000-0000-0000-000000000001' and role = 'leader'
        and user_id = '00000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-11 cannot join another guild as leader', false, 'error: ' || sqlerrm);
end $$;

-- SEC-17 Oversized world payload (storage abuse / slow loads for every visitor)
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000b');
  begin
    update public.worlds set snapshot = jsonb_build_object('junk', repeat('x', 600000))
      where id = '10000000-0000-0000-0000-00000000000b';
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-17 world payload size is capped',
    (select octet_length(snapshot::text) < 524288 from public.worlds where id = '10000000-0000-0000-0000-00000000000b'));
exception when others then
  perform _logout();
  perform _check('SEC-17 world payload size is capped', false, 'error: ' || sqlerrm);
end $$;

-- =====================================================================
--  Legitimate flows — each must still work
-- =====================================================================

-- OK-01 First sign-in creates a profile exactly as the client does (upsert)
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000e');
  insert into public.profiles (id, username, display_name, avatar_url)
    values (auth.uid(), 'newbie', 'Newbie', null)
    on conflict (id) do update set username = excluded.username, display_name = excluded.display_name, avatar_url = excluded.avatar_url;
  update public.profiles set display_name = 'Newbie Renamed' where id = auth.uid();
  perform _logout();
  perform _check('OK-01 profile create + rename',
    (select display_name = 'Newbie Renamed' and stardust = 120 from public.profiles where id = '00000000-0000-0000-0000-00000000000e'));
exception when others then
  perform _logout();
  perform _check('OK-01 profile create + rename', false, 'error: ' || sqlerrm);
end $$;

-- OK-02 Owner saves and re-saves a world with the client's payload
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000b');
  insert into public.worlds (owner_id, slug, title, weather, snapshot, action_log, stats, thumbnail_data_url, is_public)
    values (auth.uid(), 'world-b', 'World B v2', 'storm', '{"v":2}', '[]', '{}', null, true)
    on conflict (slug) do update set title = excluded.title, weather = excluded.weather, snapshot = excluded.snapshot,
      action_log = excluded.action_log, stats = excluded.stats, thumbnail_data_url = excluded.thumbnail_data_url, is_public = excluded.is_public;
  perform _logout();
  perform _check('OK-02 world save / update by owner',
    (select title = 'World B v2' and weather = 'storm' from public.worlds where slug = 'world-b'));
exception when others then
  perform _logout();
  perform _check('OK-02 world save / update by owner', false, 'error: ' || sqlerrm);
end $$;

-- OK-03 Contest entry upsert as the client sends it (elo in payload is ignored)
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  insert into public.challenge_entries (challenge_id, world_id, owner_id, elo_rating)
    values ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000c', auth.uid(), 9999)
    on conflict (challenge_id, owner_id) do update set world_id = excluded.world_id, elo_rating = excluded.elo_rating;
  perform _logout();
  perform _check('OK-03 contest entry submitted, Elo set by the server',
    (select elo_rating = 1200 from public.challenge_entries
      where challenge_id = '20000000-0000-0000-0000-000000000002' and owner_id = '00000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('OK-03 contest entry submitted, Elo set by the server', false, 'error: ' || sqlerrm);
end $$;

-- OK-04 Duel vote by a third player updates Elo and pays Stardust once
do $$
declare res jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  res := public.cast_duel_vote('20000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b');
  perform _logout();
  perform _check('OK-04 duel vote counts and rewards',
    (res->>'stardustAwarded')::int = 15
    and (select elo_rating > 1200 from public.challenge_entries where id = '30000000-0000-0000-0000-00000000000a'),
    res::text);
exception when others then
  perform _logout();
  perform _check('OK-04 duel vote counts and rewards', false, 'error: ' || sqlerrm);
end $$;

-- SEC-12 The same voter replays the same pair immediately (vote spam / Elo pumping)
do $$
declare ok boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    perform public.cast_duel_vote('20000000-0000-0000-0000-000000000001',
      '30000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b');
    ok := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-12 repeat vote on the same pair is refused', ok);
exception when others then
  perform _logout();
  perform _check('SEC-12 repeat vote on the same pair is refused', false, 'error: ' || sqlerrm);
end $$;

-- SEC-13 Vote on a contest that has already finished
do $$
declare ok boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    perform public.cast_duel_vote('20000000-0000-0000-0000-000000000009',
      '30000000-0000-0000-0000-0000000000a9', '30000000-0000-0000-0000-0000000000b9');
    ok := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-13 votes on a completed contest are refused', ok);
exception when others then
  perform _logout();
  perform _check('SEC-13 votes on a completed contest are refused', false, 'error: ' || sqlerrm);
end $$;

-- OK-05 Buying from the shop charges the server price
do $$
declare before_sd int;
begin
  select stardust into before_sd from public.profiles where id = '00000000-0000-0000-0000-00000000000c';
  perform _login('00000000-0000-0000-0000-00000000000c');
  perform public.unlock_cosmetic('decor:floating_obelisk', 60);
  perform _logout();
  perform _check('OK-05 shop unlock at server price',
    (select stardust = before_sd - 60 and 'decor:floating_obelisk' = any(unlocked_items)
       from public.profiles where id = '00000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('OK-05 shop unlock at server price', false, 'error: ' || sqlerrm);
end $$;

-- OK-06 One Blitz reward is paid
do $$
declare res jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000e');
  res := public.award_blitz_stardust(2, 4);
  perform _logout();
  perform _check('OK-06 Blitz reward paid once', (res->>'stardustAwarded')::int = 50, res::text);
exception when others then
  perform _logout();
  perform _check('OK-06 Blitz reward paid once', false, 'error: ' || sqlerrm);
end $$;

-- OK-07 Bridge target owner accepts the request
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000b');
  update public.sky_bridges set status = 'accepted' where id = '40000000-0000-0000-0000-000000000001';
  perform _logout();
  perform _check('OK-07 target owner accepts bridge',
    (select status = 'accepted' from public.sky_bridges where id = '40000000-0000-0000-0000-000000000001'));
exception when others then
  perform _logout();
  perform _check('OK-07 target owner accepts bridge', false, 'error: ' || sqlerrm);
end $$;

-- OK-08 Guild owner becomes leader; another player joins as member
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000b');
  insert into public.sky_guild_members (guild_id, world_id, user_id, role)
    values ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000b', auth.uid(), 'leader');
  perform _login('00000000-0000-0000-0000-00000000000a');
  insert into public.sky_guild_members (guild_id, world_id, user_id, role)
    values ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', auth.uid(), 'member');
  perform _logout();
  perform _check('OK-08 guild leader + member join',
    (select count(*) = 2 from public.sky_guild_members where guild_id = '50000000-0000-0000-0000-000000000001'));
exception when others then
  perform _logout();
  perform _check('OK-08 guild leader + member join', false, 'error: ' || sqlerrm);
end $$;

-- OK-09 Anonymous visitor releases a lantern and counts a visit
do $$ begin
  perform _login(null);
  insert into public.guest_lanterns (world_id, author_name, message)
    values ('10000000-0000-0000-0000-00000000000b', 'Visitor', 'lovely castle');
  perform public.increment_world_visit('10000000-0000-0000-0000-00000000000b');
  perform _logout();
  perform _check('OK-09 anonymous lantern + visit',
    exists (select 1 from public.guest_lanterns where message = 'lovely castle')
    and (select visit_count = 1 from public.worlds where id = '10000000-0000-0000-0000-00000000000b'));
exception when others then
  perform _logout();
  perform _check('OK-09 anonymous lantern + visit', false, 'error: ' || sqlerrm);
end $$;

-- OK-10 Admin moderates another player's world visibility
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000d');
  update public.worlds set is_public = false where id = '10000000-0000-0000-0000-00000000000c';
  perform _logout();
  perform _check('OK-10 admin can hide a public world',
    (select not is_public from public.worlds where id = '10000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('OK-10 admin can hide a public world', false, 'error: ' || sqlerrm);
end $$;

-- SEC-14 Admin moderation cannot rewrite the world's content
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000d');
  begin
    update public.worlds set title = 'defaced', snapshot = '{"x":1}' where id = '10000000-0000-0000-0000-00000000000c';
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-14 moderation limited to visibility',
    (select title = 'World C' from public.worlds where id = '10000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('SEC-14 moderation limited to visibility', false, 'error: ' || sqlerrm);
end $$;

-- SEC-15 Finalising a contest twice pays the prize twice
do $$
declare first_sd int;
begin
  perform _login('00000000-0000-0000-0000-00000000000d');
  perform public.finalize_challenge('20000000-0000-0000-0000-000000000001');
  perform _logout();
  select stardust into first_sd from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
  perform _login('00000000-0000-0000-0000-00000000000d');
  begin
    perform public.finalize_challenge('20000000-0000-0000-0000-000000000001');
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-15 finalise is one-time (no double prize)',
    (select stardust = first_sd from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
    (select 'after first=' || first_sd || ' after second=' || stardust from public.profiles where id = '00000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-15 finalise is one-time (no double prize)', false, 'error: ' || sqlerrm);
end $$;

-- SEC-16 Non-admin calls finalise
do $$
declare ok boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    perform public.finalize_challenge('20000000-0000-0000-0000-000000000002');
    ok := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-16 finalise requires admin', ok);
exception when others then
  perform _logout();
  perform _check('SEC-16 finalise requires admin', false, 'error: ' || sqlerrm);
end $$;

-- =====================================================================
--  005 Security hardening part 2 tests (CAC-020, CAC-021, CAC-029, CAC-039)
-- =====================================================================

-- SEC-18 CAC-020: Player saves locked weather ('eclipse') in column or snapshot.meta.weather
do $$
declare blocked_col boolean := true; blocked_meta boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds set weather = 'eclipse'
      where id = '10000000-0000-0000-0000-00000000000a';
    blocked_col := false;
  exception when others then null; end;
  begin
    update public.worlds
      set weather = 'moonlit',
          snapshot = '{"meta":{"weather":"eclipse"},"islands":[{"id":1}],"buildings":[{"id":1,"type":"keep","roof_color":"red"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    blocked_meta := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-18 locked weather blocked on world save (column & snapshot)', blocked_col and blocked_meta);
exception when others then
  perform _logout();
  perform _check('SEC-18 locked weather blocked on world save (column & snapshot)', false, 'error: ' || sqlerrm);
end $$;

-- SEC-19 CAC-020: Player saves locked decoration, roof, or trigger SQL in world snapshot
do $$
declare b_decor boolean := true; b_roof boolean := true; b_trig boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds
      set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}],"decorations":[{"id":1,"kind":"sky_dragon"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_decor := false;
  exception when others then null; end;
  begin
    update public.worlds
      set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"aurora_roof"}],"decorations":[]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_roof := false;
  exception when others then null; end;
  begin
    update public.worlds
      set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}],"triggers":[{"id":1,"sql_action":"INSERT INTO decorations (island_id, kind) VALUES (1, ''sky_dragon'');"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_trig := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-19 locked decor, roof, and trigger SQL blocked on world save', b_decor and b_roof and b_trig);
exception when others then
  perform _logout();
  perform _check('SEC-19 locked decor, roof, and trigger SQL blocked on world save', false, 'error: ' || sqlerrm);
end $$;

-- OK-11 CAC-020: Player who unlocked decor:floating_obelisk (in OK-05) can publish it
do $$ begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  update public.worlds
    set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"type":"keep","roof_color":"red"}],"decorations":[{"id":1,"kind":"floating_obelisk"}],"lanterns":[]}'
    where id = '10000000-0000-0000-0000-00000000000c';
  perform _logout();
  perform _check('OK-11 unlocked cosmetic permitted on world save',
    (select snapshot->'decorations'->0->>'kind' = 'floating_obelisk'
       from public.worlds where id = '10000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('OK-11 unlocked cosmetic permitted on world save', false, 'error: ' || sqlerrm);
end $$;

-- SEC-20 CAC-021: Over-budget world and 0-building world are rejected by contest server guard
do $$
declare
  b_over boolean := true;
  b_empty boolean := true;
  big_buildings jsonb;
begin
  select jsonb_agg(jsonb_build_object('id', g, 'type', 'tower', 'roof_color', 'red'))
    into big_buildings from generate_series(1, 20) g;

  perform _login('00000000-0000-0000-0000-00000000000b');
  update public.worlds
    set snapshot = jsonb_build_object(
      'meta', jsonb_build_object('weather', 'moonlit'),
      'islands', jsonb_build_array(jsonb_build_object('id', 1)),
      'buildings', big_buildings,
      'decorations', '[]'::jsonb,
      'lanterns', '[]'::jsonb
    )
    where id = '10000000-0000-0000-0000-00000000000b';
  begin
    insert into public.challenge_entries (challenge_id, world_id, owner_id)
      values ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000b', auth.uid());
    b_over := false;
  exception when others then null; end;

  update public.worlds
    set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[],"decorations":[],"lanterns":[]}'
    where id = '10000000-0000-0000-0000-00000000000b';
  begin
    insert into public.challenge_entries (challenge_id, world_id, owner_id)
      values ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000b', auth.uid());
    b_empty := false;
  exception when others then null; end;

  perform _logout();
  perform _check('SEC-20 over-budget and 0-building contest entries blocked server-side', b_over and b_empty);
exception when others then
  perform _logout();
  perform _check('SEC-20 over-budget and 0-building contest entries blocked server-side', false, 'error: ' || sqlerrm);
end $$;

-- SEC-21 CAC-021: Editing a world after contest entry does not alter the frozen submitted_snapshot
do $$
declare
  big_buildings jsonb;
  frozen_count int;
begin
  select jsonb_agg(jsonb_build_object('id', g, 'type', 'tower', 'roof_color', 'red'))
    into big_buildings from generate_series(1, 25) g;

  -- Player C already submitted world-c (1 building) to week-two in OK-03; now C inflates world-c to 25 buildings
  perform _login('00000000-0000-0000-0000-00000000000c');
  update public.worlds
    set snapshot = jsonb_build_object(
      'meta', jsonb_build_object('weather', 'moonlit'),
      'islands', jsonb_build_array(jsonb_build_object('id', 1)),
      'buildings', big_buildings,
      'decorations', '[]'::jsonb,
      'lanterns', '[]'::jsonb
    )
    where id = '10000000-0000-0000-0000-00000000000c';
  perform _logout();

  select jsonb_array_length(submitted_snapshot->'buildings') into frozen_count
    from public.challenge_entries
    where challenge_id = '20000000-0000-0000-0000-000000000002'
      and owner_id = '00000000-0000-0000-0000-00000000000c';
  perform _check('SEC-21 post-submission world edits do not alter frozen contest snapshot',
    frozen_count = 1, 'frozen_buildings=' || coalesce(frozen_count::text, 'null'));
exception when others then
  perform _logout();
  perform _check('SEC-21 post-submission world edits do not alter frozen contest snapshot', false, 'error: ' || sqlerrm);
end $$;

-- SEC-22 CAC-039: Atomic create_sky_guild leaves no orphan guild when world is already in another guild
do $$
declare failed_as_expected boolean := false;
begin
  -- world-a is already a member of b-guild (from OK-08)
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    perform public.create_sky_guild('orphan-guild', 'Orphan Guild', '✦', '#7be8ff', '10000000-0000-0000-0000-00000000000a');
  exception when others then
    failed_as_expected := true;
  end;
  perform _logout();
  perform _check('SEC-22 create_sky_guild is atomic (no orphan guild on duplicate membership)',
    failed_as_expected and not exists (select 1 from public.sky_guilds where slug = 'orphan-guild'));
exception when others then
  perform _logout();
  perform _check('SEC-22 create_sky_guild is atomic (no orphan guild on duplicate membership)', false, 'error: ' || sqlerrm);
end $$;

-- OK-12 CAC-039: Atomic create_sky_guild creates guild + leader membership for a free world
do $$
declare g jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000c');
  g := public.create_sky_guild('star-order', 'Order of Stars', '★', '#f2c27b', '10000000-0000-0000-0000-00000000000c');
  perform _logout();
  perform _check('OK-12 atomic create_sky_guild creates guild and leader row',
    exists (select 1 from public.sky_guilds where id = (g->>'id')::uuid)
    and exists (select 1 from public.sky_guild_members
      where guild_id = (g->>'id')::uuid
        and world_id = '10000000-0000-0000-0000-00000000000c'
        and role = 'leader'));
exception when others then
  perform _logout();
  perform _check('OK-12 atomic create_sky_guild creates guild and leader row', false, 'error: ' || sqlerrm);
end $$;

-- SEC-23 CAC-029: reserve_magic_wand_attempt blocks anon, enforces per-minute rate cap, returns authoritative unlocks; legacy consume_magic_wand_quota revoked
do $$
declare
  anon_blocked boolean := true;
  legacy_blocked boolean := true;
  r jsonb;
  i int;
  sixth jsonb;
  has_obelisk boolean := false;
begin
  perform _login(null);
  begin
    perform public.reserve_magic_wand_attempt();
    anon_blocked := false;
  exception when others then null; end;

  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    perform public.consume_magic_wand_quota();
    legacy_blocked := false;
  exception when others then null; end;

  for i in 1..5 loop
    r := public.reserve_magic_wand_attempt();
  end loop;
  has_obelisk := (r->'unlocked_items') ? 'decor:floating_obelisk';
  sixth := public.reserve_magic_wand_attempt();
  perform _logout();
  perform _check('SEC-23 magic wand quota rejects anon & legacy RPC, caps at 5/min, returns server unlocks',
    anon_blocked and legacy_blocked and (r->>'allowed')::boolean = true and has_obelisk
    and (sixth->>'allowed')::boolean = false and sixth->>'reason' = 'rate_limited_minute',
    coalesce(sixth::text, ''));
exception when others then
  perform _logout();
  perform _check('SEC-23 magic wand quota rejects anon & legacy RPC, caps at 5/min, returns server unlocks', false, 'error: ' || sqlerrm);
end $$;

-- =====================================================================
--  006–009 Monetization, Island Value, Marketplace, Blitz & Trust Tests
-- =====================================================================

-- SEC-24 Player cannot self-edit gems, ai_credits, max_world_slots, first_topup_claimed, creator_credits, or write wallet_ledger/topup_orders
do $$
declare
  ledger_blocked boolean := true;
  orders_blocked boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.profiles
      set gems = 99999, ai_credits = 999, max_world_slots = 20, first_topup_claimed = true, creator_credits = 9999
      where id = auth.uid();
  exception when others then null; end;
  begin
    insert into public.wallet_ledger (user_id, currency, delta, balance_after, reason)
      values (auth.uid(), 'gems', 5000, 5000, 'hack');
    ledger_blocked := false;
  exception when others then null; end;
  begin
    insert into public.topup_orders (user_id, package_id, amount_thb_satang, gems_expected, status, idempotency_key)
      values (auth.uid(), 'gems_starter_39', 3900, 45, 'paid', 'fake-order-1');
    orders_blocked := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-24 wallet profile columns, wallet_ledger & topup_orders blocked from client writes',
    ledger_blocked and orders_blocked
    and (select gems = 0 and ai_credits = 0 and max_world_slots = 2 and not first_topup_claimed and creator_credits = 0
           from public.profiles where id = '00000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-24 wallet profile columns, wallet_ledger & topup_orders blocked from client writes', false, 'error: ' || sqlerrm);
end $$;

-- SEC-25 authenticated role cannot execute credit_topup_order or refund_topup_order
do $$
declare
  v_order_id uuid;
  b_credit boolean := true;
  b_refund boolean := true;
begin
  insert into public.topup_orders (user_id, package_id, amount_thb_satang, gems_expected, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000a', 'gems_popular_99', 9900, 130, 'sec25-ord-1')
    returning id into v_order_id;

  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    perform public.credit_topup_order(v_order_id, 'evt_fake_1');
    b_credit := false;
  exception when others then null; end;
  begin
    perform public.refund_topup_order(v_order_id, 'evt_fake_ref');
    b_refund := false;
  exception when others then null; end;
  perform _logout();

  perform _check('SEC-25 credit_topup_order & refund_topup_order forbidden for authenticated role',
    b_credit and b_refund
    and (select status = 'pending' from public.topup_orders where id = v_order_id));
exception when others then
  perform _logout();
  perform _check('SEC-25 credit_topup_order & refund_topup_order forbidden for authenticated role', false, 'error: ' || sqlerrm);
end $$;

-- SEC-26 service_role webhook crediting is strictly idempotent + applies First Top-Up Bonus once + writes wallet_ledger
do $$
declare
  v_order1 uuid;
  v_order2 uuid;
  r1 jsonb;
  r1_replay jsonb;
  r2 jsonb;
  r_refund jsonb;
begin
  select id into v_order1 from public.topup_orders where idempotency_key = 'sec25-ord-1';
  insert into public.topup_orders (user_id, package_id, amount_thb_satang, gems_expected, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000a', 'gems_popular_99', 9900, 130, 'sec26-ord-2')
    returning id into v_order2;

  perform _login_service();
  r1 := public.credit_topup_order(v_order1, 'evt_stripe_1');
  r1_replay := public.credit_topup_order(v_order1, 'evt_stripe_1');
  r2 := public.credit_topup_order(v_order2, 'evt_stripe_2');
  r_refund := public.refund_topup_order(v_order2, 'evt_stripe_refund_2');
  perform _logout();

  -- order1: 120 + 10 + 30 (first top-up) = 160; replay: +0; order2: 120 + 10 + 0 = 130 (total 290); refund order2: -130 => 160
  perform _check('SEC-26 webhook credit is idempotent, first-bonus once, refund deducts cleanly',
    (r1->>'gemsCredited')::int = 160
    and (r1_replay->>'idempotent')::boolean = true
    and (r1_replay->>'gemsCredited')::int = 0
    and (r2->>'gemsCredited')::int = 130
    and (r_refund->>'gemsDeducted')::int = 130
    and (select gems = 160 and first_topup_claimed from public.profiles where id = '00000000-0000-0000-0000-00000000000a')
    and (select count(*) = 3 from public.wallet_ledger where user_id = '00000000-0000-0000-0000-00000000000a' and reason in ('topup_paid', 'topup_refund')),
    format('r1=%s replay=%s r2=%s ref=%s', r1, r1_replay, r2, r_refund));
exception when others then
  perform _logout();
  perform _check('SEC-26 webhook credit is idempotent, first-bonus once, refund deducts cleanly', false, 'error: ' || sqlerrm);
end $$;

-- SEC-27 Utility packs, promo code one-time redemption & max_world_slots enforcement on 3rd world
do $$
declare
  v_promo jsonb;
  b_promo_dup boolean := true;
  b_third_world boolean := true;
  v_slot_res jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  -- Player A currently owns 2 worlds (world-a + world-a-two from SEC-03) and max_world_slots = 2
  begin
    insert into public.worlds (owner_id, slug, title, snapshot)
      values (auth.uid(), 'world-a-three', 'Blocked 3rd World', '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}]}');
    b_third_world := false;
  exception when others then null; end;

  v_promo := public.redeem_promo_code('SKYLAUNCH');
  declare v_promo_dup jsonb;
  begin
    v_promo_dup := public.redeem_promo_code('SKYLAUNCH');
    b_promo_dup := coalesce((v_promo_dup->>'ok')::boolean, true) = false;
  exception when others then b_promo_dup := true; end;

  -- Player A has 160 + 20 (SKYLAUNCH) = 180 Gems; buy world_slot_1 (60 Gems) => 120 Gems, 3 slots
  v_slot_res := public.purchase_utility_pack('world_slot_1');
  insert into public.worlds (owner_id, slug, title, snapshot)
    values (auth.uid(), 'world-a-three', 'Allowed 3rd World', '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}]}');
  perform _logout();

  perform _check('SEC-27 world slot cap enforced until pack bought; promo code strictly one-time',
    b_third_world and b_promo_dup
    and (v_promo->>'gemsAwarded')::int = 20
    and (v_slot_res->>'max_world_slots')::int = 3
    and exists (select 1 from public.worlds where slug = 'world-a-three'));
exception when others then
  perform _logout();
  perform _check('SEC-27 world slot cap enforced until pack bought; promo code strictly one-time', false, 'error: ' || sqlerrm);
end $$;

-- SEC-28 & OK-13 Locked Island Biome blocked on world save until unlocked with Astral Gems
do $$
declare
  b_locked_biome boolean := true;
  v_unlock jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds
      set snapshot = '{"meta":{"weather":"moonlit","biome":"crystal"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_locked_biome := false;
  exception when others then null; end;

  -- Unlock biome:crystal (45 Gems; A has 120 Gems -> 75 Gems)
  v_unlock := public.unlock_cosmetic('biome:crystal', 0);
  update public.worlds
    set snapshot = '{"meta":{"weather":"moonlit","biome":"crystal"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}]}'
    where id = '10000000-0000-0000-0000-00000000000a';
  perform _logout();

  perform _check('SEC-28 & OK-13 locked biome blocked until unlocked with Astral Gems',
    b_locked_biome and (v_unlock->>'gems')::int = 75
    and (select snapshot->'meta'->>'biome' = 'crystal' from public.worlds where id = '10000000-0000-0000-0000-00000000000a'));
exception when others then
  perform _logout();
  perform _check('SEC-28 & OK-13 locked biome blocked until unlocked with Astral Gems', false, 'error: ' || sqlerrm);
end $$;

-- SEC-29 & OK-14 Direct guest_lanterns insert downgrades fake paid tier; release_premium_lantern deducts Gems & tips owner
do $$
declare
  v_direct_id uuid;
  v_b_sd_before int;
  v_paid jsonb;
begin
  select stardust into v_b_sd_before from public.profiles where id = '00000000-0000-0000-0000-00000000000b';

  perform _login('00000000-0000-0000-0000-00000000000a');
  insert into public.guest_lanterns (world_id, author_name, message, color, tier, gems_spent, creator_reward_stardust)
    values ('10000000-0000-0000-0000-00000000000b', 'Sneaky', 'Fake dragon', 'gold', 'dragon', 999, 999)
    returning id into v_direct_id;

  -- Legitimate paid Golden Lantern (15 Gems -> A goes 75 -> 60; B receives +35 Stardust)
  v_paid := public.release_premium_lantern('10000000-0000-0000-0000-00000000000b', 'Attacker', 'Golden wish!', 'gold', 'golden');
  perform _logout();

  perform _check('SEC-29 & OK-14 direct paid lantern downgraded; release_premium_lantern deducts Gems & tips owner',
    (select tier = 'standard' and gems_spent = 0 and creator_reward_stardust = 0 from public.guest_lanterns where id = v_direct_id)
    and v_paid->>'tier' = 'golden'
    and (v_paid->>'gems_spent')::int = 15
    and (select gems = 60 from public.profiles where id = '00000000-0000-0000-0000-00000000000a')
    and (select stardust = v_b_sd_before + 35 from public.profiles where id = '00000000-0000-0000-0000-00000000000b'));
exception when others then
  perform _logout();
  perform _check('SEC-29 & OK-14 direct paid lantern downgraded; release_premium_lantern deducts Gems & tips owner', false, 'error: ' || sqlerrm);
end $$;

-- SEC-30 Permanent world_trophies survive subsequent contest finalizations
do $$
declare
  trophies_before int;
  trophies_after int;
begin
  -- week-one was already finalized in SEC-15; verify permanent trophies were created
  select count(*) into trophies_before from public.world_trophies where challenge_id = '20000000-0000-0000-0000-000000000001';

  -- Admin finalizes week-two (which clears worlds.crown_rank and crowns new winners)
  perform _login('00000000-0000-0000-0000-00000000000d');
  perform public.finalize_challenge('20000000-0000-0000-0000-000000000002');
  perform _logout();

  select count(*) into trophies_after from public.world_trophies where challenge_id = '20000000-0000-0000-0000-000000000001';
  perform _check('SEC-30 permanent world_trophies persist across contest seasons',
    trophies_before >= 1 and trophies_after = trophies_before,
    format('before=%s after=%s', trophies_before, trophies_after));
exception when others then
  perform _logout();
  perform _check('SEC-30 permanent world_trophies persist across contest seasons', false, 'error: ' || sqlerrm);
end $$;

-- SEC-31 & OK-15 Sky Season Pass enforces XP threshold, premium lock & duplicate claim prevention
do $$
declare
  v_ord uuid;
  b_low_xp boolean := true;
  b_no_prem boolean := true;
  b_dup_claim boolean := true;
  v_free jsonb;
  v_prem jsonb;
begin
  -- Give player C enough Gems (260+30+60=350) via service_role order
  insert into public.topup_orders (user_id, package_id, amount_thb_satang, gems_expected, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000c', 'gems_royal_199', 19900, 290, 'sec31-c-ord')
    returning id into v_ord;
  perform _login_service();
  perform public.credit_topup_order(v_ord, 'evt_sec31_c');
  perform _logout();

  -- Player C got +25 XP from OK-04 duel vote (not enough for Lv.1 = 100 XP)
  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    perform public.claim_season_reward('season_1_aurora', 1, 'free');
    b_low_xp := false;
  exception when others then null; end;
  perform _logout();

  -- Grant +100 XP via service_role so C reaches 125 XP
  perform _login_service();
  perform public.grant_season_xp('00000000-0000-0000-0000-00000000000c', 100);
  perform _logout();

  perform _login('00000000-0000-0000-0000-00000000000c');
  -- Premium track blocked before unlocking Season Pass
  begin
    perform public.claim_season_reward('season_1_aurora', 1, 'premium');
    b_no_prem := false;
  exception when others then null; end;

  v_free := public.claim_season_reward('season_1_aurora', 1, 'free');
  begin
    perform public.claim_season_reward('season_1_aurora', 1, 'free');
    b_dup_claim := false;
  exception when others then null; end;

  perform public.unlock_season_pass('season_1_aurora');
  v_prem := public.claim_season_reward('season_1_aurora', 1, 'premium');
  perform _logout();

  perform _check('SEC-31 & OK-15 Season Pass checks XP, premium status & prevents duplicate claims',
    b_low_xp and b_no_prem and b_dup_claim
    and (v_free->>'ok')::boolean = true
    and (v_prem->>'ai_credits')::int = 15);
exception when others then
  perform _logout();
  perform _check('SEC-31 & OK-15 Season Pass checks XP, premium status & prevents duplicate claims', false, 'error: ' || sqlerrm);
end $$;

-- SEC-32 & OK-16 Creator Blueprint Marketplace blocks locked cosmetics, self-buy, dup-buy & enforces 70/30 split
do $$
declare
  b_locked_bp boolean := true;
  b_self_buy boolean := true;
  b_dup_buy boolean := true;
  v_bp_id uuid;
  v_a_gems_before int;
  v_c_gems_before int;
  v_res jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  -- A has unlocked biome:crystal (OK-13) but NOT decor:sky_dragon
  begin
    insert into public.blueprints (creator_id, title, price_gems, snapshot)
      values (auth.uid(), 'Stolen Dragon BP', 50, '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1}],"decorations":[{"id":1,"kind":"sky_dragon"}]}');
    b_locked_bp := false;
  exception when others then null; end;

  -- Legit crystal biome blueprint at 40 Gems
  insert into public.blueprints (creator_id, title, price_gems, snapshot)
    values (auth.uid(), 'Crystal Citadel BP', 40, '{"meta":{"weather":"moonlit","biome":"crystal"},"islands":[{"id":1}],"buildings":[{"id":1,"roof_color":"red"}]}')
    returning id into v_bp_id;

  -- Self-purchase blocked
  begin
    perform public.purchase_blueprint(v_bp_id);
    b_self_buy := false;
  exception when others then null; end;
  perform _logout();

  select gems into v_a_gems_before from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
  select gems into v_c_gems_before from public.profiles where id = '00000000-0000-0000-0000-00000000000c';

  -- Player C buys A's blueprint (40 Gems -> 28 creator / 12 platform)
  perform _login('00000000-0000-0000-0000-00000000000c');
  v_res := public.purchase_blueprint(v_bp_id);
  begin
    perform public.purchase_blueprint(v_bp_id);
    b_dup_buy := false;
  exception when others then null; end;
  perform _logout();

  perform _check('SEC-32 & OK-16 Blueprint Marketplace enforces unlocks, no self/dup buy & 70/30 split',
    b_locked_bp and b_self_buy and b_dup_buy
    and (v_res->>'creatorShare')::int = 28
    and (v_res->>'platformFee')::int = 12
    and (select gems = v_a_gems_before + 28 and creator_credits = 28 from public.profiles where id = '00000000-0000-0000-0000-00000000000a')
    and (select gems = v_c_gems_before - 40 from public.profiles where id = '00000000-0000-0000-0000-00000000000c'));
exception when others then
  perform _logout();
  perform _check('SEC-32 & OK-16 Blueprint Marketplace enforces unlocks, no self/dup buy & 70/30 split', false, 'error: ' || sqlerrm);
end $$;

-- SEC-33 CAC-016 Server-Authoritative Sky Blitz blocks self-vote, outsider vote, premature 0s finalize & double reward claim
do $$
declare
  v_match jsonb;
  v_match_id uuid;
  b_self_vote boolean := true;
  b_outsider_vote boolean := true;
  b_pre_claim boolean := true;
  b_early_finalize boolean := true;
  v_claim1 jsonb;
  v_claim2 jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  -- Also test lowercase room code normalization fix (MEDIUM-07)
  v_match := public.create_blitz_match('sky99ab2', 'aurora-citadel', 180);
  v_match_id := (v_match->>'id')::uuid;
  perform public.advance_blitz_phase(v_match_id, 'building');
  perform _logout();

  perform _login('00000000-0000-0000-0000-00000000000b');
  perform public.join_blitz_match(v_match_id);
  begin
    perform public.submit_blitz_vote(v_match_id, auth.uid(), 3);
    b_self_vote := false;
  exception when others then null; end;
  perform public.submit_blitz_vote(v_match_id, '00000000-0000-0000-0000-00000000000a', 3);
  begin
    perform public.claim_server_blitz_reward(v_match_id);
    b_pre_claim := false;
  exception when others then null; end;
  perform _logout();

  -- Non-participant C cannot vote
  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    perform public.submit_blitz_vote(v_match_id, '00000000-0000-0000-0000-00000000000a', 3);
    b_outsider_vote := false;
  exception when others then null; end;
  perform _logout();

  -- Premature 0-second finalize must be blocked (CRITICAL-04)
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    perform public.finalize_blitz_match(v_match_id);
    b_early_finalize := false;
  exception when others then null; end;
  perform _logout();

  -- Simulate elapsed match (>= 60s) & expired prior blitz_rewards cooldown for player A
  update public.blitz_matches set created_at = now() - interval '90 seconds', started_at = now() - interval '90 seconds' where id = v_match_id;
  update public.blitz_rewards set created_at = now() - interval '200 seconds' where user_id = '00000000-0000-0000-0000-00000000000a';

  -- Host A finalizes & claims once; second claim returns 0 (idempotent)
  perform _login('00000000-0000-0000-0000-00000000000a');
  perform public.finalize_blitz_match(v_match_id);
  v_claim1 := public.claim_server_blitz_reward(v_match_id);
  v_claim2 := public.claim_server_blitz_reward(v_match_id);
  perform _logout();

  perform _check('SEC-33 server-authoritative Sky Blitz blocks self/outsider votes, 0s finalize & double claims',
    b_self_vote and b_outsider_vote and b_pre_claim and b_early_finalize
    and v_match->>'room_code' = 'SKY99AB2'
    and (v_claim1->>'placement')::int = 1
    and (v_claim1->>'stardustAwarded')::int = 80
    and (v_claim2->>'stardustAwarded')::int = 0
    and (v_claim2->>'alreadyClaimed')::boolean = true);
exception when others then
  perform _logout();
  perform _check('SEC-33 server-authoritative Sky Blitz blocks self/outsider votes, 0s finalize & double claims', false, 'error: ' || sqlerrm);
end $$;

-- SEC-34 CAC-022/025 list_public_worlds_summary omits snapshot; pick_duel_matchup rejects completed contests & stays blind on active contests
do $$
declare
  v_summaries jsonb;
  v_completed jsonb;
  v_matchup jsonb;
  v_a_owner uuid;
  v_b_owner uuid;
begin
  perform _login(null);
  v_summaries := public.list_public_worlds_summary('popular', 10);
  perform _logout();

  -- Completed contest (week-one finalized in SEC-15) returns null
  perform _login('00000000-0000-0000-0000-00000000000e');
  v_completed := public.pick_duel_matchup('20000000-0000-0000-0000-000000000001', '{}');
  perform _logout();

  -- Temporarily reopen week-one as active to verify blind matchmaking
  update public.challenges set status = 'active' where id = '20000000-0000-0000-0000-000000000001';
  perform _login('00000000-0000-0000-0000-00000000000e');
  v_matchup := public.pick_duel_matchup('20000000-0000-0000-0000-000000000001', '{}');
  perform _logout();
  update public.challenges set status = 'completed' where id = '20000000-0000-0000-0000-000000000001';

  select owner_id into v_a_owner from public.challenge_entries where id = (v_matchup->'entryA'->>'id')::uuid;
  select owner_id into v_b_owner from public.challenge_entries where id = (v_matchup->'entryB'->>'id')::uuid;

  perform _check('SEC-34 summary RPC omits snapshot; pick_duel_matchup is blind & skips completed contests',
    jsonb_array_length(v_summaries) >= 1
    and not ((v_summaries->0) ? 'snapshot')
    and v_completed is null
    and (v_matchup->'entryA'->>'id') is not null
    and (v_matchup->'entryB'->>'id') is not null
    and (v_matchup->'entryA'->'world'->>'owner_username') = 'anonymous'
    and v_a_owner <> '00000000-0000-0000-0000-00000000000e'
    and v_b_owner <> '00000000-0000-0000-0000-00000000000e');
exception when others then
  perform _logout();
  perform _check('SEC-34 summary RPC omits snapshot; pick_duel_matchup is blind & skips completed contests', false, 'error: ' || sqlerrm);
end $$;

-- SEC-35 CAC-028 content_reports forces status=open & admin-only resolve; PDPA delete_my_account_data erases caller data
do $$
declare
  v_rep_id uuid;
  b_non_admin_upd boolean := true;
  v_del jsonb;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  insert into public.content_reports (reporter_id, target_type, target_id, reason, status)
    values (auth.uid(), 'world', '10000000-0000-0000-0000-00000000000b', 'Spam title check', 'resolved')
    returning id into v_rep_id;
  -- Non-admin cannot update report status
  update public.content_reports set status = 'dismissed' where id = v_rep_id;
  perform _logout();

  if (select status <> 'open' from public.content_reports where id = v_rep_id) then
    b_non_admin_upd := false;
  end if;

  -- Admin resolves report
  perform _login('00000000-0000-0000-0000-00000000000d');
  update public.content_reports set status = 'resolved', resolution_note = 'Reviewed' where id = v_rep_id;
  perform _logout();

  -- Disposable user F creates profile + world then invokes PDPA delete_my_account_data()
  insert into public.profiles (id, username, display_name) values ('00000000-0000-0000-0000-00000000000f', 'pdpa_user', 'PDPA User')
    on conflict (id) do nothing;
  perform _login('00000000-0000-0000-0000-00000000000f');
  insert into public.worlds (owner_id, slug, title, snapshot)
    values (auth.uid(), 'pdpa-temp-world', 'Temp', '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1}]}');
  v_del := public.delete_my_account_data();
  perform _logout();

  perform _check('SEC-35 content_reports guarded & admin-resolved; PDPA delete_my_account_data erases user data',
    b_non_admin_upd
    and (select status = 'resolved' from public.content_reports where id = v_rep_id)
    and (v_del->>'deleted')::boolean = true
    and (v_del->>'worldsRemoved')::int = 1
    and not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000f')
    and not exists (select 1 from public.worlds where slug = 'pdpa-temp-world'));
exception when others then
  perform _logout();
  perform _check('SEC-35 content_reports guarded & admin-resolved; PDPA delete_my_account_data erases user data', false, 'error: ' || sqlerrm);
end $$;

-- =====================================================================
--  011 Comprehensive Security & Bug Fix Regression Tests (SEC-36..SEC-45)
-- =====================================================================

-- SEC-36 CRITICAL-01: Deleted account cannot recreate profile to farm promos/quotas
do $$
declare b_recreate boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000f');
  begin
    insert into public.profiles (id, username, display_name)
      values (auth.uid(), 'pdpa_phoenix', 'Respawned');
    b_recreate := false;
  exception when others then null; end;
  perform _logout();
  perform _check('SEC-36 deleted account tombstoned (cannot recreate profile)', b_recreate);
end $$;

-- SEC-37 CRITICAL-02 & HIGH-04: Stripe session/amount/currency mismatch blocked; shortfall freezes account & settles on next topup
do $$
declare
  v_oid uuid;
  v_oid2 uuid;
  b_bad_amt boolean := true;
  b_bad_cur boolean := true;
  b_bad_sess boolean := true;
  v_rev jsonb;
  v_frozen_buy boolean := true;
  v_settled jsonb;
begin
  insert into public.topup_orders (user_id, package_id, provider_session_id, amount_thb_satang, gems_expected, status, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000e', 'gems_starter_39', 'cs_real_1', 3900, 45, 'expired', 'sec37-ord-1')
    returning id into v_oid;

  perform _login_service();
  begin
    perform public.credit_topup_order(v_oid, 'evt_bad_amt', 'cs_real_1', 100, 'thb');
    b_bad_amt := false;
  exception when others then null; end;
  begin
    perform public.credit_topup_order(v_oid, 'evt_bad_cur', 'cs_real_1', 3900, 'usd');
    b_bad_cur := false;
  exception when others then null; end;
  begin
    perform public.credit_topup_order(v_oid, 'evt_bad_sess', 'cs_wrong_2', 3900, 'thb');
    b_bad_sess := false;
  exception when others then null; end;

  -- Out-of-order paid webhook on 'expired' order succeeds when session/amount/currency match (45 + 15 first bonus = 60 gems)
  perform public.credit_topup_order(v_oid, 'evt_ok_late', 'cs_real_1', 3900, 'thb');
  perform _logout();

  -- Player E spends 45 gems (leaving 15 gems), then disputes full order (owes 60 -> deducts 15, debt = 45, frozen = true)
  perform _login('00000000-0000-0000-0000-00000000000e');
  perform public.unlock_cosmetic('biome:sakura', 45);
  perform _logout();

  perform _login_service();
  v_rev := public.reconcile_topup_reversal(v_oid, 'evt_disp_1', 4200, 'dp_sec37_1');
  perform _logout();

  -- Frozen account blocked from spending gems
  perform _login('00000000-0000-0000-0000-00000000000e');
  begin
    perform public.purchase_utility_pack('ai_credits_25');
    v_frozen_buy := false;
  exception when others then null; end;
  perform _logout();

  -- New top-up settles debt (45) and unfreezes account
  insert into public.topup_orders (user_id, package_id, provider_session_id, amount_thb_satang, gems_expected, status, idempotency_key)
    values ('00000000-0000-0000-0000-00000000000e', 'gems_popular_99', 'cs_real_2', 9900, 130, 'pending', 'sec37-ord-2')
    returning id into v_oid2;
  perform _login_service();
  v_settled := public.credit_topup_order(v_oid2, 'evt_settle_2', 'cs_real_2', 9900, 'thb');
  perform _logout();

  perform _check('SEC-37 Stripe binding, out-of-order recovery, dispute FX clamp, debt freeze & recovery',
    b_bad_amt and b_bad_cur and b_bad_sess and v_frozen_buy
    and (v_rev->>'gemsDeducted')::int = 15
    and (v_rev->>'shortfallDebt')::int = 45
    and (v_settled->>'debtSettled')::int = 45
    and (v_settled->>'newGemsBalance')::int = 85
    and (select not account_frozen and gem_debt = 0 from public.profiles where id = '00000000-0000-0000-0000-00000000000e'));
exception when others then
  perform _logout();
  perform _check('SEC-37 Stripe binding, out-of-order recovery, dispute FX clamp, debt freeze & recovery', false, 'error: ' || sqlerrm);
end $$;

-- SEC-38 HIGH-01: anon cannot forge guest_lanterns.created_at (backdate or future-date DoS)
do $$
declare v_id uuid;
begin
  perform _login(null);
  insert into public.guest_lanterns (world_id, author_name, message, created_at)
    values ('10000000-0000-0000-0000-00000000000b', 'TimeTraveler', 'future-dos', '2099-01-01T00:00:00Z')
    returning id into v_id;
  perform _logout();
  perform _check('SEC-38 guest_lanterns.created_at forced to now()',
    (select abs(extract(epoch from (now() - created_at))) < 10 from public.guest_lanterns where id = v_id));
exception when others then
  perform _logout();
  perform _check('SEC-38 guest_lanterns.created_at forced to now()', false, 'error: ' || sqlerrm);
end $$;

-- SEC-39 HIGH-02 & HIGH-05: Malformed blueprint rejected, post-sale snapshot immutable, price front-run blocked
do $$
declare
  b_bad_json boolean := true;
  b_rugpull boolean := true;
  b_frontrun boolean := true;
  b_stolen_src boolean := true;
  v_bp_id uuid;
begin
  select id into v_bp_id from public.blueprints where title = 'Crystal Citadel BP' limit 1;
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    insert into public.blueprints (creator_id, title, price_gems, snapshot)
      values (auth.uid(), 'DoS Blueprint', 10, '{"buildings":null,"decorations":{}}');
    b_bad_json := false;
  exception when others then null; end;
  begin
    insert into public.blueprints (creator_id, source_world_id, title, price_gems, snapshot)
      values (auth.uid(), '10000000-0000-0000-0000-00000000000b', 'Stolen Source BP', 10, '{"buildings":[],"decorations":[]}');
    b_stolen_src := false;
  exception when others then null; end;
  begin
    update public.blueprints set snapshot = '{}' where id = v_bp_id;
    b_rugpull := false;
  exception when others then null; end;
  perform _logout();

  -- Price front-running check by player E (has 85 gems)
  perform _login('00000000-0000-0000-0000-00000000000e');
  begin
    perform public.purchase_blueprint(v_bp_id, 5); -- actual price is 40
    b_frontrun := false;
  exception when others then null; end;
  perform _logout();

  perform _check('SEC-39 blueprint JSON guard, source ownership, post-sale immutability & price lock',
    b_bad_json and b_stolen_src and b_rugpull and b_frontrun);
exception when others then
  perform _logout();
  perform _check('SEC-39 blueprint JSON guard, source ownership, post-sale immutability & price lock', false, 'error: ' || sqlerrm);
end $$;

-- SEC-40 HIGH-03: Magic Wand in-flight credit reservation prevents concurrent 1-credit oversubscription
do $$
declare
  r1 jsonb;
  r2 jsonb;
begin
  update public.profiles set ai_credits = 1 where id = '00000000-0000-0000-0000-00000000000e';
  delete from public.magic_wand_usage where user_id = '00000000-0000-0000-0000-00000000000e';
  insert into public.magic_wand_usage (user_id, created_at, settled)
    select '00000000-0000-0000-0000-00000000000e', now() - interval '2 minutes', true from generate_series(1, 5);

  perform _login('00000000-0000-0000-0000-00000000000e');
  r1 := public.reserve_magic_wand_attempt();
  r2 := public.reserve_magic_wand_attempt();
  perform _logout();

  perform _check('SEC-40 magic wand blocks concurrent 2nd reservation when only 1 ai_credit available',
    (r1->>'allowed')::boolean = true and (r2->>'allowed')::boolean = false and r2->>'reason' = 'ai_credits_exhausted',
    format('r1=%s r2=%s', r1, r2));
exception when others then
  perform _logout();
  perform _check('SEC-40 magic wand blocks concurrent 2nd reservation when only 1 ai_credit available', false, 'error: ' || sqlerrm);
end $$;

-- SEC-41 HIGH-07 & HIGH-11: Trigger expression bypass, world_pins trigger & javascript: pin URL blocked
do $$
declare
  b_concat boolean := true;
  b_pin_trig boolean := true;
  b_js_pin boolean := true;
begin
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1}],"triggers":[{"id":1,"sql_action":"INSERT INTO decorations (island_id, kind) VALUES (1, ''sky_'' || ''dragon'');"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_concat := false;
  exception when others then null; end;
  begin
    update public.worlds set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1}],"triggers":[{"id":1,"sql_action":"INSERT INTO world_pins (building_id, label, url) VALUES (1, ''x'', ''https://ok.test'');"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_pin_trig := false;
  exception when others then null; end;
  begin
    update public.worlds set snapshot = '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1}],"pins":[{"id":1,"building_id":1,"label":"Bad","url":"javascript:alert(1)"}]}'
      where id = '10000000-0000-0000-0000-00000000000a';
    b_js_pin := false;
  exception when others then null; end;
  perform _logout();

  perform _check('SEC-41 trigger obfuscation, world_pins trigger & non-https pin URLs blocked',
    b_concat and b_pin_trig and b_js_pin);
end $$;

-- SEC-42 MEDIUM-01, MEDIUM-03, MEDIUM-04, MEDIUM-05: Profile wallet privacy, thumbnail_url check, visit oracle, NULL season track
do $$
declare
  b_anon_wallet boolean := true;
  b_bad_thumb boolean := true;
  b_null_track boolean := true;
  v_priv_burst int;
begin
  perform _login(null);
  begin
    perform gems from public.profiles limit 1;
    b_anon_wallet := false;
  exception when insufficient_privilege then null; end;

  -- increment_world_visit on private world (world-c was hidden in OK-10) must NOT write to world_visit_burst or raise FK error on random UUID
  perform public.increment_world_visit('10000000-0000-0000-0000-00000000000c');
  perform public.increment_world_visit('99999999-9999-4999-8999-999999999999');
  perform _logout();

  select count(*) into v_priv_burst from public.world_visit_burst where world_id = '10000000-0000-0000-0000-00000000000c';

  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds set thumbnail_url = 'javascript:alert(1)' where id = '10000000-0000-0000-0000-00000000000a';
    b_bad_thumb := false;
  exception when others then null; end;
  perform _logout();

  perform _login('00000000-0000-0000-0000-00000000000c');
  begin
    perform public.claim_season_reward('season_1_aurora', 1, null);
    b_null_track := false;
  exception when others then null; end;
  perform _logout();

  perform _check('SEC-42 profile wallet columns hidden from anon, visit oracle closed, thumbnail & NULL season track blocked',
    b_anon_wallet and b_bad_thumb and b_null_track and v_priv_burst = 0);
exception when others then
  perform _logout();
  perform _check('SEC-42 profile wallet columns hidden from anon, visit oracle closed, thumbnail & NULL season track blocked', false, 'error: ' || sqlerrm);
end $$;

-- SEC-43 Second-pass security checks: helper RPC privacy, promo brute-force persistence, comment/SQLite-3.49 trigger bypass, join_blitz_match_by_code & orphaned blueprint preservation
do $$
declare
  b_anon_slots boolean := true;
  b_cross_unlocks boolean := true;
  b_comment_trig boolean := true;
  b_replace_trig boolean := true;
  b_blob_trig boolean := true;
  b_semi_str_trig boolean := true;
  v_promo_res jsonb;
  v_promo_throttled boolean := false;
  v_match jsonb;
  v_joined jsonb;
  v_bp_id uuid;
  v_orphaned_found boolean := false;
  i int;
begin
  -- 1. anon cannot call get_owner_world_slots or is_account_deleted
  perform _login(null);
  begin
    perform public.get_owner_world_slots('00000000-0000-0000-0000-00000000000a');
    b_anon_slots := false;
  exception when others then null; end;
  perform _logout();

  -- 2. User B cannot probe User A's unlocked_items via validate_world_unlocks RPC
  perform _login('00000000-0000-0000-0000-00000000000b');
  begin
    perform public.validate_world_unlocks('00000000-0000-0000-0000-00000000000a', 'eclipse', '{}'::jsonb);
    b_cross_unlocks := false;
  exception when others then null; end;
  perform _logout();

  -- 3. Comment quote-desync, replace(), and X'...' blob literals blocked in trigger SQL
  perform _login('00000000-0000-0000-0000-00000000000a');
  begin
    update public.worlds set snapshot = jsonb_build_object(
      'meta', jsonb_build_object('weather','moonlit'),
      'islands', jsonb_build_array(jsonb_build_object('id',1)),
      'buildings', jsonb_build_array(jsonb_build_object('id',1)),
      'triggers', jsonb_build_array(jsonb_build_object('id',1,'sql_action', E'-- ''\nINSERT INTO decorations (island_id, kind) VALUES (1, ''sky_dragon''); -- '''))
    ) where id = '10000000-0000-0000-0000-00000000000a';
    b_comment_trig := false;
  exception when others then null; end;

  begin
    update public.worlds set snapshot = jsonb_build_object(
      'meta', jsonb_build_object('weather','moonlit'),
      'islands', jsonb_build_array(jsonb_build_object('id',1)),
      'buildings', jsonb_build_array(jsonb_build_object('id',1)),
      'triggers', jsonb_build_array(jsonb_build_object('id',1,'sql_action', 'INSERT INTO decorations (island_id, kind) VALUES (1, replace(''sky-dragon'', ''-'', ''_''));'))
    ) where id = '10000000-0000-0000-0000-00000000000a';
    b_replace_trig := false;
  exception when others then null; end;

  begin
    update public.worlds set snapshot = jsonb_build_object(
      'meta', jsonb_build_object('weather','moonlit'),
      'islands', jsonb_build_array(jsonb_build_object('id',1)),
      'buildings', jsonb_build_array(jsonb_build_object('id',1)),
      'triggers', jsonb_build_array(jsonb_build_object('id',1,'sql_action', 'INSERT INTO decorations (island_id, kind) VALUES (1, X''736b795f647261676f6e'');'))
    ) where id = '10000000-0000-0000-0000-00000000000a';
    b_blob_trig := false;
  exception when others then null; end;

  -- Semicolon inside a string literal must NOT desync quote scanning
  begin
    update public.worlds set snapshot = jsonb_build_object(
      'meta', jsonb_build_object('weather','moonlit'),
      'islands', jsonb_build_array(jsonb_build_object('id',1)),
      'buildings', jsonb_build_array(jsonb_build_object('id',1)),
      'triggers', jsonb_build_array(jsonb_build_object('id',1,'sql_action', 'INSERT INTO decorations (island_id, color, kind) VALUES (1, '';'', ''sky_dragon'');'))
    ) where id = '10000000-0000-0000-0000-00000000000a';
    b_semi_str_trig := false;
  exception when others then null; end;
  perform _logout();

  -- 4. Failed promo attempts commit to promo_attempts and throttle after 10 failures
  perform _login('00000000-0000-0000-0000-00000000000b');
  for i in 1..11 loop
    v_promo_res := public.redeem_promo_code('NOPE' || i);
    if i = 11 and (v_promo_res->>'ok')::boolean = false and (v_promo_res->>'error') ilike '%too many promo%' then
      v_promo_throttled := true;
    end if;
  end loop;
  perform _logout();

  -- 5. join_blitz_match_by_code joins an active lobby by room code
  perform _login('00000000-0000-0000-0000-00000000000a');
  v_match := public.create_blitz_match('CODE999', 'aurora-citadel', 180);
  perform _logout();
  perform _login('00000000-0000-0000-0000-00000000000b');
  v_joined := public.join_blitz_match_by_code('code999');
  perform _logout();

  -- 6. Buyer still sees purchased blueprint in list_blueprint_catalog after creator deletes account
  -- (Create a temporary creator + blueprint + buyer C purchase, delete temp creator, check catalog)
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'temp-creator@example.com');
  insert into public.profiles (id, username, display_name) values ('00000000-0000-0000-0000-0000000000f1', 'temp_creator', 'Temp Creator');
  perform _login('00000000-0000-0000-0000-0000000000f1');
  insert into public.blueprints (creator_id, title, price_gems, snapshot, is_published)
    values (auth.uid(), 'Surviving Archive BP', 10, '{"meta":{"weather":"moonlit"},"islands":[{"id":1}],"buildings":[{"id":1}],"decorations":[]}', true)
    returning id into v_bp_id;
  perform _logout();

  perform _login('00000000-0000-0000-0000-00000000000c');
  perform public.purchase_blueprint(v_bp_id, 10);
  perform _logout();

  perform _login('00000000-0000-0000-0000-0000000000f1');
  perform public.delete_my_account_data();
  perform _logout();

  perform _login('00000000-0000-0000-0000-00000000000c');
  select exists (
    select 1 from public.list_blueprint_catalog(100, 0) as item
    where item->>'title' = 'Surviving Archive BP'
      and (item->>'owned')::boolean = true
      and item->'snapshot' is not null
  ) into v_orphaned_found;
  perform _logout();

  perform _check('SEC-43 RPC privacy, promo throttling persistence, comment/blob/semicolon trigger blocks, blitz join-by-code & orphaned BP catalog',
    b_anon_slots and b_cross_unlocks and b_comment_trig and b_replace_trig and b_blob_trig and b_semi_str_trig
    and v_promo_throttled and (v_joined->>'id') = (v_match->>'id') and v_orphaned_found,
    format('slots=%s unlocks=%s cmt=%s rep=%s blob=%s semi=%s promo=%s blitz=%s bp=%s',
      b_anon_slots, b_cross_unlocks, b_comment_trig, b_replace_trig, b_blob_trig, b_semi_str_trig,
      v_promo_throttled, ((v_joined->>'id') = (v_match->>'id')), v_orphaned_found));
exception when others then
  perform _logout();
  perform _check('SEC-43 RPC privacy, promo throttling persistence, comment/blob trigger blocks, blitz join-by-code & orphaned BP catalog', false, 'error: ' || sqlerrm);
end $$;

-- ---------- report ----------
select case when passed then 'PASS' else 'FAIL' end as result, name, nullif(detail, '') as detail
  from public._results order by seq;
select count(*) filter (where not passed) as failed, count(*) as total,
       (count(*) filter (where not passed) > 0) as has_failed
  from public._results \gset
\echo
\echo :failed of :total checks failed
\if :has_failed
  \echo SECURITY TESTS FAILED
  select 1/0 as security_tests_failed;
\endif
