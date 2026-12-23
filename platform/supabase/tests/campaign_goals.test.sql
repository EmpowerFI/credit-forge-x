-- A challenge has its own goals (20270216).
--   npx supabase test db --workdir platform
--
-- The January challenge's goals, on a campaign that ran from 40 days ago to
-- 11 days ago (30 days):
--   1. signup + pró-labore goal by D5        20 pts
--   2. open days + reminder time by D7       15 pts
--   3. Conexões filled by D15                15 pts
--   4. 15 days in a row by D29               50 pts
-- Ana meets them all. Bia sets her pró-labore goal on D10, too late. Cris
-- breaks her run on D11 and has too few days after it. Dani opens on
-- weekdays and records only those: her weekends count by themselves.
-- Eva is in a campaign with no goals: today's rule, unchanged.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(26);

create function pg_temp.d1() returns date language sql as $$ select private.sp_today() - 40 $$;
create function pg_temp.dn(n integer) returns date language sql as $$ select private.sp_today() - 40 + n - 1 $$;
create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

insert into auth.users (id, email, created_at) values
  ('00000000-0000-0000-0000-00000009a001', 'g-ana@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-00000009a002', 'g-bia@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-00000009a003', 'g-cris@test.dev', now() - interval '60 days'),
  ('00000000-0000-0000-0000-00000009a004', 'g-dani@test.dev', now() - interval '60 days'),
  ('00000000-0000-0000-0000-00000009a005', 'g-eva@test.dev',  now() - interval '60 days'),
  ('00000000-0000-0000-0000-00000009a006', 'g-fia@test.dev',  now() - interval '60 days');
insert into entrepreneurs (id, profile_id, display_name) values
  ('00000000-0000-0000-0000-00000009e001', '00000000-0000-0000-0000-00000009a001', 'pgTAP G Ana'),
  ('00000000-0000-0000-0000-00000009e002', '00000000-0000-0000-0000-00000009a002', 'pgTAP G Bia'),
  ('00000000-0000-0000-0000-00000009e003', '00000000-0000-0000-0000-00000009a003', 'pgTAP G Cris'),
  ('00000000-0000-0000-0000-00000009e004', '00000000-0000-0000-0000-00000009a004', 'pgTAP G Dani'),
  ('00000000-0000-0000-0000-00000009e005', '00000000-0000-0000-0000-00000009a005', 'pgTAP G Eva'),
  ('00000000-0000-0000-0000-00000009e006', '00000000-0000-0000-0000-00000009a006', 'pgTAP G Fia');

insert into sponsors (id, name, kind) values ('00000000-0000-0000-0000-00000009b001', 'pgTAP G Sponsor', 'foundation');
insert into programs (id, sponsor_id, name, period_start, period_end, funding_committed_cents, funding_deployed_cents, reward_cents) values
  ('00000000-0000-0000-0000-00000009c001', '00000000-0000-0000-0000-00000009b001', 'pgTAP G Challenge',
   pg_temp.d1(), pg_temp.dn(30), 0, 0, 5000),
  ('00000000-0000-0000-0000-00000009c002', '00000000-0000-0000-0000-00000009b001', 'pgTAP G Old rule',
   pg_temp.d1(), pg_temp.dn(30), 0, 0, 5000),
  ('00000000-0000-0000-0000-00000009c003', '00000000-0000-0000-0000-00000009b001', 'pgTAP G Next',
   private.sp_today() + 1, private.sp_today() + 30, 0, 0, 5000),
  ('00000000-0000-0000-0000-00000009c004', '00000000-0000-0000-0000-00000009b001', 'pgTAP G Running',
   private.sp_today() - 4, private.sp_today() + 25, 0, 0, 5000);
insert into program_participants (program_id, email, starts_on) values
  ('00000000-0000-0000-0000-00000009c001', 'g-ana@test.dev',  pg_temp.d1()),
  ('00000000-0000-0000-0000-00000009c001', 'g-bia@test.dev',  pg_temp.d1()),
  ('00000000-0000-0000-0000-00000009c001', 'g-cris@test.dev', pg_temp.d1()),
  ('00000000-0000-0000-0000-00000009c001', 'g-dani@test.dev', pg_temp.d1()),
  ('00000000-0000-0000-0000-00000009c002', 'g-eva@test.dev',  pg_temp.d1()),
  ('00000000-0000-0000-0000-00000009c004', 'g-fia@test.dev',  private.sp_today() - 4);

