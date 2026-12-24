-- The sponsor sees each goal met, over who signed up and who started, and who goes on (20270218).
--   npx supabase test db --workdir platform
--
-- A campaign from 40 days ago to 11 days ago (30 days), two goals:
--   goal_1  sign-up + pró-labore goal by D5
--   goal_2  10 days in a row by D30
-- Ana records every day and meets both; she records again 3 days after the end.
-- Bia sets her pró-labore goal and never records a day: signed up, not started.
-- Cris sets it too, records D1-D5, stops; records again 2 days after the end.
-- Dani was authorised and never signed up: in no figure.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(15);

create function pg_temp.dn(n integer) returns date language sql as $$ select private.sp_today() - 40 + n - 1 $$;

insert into auth.users (id, email, created_at) values
  ('00000000-0000-0000-0000-0000000a8a01', 's-ana@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000a8a02', 's-bia@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-0000000a8a03', 's-cris@test.dev', now() - interval '60 days');
insert into entrepreneurs (id, profile_id, display_name) values
  ('00000000-0000-0000-0000-0000000a8e01', '00000000-0000-0000-0000-0000000a8a01', 'pgTAP S Ana'),
  ('00000000-0000-0000-0000-0000000a8e02', '00000000-0000-0000-0000-0000000a8a02', 'pgTAP S Bia'),
  ('00000000-0000-0000-0000-0000000a8e03', '00000000-0000-0000-0000-0000000a8a03', 'pgTAP S Cris');
insert into sponsors (id, name, kind) values ('00000000-0000-0000-0000-0000000a8b01', 'pgTAP S Sponsor', 'foundation');
insert into programs (id, sponsor_id, name, period_start, period_end, funding_committed_cents, funding_deployed_cents, reward_cents) values
  ('00000000-0000-0000-0000-0000000a8c01', '00000000-0000-0000-0000-0000000a8b01', 'pgTAP S Challenge',
   pg_temp.dn(1), pg_temp.dn(30), 0, 0, 5000);
insert into program_participants (program_id, email, starts_on) values
  ('00000000-0000-0000-0000-0000000a8c01', 's-ana@test.dev',  pg_temp.dn(1)),
  ('00000000-0000-0000-0000-0000000a8c01', 's-bia@test.dev',  pg_temp.dn(1)),
  ('00000000-0000-0000-0000-0000000a8c01', 's-cris@test.dev', pg_temp.dn(1)),
  ('00000000-0000-0000-0000-0000000a8c01', 's-dani@test.dev', pg_temp.dn(1));
insert into campaign_goals (program_id, position, code, title, kind, actions, streak_days, due_day, points) values
  ('00000000-0000-0000-0000-0000000a8c01', 1, 'goal_1', 'Dê o primeiro passo', 'actions', '{signup,pay_goal}', null, 5, 50),
  ('00000000-0000-0000-0000-0000000a8c01', 2, 'goal_2', 'Construa um hábito',  'streak', null, 10, 30, 50);
insert into diary_firsts (entrepreneur_id, kind, first_at)
select e, 'pay_goal', pg_temp.dn(1)::timestamptz + interval '12 hours'
  from unnest(array['00000000-0000-0000-0000-0000000a8e01', '00000000-0000-0000-0000-0000000a8e02',
                    '00000000-0000-0000-0000-0000000a8e03']::uuid[]) e;
insert into journal_days (entrepreneur_id, day, no_activity)
select '00000000-0000-0000-0000-0000000a8e01'::uuid, pg_temp.dn(n), true from generate_series(1, 30) n
union all select '00000000-0000-0000-0000-0000000a8e01'::uuid, pg_temp.dn(33), true
union all select '00000000-0000-0000-0000-0000000a8e03'::uuid, pg_temp.dn(n), true from generate_series(1, 5) n
union all select '00000000-0000-0000-0000-0000000a8e03'::uuid, pg_temp.dn(32), true;

create temp table t as
  select private.campaign_on_track('00000000-0000-0000-0000-0000000a8c01', private.sp_today()) as j;
create function pg_temp.goal(p_code text) returns jsonb language sql as $$
  select g from t, jsonb_array_elements(t.j -> 'goals') g where g ->> 'code' = p_code
$$;

select is((select (j ->> 'women')::integer from t), 3, 'signed up: the three with an account; Dani never signed up');
select is((select (j ->> 'started')::integer from t), 2, 'started: Ana and Cris recorded a day; Bia did not');
select is((pg_temp.goal('goal_1') ->> 'met')::integer, 3, 'goal_1 met by its day by all three who signed up');
select is((pg_temp.goal('goal_1') ->> 'met_started')::integer, 2, 'and by both who started');
select is((pg_temp.goal('goal_2') ->> 'met')::integer, 1, 'goal_2: only Ana kept ten days in a row');
select is((pg_temp.goal('campaign_completion') ->> 'met')::integer, 1, 'one completed the campaign');
select is((select (j ->> 'completed')::integer from t), 1, 'the campaign is over: completed is given');
select is((select c ->> 'over' from t, jsonb_array_elements(t.j -> 'continuity') c where (c ->> 'days')::int = 7), 'true',
          'the first week after the campaign is over');
select is((select (c ->> 'of_started')::integer from t, jsonb_array_elements(t.j -> 'continuity') c where (c ->> 'days')::int = 7), 2,
          'both who started recorded in it');
select is((select (c ->> 'of_completed')::integer from t, jsonb_array_elements(t.j -> 'continuity') c where (c ->> 'days')::int = 7), 1,
          'and the one who completed');
select is((select c ->> 'of_started' from t, jsonb_array_elements(t.j -> 'continuity') c where (c ->> 'days')::int = 30), null,
          'days 24-30 after it are not over yet: no figure');
select is((select private.campaign_on_track('00000000-0000-0000-0000-0000000a8c01', pg_temp.dn(20)) ->> 'completed'), null,
          'while it runs, no completed figure');

-- The console's payout list (20270219): required goals met, in place of days kept.
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
create temp table due as
  select p from jsonb_array_elements(public.campaign_rewards_due('00000000-0000-0000-0000-0000000a8c01') -> 'people') p;
select is((select (p ->> 'goals_met') || '/' || (p ->> 'goals_total') from due where p ->> 'email' = 's-ana@test.dev'), '2/2',
          'the payout list: Ana met both goals');
select is((select (p ->> 'goals_met') || '/' || (p ->> 'goals_total') from due where p ->> 'email' = 's-cris@test.dev'), '1/2',
          'Cris met one');
select is((select p ->> 'goals_total' from due where p ->> 'email' = 's-dani@test.dev'), null,
          'who never signed up has no goals figure');

select * from finish();
rollback;
