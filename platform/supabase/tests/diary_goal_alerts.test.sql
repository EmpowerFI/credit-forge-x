-- The notices about her campaign's goals (20270217).
--   npx supabase test db --workdir platform
--
-- A campaign from 10 days ago, 30 days long, with three goals:
--   goal_1  sign-up + pró-labore goal by D5   (required)
--   goal_2  open days + reminder time by D7   (optional)
--   goal_3  10 days in a row by D25           (required)
-- Ana has a phone and does nothing but record D1 to D8, misses D9, records D10.
-- Cris has a phone and set her pró-labore goal on D1. Bia did nothing and has
-- no phone. Fia has a phone, in a campaign with no goals.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(16);

create function pg_temp.dn(n integer) returns date language sql as $$ select private.sp_today() - 10 + n - 1 $$;
create function pg_temp.at(n integer, t time) returns timestamptz language sql as $$
  select (pg_temp.dn(n) + t) at time zone 'America/Sao_Paulo'
$$;
create function pg_temp.claim(n integer, t time default time '10:00') returns jsonb language sql as $$
  select public.diary_goal_alert_claim(500, pg_temp.at(n, t))
$$;
create function pg_temp.sent(p_eid uuid) returns text language sql as $$
  select coalesce(string_agg(kind || ':' || code || '@' || (sent_on - pg_temp.dn(1) + 1), ',' order by sent_on, kind), '')
    from diary_goal_alerts where entrepreneur_id = p_eid
$$;

insert into auth.users (id, email, created_at) values
  ('00000000-0000-0000-0000-0000000a7a01', 'n-ana@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000a7a02', 'n-bia@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000a7a03', 'n-cris@test.dev', now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000a7a04', 'n-fia@test.dev',  now() - interval '60 days');
insert into entrepreneurs (id, profile_id, display_name) values
  ('00000000-0000-0000-0000-0000000a7e01', '00000000-0000-0000-0000-0000000a7a01', 'pgTAP N Ana'),
  ('00000000-0000-0000-0000-0000000a7e02', '00000000-0000-0000-0000-0000000a7a02', 'pgTAP N Bia'),
  ('00000000-0000-0000-0000-0000000a7e03', '00000000-0000-0000-0000-0000000a7a03', 'pgTAP N Cris'),
  ('00000000-0000-0000-0000-0000000a7e04', '00000000-0000-0000-0000-0000000a7a04', 'pgTAP N Fia');
insert into push_subscriptions (entrepreneur_id, endpoint, p256dh, auth)
select ('00000000-0000-0000-0000-0000000a7e0' || n)::uuid, 'https://fcm.googleapis.com/fcm/send/pgtap-goal-n' || n,
       repeat('p', 60), repeat('a', 20)
  from unnest(array[1, 3, 4]) n;

insert into sponsors (id, name, kind) values ('00000000-0000-0000-0000-0000000a7b01', 'pgTAP N Sponsor', 'foundation');
insert into programs (id, sponsor_id, name, period_start, period_end, funding_committed_cents, funding_deployed_cents) values
  ('00000000-0000-0000-0000-0000000a7c01', '00000000-0000-0000-0000-0000000a7b01', 'pgTAP N Challenge',
   pg_temp.dn(1), pg_temp.dn(30), 0, 0),
  ('00000000-0000-0000-0000-0000000a7c02', '00000000-0000-0000-0000-0000000a7b01', 'pgTAP N Old rule',
   pg_temp.dn(1), pg_temp.dn(30), 0, 0);
insert into program_participants (program_id, email, starts_on) values
  ('00000000-0000-0000-0000-0000000a7c01', 'n-ana@test.dev',  pg_temp.dn(1)),
  ('00000000-0000-0000-0000-0000000a7c01', 'n-bia@test.dev',  pg_temp.dn(1)),
  ('00000000-0000-0000-0000-0000000a7c01', 'n-cris@test.dev', pg_temp.dn(1)),
  ('00000000-0000-0000-0000-0000000a7c02', 'n-fia@test.dev',  pg_temp.dn(1));
insert into campaign_goals (program_id, position, code, title, kind, actions, streak_days, due_day, points, required) values
  ('00000000-0000-0000-0000-0000000a7c01', 1, 'goal_1', 'Dê o primeiro passo', 'actions', '{signup,pay_goal}', null, 5, 20, true),
  ('00000000-0000-0000-0000-0000000a7c01', 2, 'goal_2', 'Organize sua rotina', 'actions', '{open_days,reminder}', null, 7, 15, false),
  ('00000000-0000-0000-0000-0000000a7c01', 3, 'goal_3', 'Construa um hábito',  'streak', null, 10, 25, 50, true);

insert into diary_firsts (entrepreneur_id, kind, first_at) values
  ('00000000-0000-0000-0000-0000000a7e03', 'pay_goal', pg_temp.dn(1)::timestamptz + interval '12 hours');
insert into journal_days (entrepreneur_id, day, no_activity)
select '00000000-0000-0000-0000-0000000a7e01'::uuid, pg_temp.dn(n), true from generate_series(1, 10) n where n <> 9;

select ok(not has_function_privilege('authenticated', 'public.diary_goal_alert_claim(integer, timestamptz)', 'execute'),
          'only the sender claims goal notices');
select ok(not has_function_privilege('authenticated', 'public.diary_goal_alert_finished(uuid, jsonb)', 'execute'),
          'nor records what was sent');

-- D3: two days before goal_1.
select null from pg_temp.claim(3, time '08:00');
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e01'), '', 'nothing before 9h');
select is((select c -> 0 ->> 'action' from (select pg_temp.claim(3) c) x
            where jsonb_array_length(c) > 0), 'pay_goal', 'the notice leads her to what is left of the goal');
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e01'), 'goal_soon:goal_1@3', 'Ana: goal_1 is two days off');
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e03'), '', 'Cris already met goal_1');
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e02'), '', 'no phone, no notice');
select null from pg_temp.claim(3, time '11:00');
select null from pg_temp.claim(4);
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e01'), 'goal_soon:goal_1@3', 'one notice per goal before its day');

-- D5: goal_1's day; goal_2 two days off.
select null from pg_temp.claim(5);
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e01'), 'goal_soon:goal_1@3,goal_last:goal_1@5',
          'Ana: the last day comes first, one notice a day');
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e03'), 'goal_soon:goal_2@5', 'Cris: an optional goal too');
select null from pg_temp.claim(6);
select is(pg_temp.sent('00000000-0000-0000-0000-0000000a7e01'), 'goal_soon:goal_1@3,goal_last:goal_1@5,goal_soon:goal_2@6',
          'the goal that waited goes the next day, still in its window');