insert into campaign_goals (program_id, position, code, title, kind, actions, streak_days, due_day, points) values
  ('00000000-0000-0000-0000-00000009c001', 1, 'goal_1', 'Dê o primeiro passo',   'actions', '{signup,pay_goal}', null, 5, 20),
  ('00000000-0000-0000-0000-00000009c001', 2, 'goal_2', 'Organize sua rotina',   'actions', '{open_days,reminder}', null, 7, 15),
  ('00000000-0000-0000-0000-00000009c001', 3, 'goal_3', 'Amplie oportunidades',  'actions', '{conexoes}', null, 15, 15),
  ('00000000-0000-0000-0000-00000009c001', 4, 'goal_4', 'Construa um hábito',    'streak', null, 15, 29, 50),
  ('00000000-0000-0000-0000-00000009c004', 1, 'goal_1', 'Construa um hábito',    'streak', null, 15, 29, 50);

-- What each did, and when.
insert into diary_firsts (entrepreneur_id, kind, first_at)
select e, k, pg_temp.d1()::timestamptz + interval '12 hours'
  from unnest(array['00000000-0000-0000-0000-00000009e001', '00000000-0000-0000-0000-00000009e003',
                    '00000000-0000-0000-0000-00000009e004']::uuid[]) e,
       unnest(array['pay_goal', 'open_days', 'reminder', 'conexoes']) k;
insert into diary_firsts (entrepreneur_id, kind, first_at)
select '00000000-0000-0000-0000-00000009e002', k,
       case when k = 'pay_goal' then pg_temp.dn(10) else pg_temp.d1() end::timestamptz + interval '12 hours'
  from unnest(array['pay_goal', 'open_days', 'reminder', 'conexoes']) k;

-- Dani opens on weekdays.
update diary_businesses set open_days = '{1,2,3,4,5}' where entrepreneur_id = '00000000-0000-0000-0000-00000009e004';

insert into journal_days (entrepreneur_id, day, no_activity)
select '00000000-0000-0000-0000-00000009e001'::uuid, pg_temp.dn(n), true from generate_series(1, 15) n
union all
select '00000000-0000-0000-0000-00000009e002'::uuid, pg_temp.dn(n), true from generate_series(1, 30) n
union all
select '00000000-0000-0000-0000-00000009e003'::uuid, pg_temp.dn(n), true from generate_series(1, 30) n where n <> 11 and n < 20
union all
select '00000000-0000-0000-0000-00000009e004'::uuid, pg_temp.dn(n), true from generate_series(1, 22) n
 where extract(isodow from pg_temp.dn(n)) between 1 and 5
union all
select '00000000-0000-0000-0000-00000009e005'::uuid, pg_temp.dn(n), true from generate_series(1, 30) n
union all
select '00000000-0000-0000-0000-00000009e006'::uuid, private.sp_today() - n, true from generate_series(1, 4) n;

-- ------------------------------------------------------------------ who completes
create temp table done_now as
  select email, done from private.campaign_progress('00000000-0000-0000-0000-00000009c001', private.sp_today());
select is((select done from done_now where email = 'g-ana@test.dev'), true, 'Ana met every goal by its day: she completes');
select is((select done from done_now where email = 'g-bia@test.dev'), false, 'Bia set her pró-labore goal after D5: she does not');
select is((select done from done_now where email = 'g-cris@test.dev'), false, 'Cris broke her run with too few days left: she does not');
select is((select done from done_now where email = 'g-dani@test.dev'), true, 'Dani''s closed weekends count by themselves: she completes');
select is((select done from private.campaign_progress('00000000-0000-0000-0000-00000009c002', private.sp_today())
            where email = 'g-eva@test.dev'), true, 'a campaign with no goals keeps today''s rule');
select is((select count(*)::integer from private.campaign_progress('00000000-0000-0000-0000-00000009c001', pg_temp.dn(29))
            where done), 0, 'nobody completes before the campaign is over');

-- ------------------------------------------------------------------ each goal
create temp table bia as
  select * from private.campaign_goal_status('00000000-0000-0000-0000-00000009c001',
                                             '00000000-0000-0000-0000-00000009e002', private.sp_today());