-- D7 and D8: nothing broke.
select null from pg_temp.claim(7);
select null from pg_temp.claim(8);
select is((select count(*)::integer from diary_goal_alerts
            where entrepreneur_id = '00000000-0000-0000-0000-0000000a7e01' and kind = 'streak_broken'), 0,
          'no notice while her run holds');

-- D10: she missed D9 after eight days in a row.
select null from pg_temp.claim(10);
select is((select on_day - pg_temp.dn(1) + 1 from diary_goal_alerts
            where entrepreneur_id = '00000000-0000-0000-0000-0000000a7e01' and kind = 'streak_broken'), 9,
          'the morning after the break, with time left to make it again');
select is((select count(*)::integer from diary_goal_alerts
            where entrepreneur_id = '00000000-0000-0000-0000-0000000a7e03' and kind = 'streak_broken'), 0,
          'no run, nothing broken');
select is((select count(*)::integer from diary_goal_alerts
            where entrepreneur_id = '00000000-0000-0000-0000-0000000a7e04'), 0, 'a campaign with no goals sends none');

-- What the push service said.
select public.diary_goal_alert_finished(
  (select id from diary_goal_alerts where entrepreneur_id = '00000000-0000-0000-0000-0000000a7e01' and kind = 'streak_broken'),
  jsonb_build_array(jsonb_build_object('subscription_id',
    (select id from push_subscriptions where endpoint like '%pgtap-goal-n1'), 'status', 'accepted', 'http_status', 201)));
select is((select outcome from diary_goal_alerts
            where entrepreneur_id = '00000000-0000-0000-0000-0000000a7e01' and kind = 'streak_broken'), 'accepted',
          'what the push service answered is kept');

select * from finish();
rollback;