select is((select met_on from bia where code = 'goal_1'), null, 'a goal done after its day is not met');
select is((select reachable from bia where code = 'goal_1'), false, 'nor can it be any more');
select is((select met_on from bia where code = 'goal_4'), pg_temp.dn(15), 'the run is met on its fifteenth day');
select is((select met_on from bia where code = 'goal_2'), pg_temp.d1(), 'what she did before D1 is met on D1');
select is((select progress || '/' || target from private.campaign_goal_status(
             '00000000-0000-0000-0000-00000009c001', '00000000-0000-0000-0000-00000009e003', pg_temp.dn(19))
            where code = 'goal_4'), '8/15', 'on D19, Cris''s run counts the days after the break');
select is((select progress from private.campaign_goal_status(
             '00000000-0000-0000-0000-00000009c001', '00000000-0000-0000-0000-00000009e003', private.sp_today())
            where code = 'goal_4'), 0, 'and once she stopped, her run is back to none');

select is((select pending from private.campaign_goal_status('00000000-0000-0000-0000-00000009c001',
             '00000000-0000-0000-0000-00000009e006', pg_temp.dn(3)) where code = 'goal_2'),
          '{open_days,reminder}'::text[], 'what is left of a goal leads her to the next step');

-- Fia, four days into a running campaign: today is not recorded yet and is still hers.
select is((select progress || '/' || target || ' ' || reachable from private.campaign_goal_status(
             '00000000-0000-0000-0000-00000009c004', '00000000-0000-0000-0000-00000009e006', private.sp_today())),
          '4/15 true', 'a run in progress, still reachable');
select is(private.campaign_reachable('00000000-0000-0000-0000-00000009c004', '00000000-0000-0000-0000-00000009e006',
                                     private.sp_today() + 25, private.sp_today()), true,
          'so she can still complete the campaign');
select is(private.campaign_reachable('00000000-0000-0000-0000-00000009c004', '00000000-0000-0000-0000-00000009e006',
                                     private.sp_today() + 25, private.sp_today() + 18), false,
          'with no day recorded until D23, fifteen in a row no longer fit by D29');

-- ------------------------------------------------------------------ the sponsor
select is((select (x ->> 'apt')::integer from jsonb_array_elements(
             private.campaign_on_track('00000000-0000-0000-0000-00000009c001', private.sp_today()) -> 'goals') x
            where x ->> 'code' = 'goal_1'), 3, 'three of four met the first goal');
select is((select (x ->> 'apt')::integer from jsonb_array_elements(
             private.campaign_on_track('00000000-0000-0000-0000-00000009c001', private.sp_today()) -> 'goals') x
            where x ->> 'kind' = 'completion'), 2, 'two completed');

-- ------------------------------------------------------------------ the diary
select pg_temp.as_user('00000000-0000-0000-0000-00000009a006');
set local role authenticated;
select is(jsonb_array_length(public.diary_campaign_reward() -> 'goals'), 1, 'her diary lists the campaign''s goals');
select is((public.diary_campaign_reward() ->> 'on_track')::boolean, true, 'and says she is on track');
select throws_ok($$ select * from public.campaign_goals $$, '42501', null, 'the goals are not read directly');
select throws_ok($$ select public.campaign_goals_set('00000000-0000-0000-0000-00000009c003', '[]') $$, '42501', null,
                 'she cannot set them');

-- What she does is kept with its day.
select public.diary_reminders_set(true, '08:00');
reset role;
select ok(exists (select 1 from diary_firsts where entrepreneur_id = '00000000-0000-0000-0000-00000009e006' and kind = 'reminder'),
          'saving the time of her reminder is kept');

-- ------------------------------------------------------------------ the console
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
select is(jsonb_array_length(public.campaign_goals_set('00000000-0000-0000-0000-00000009c003',
            '[{"title":"Primeiro passo","kind":"actions","actions":["signup","pay_goal"],"due_day":5,"points":20},
              {"title":"Hábito","kind":"streak","streak_days":15,"due_day":29,"points":80}]') -> 'goals'), 2,
          'the console sets a campaign''s goals before it starts');
select throws_ok($$ select public.campaign_goals_set('00000000-0000-0000-0000-00000009c003',
                   '[{"title":"Hábito","kind":"streak","streak_days":20,"due_day":10}]') $$,
                 '22023', 'campaign_goals_invalid', 'a run longer than its window is refused');
select throws_ok($$ select public.campaign_goals_set('00000000-0000-0000-0000-00000009c001', '[]') $$,
                 '22023', 'campaign_goals_locked', 'on its first day the goals lock');

select * from finish();
rollback;
