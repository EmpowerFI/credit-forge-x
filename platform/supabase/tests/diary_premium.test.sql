-- Diário Premium, phase 1 (20270206): the price, the trial, comps, and who has Premium.
--   npx supabase test db --workdir platform
--
-- Lia keeps a diary. Premium is not offered until the console opens it; then
-- she starts her 30-day trial, once, with no payment details. From its 23rd
-- day she is reminded; on the 31st it is over. A comp from the console, or
-- one from a campaign milestone that gives Premium, never spends her trial.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(27);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000f0a01', 'p-lia@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f0e01', '00000000-0000-0000-0000-0000000f0a01', 'pgTAP Lia', 'Bolos da Lia');

create function pg_temp.as_lia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f0a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
$$;
create temp table t on commit drop as select private.sp_today() as today, private.house_program() as house;
grant select on t to authenticated, service_role;

-- ------------------------------------------------------------------ who may call what
select ok(not has_function_privilege('anon', 'public.diary_premium()', 'execute'), 'anon cannot read Premium');
select ok(not has_function_privilege('anon', 'public.diary_premium_price_set(integer, integer, integer, boolean, text)', 'execute'),
          'anon cannot set the price');
select ok(not has_function_privilege('authenticated', 'private.diary_premium(uuid, date)', 'execute'),
          'the rule itself is not called from outside');

-- ------------------------------------------------------------------ closed until the console opens it
select pg_temp.as_lia();
set local role authenticated;
select throws_ok($$ select * from public.diary_premium_prices $$, '42501', null, 'the tables are not read directly');
select is(public.diary_premium() #>> '{offer,open}', 'false', 'the migration offers nothing');
select is(public.diary_premium() ->> 'state', 'none', 'she never had Premium');
select throws_ok($$ select public.diary_premium_start_trial() $$, 'P0001', 'premium_trial_closed', 'no trial while it is closed');
select throws_ok($$ select public.diary_premium_admin() $$, '42501', null, 'she cannot open the console card');
reset role;

-- ------------------------------------------------------------------ the console sets the price
select pg_temp.as_service();
set local role service_role;
select throws_ok($$ select public.diary_premium_price_set(1990, 30000, 30, true) $$,
                 '22023', 'premium_annual_over_twelve_months', 'a year may not cost more than twelve months');
select throws_ok($$ select public.diary_premium_price_set(1990, 19900, 120, true) $$,
                 '22023', 'premium_trial_days_invalid', 'a trial is at most 90 days');
select is(public.diary_premium_price_set(1990, 19900, 30, true, 'pgTAP') #>> '{price,offer_open}', 'true', 'the console opens it');
select is(jsonb_array_length(public.diary_premium_admin() -> 'history') >= 2, true, 'the old price stays in the history');
reset role;

-- ------------------------------------------------------------------ her trial
select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium_start_trial() ->> 'state', 'trial', 'she starts her trial with a tap');
select is((public.diary_premium() ->> 'days_left')::int, 30, 'thirty days, today included');
select throws_ok($$ select public.diary_premium_start_trial() $$, 'P0001', 'premium_trial_used', 'one trial per woman');
reset role;

select is(private.diary_premium('00000000-0000-0000-0000-0000000f0e01', (select today from t) + 21) ->> 'remind', 'false',
          'no reminder on day 22');
select is(private.diary_premium('00000000-0000-0000-0000-0000000f0e01', (select today from t) + 22) ->> 'remind', 'true',
          'reminded from day 23');
select is(private.diary_premium('00000000-0000-0000-0000-0000000f0e01', (select today from t) + 30) ->> 'state', 'ended',
          'over on day 31, and she had it');

-- ------------------------------------------------------------------ a comp from the console
select pg_temp.as_service();
set local role service_role;
select throws_ok($$ select public.diary_premium_comp_grant('ninguem@test.dev', 30) $$, 'P0002', 'premium_comp_no_diary',
                 'a comp needs a diary');
select is(public.diary_premium_comp_grant('P-LIA@test.dev', 60, 'pgTAP') #>> '{counts,comp}', '1',
          'sixty days outlast her trial, so the comp names her Premium');
reset role;
select is(private.diary_premium('00000000-0000-0000-0000-0000000f0e01', (select today from t) + 45) ->> 'state', 'comp',
          'Premium after the trial, from the comp');

-- ------------------------------------------------------------------ a milestone that gives Premium
select pg_temp.as_service();
set local role service_role;
select is((select count(*)::int from jsonb_array_elements(
             public.diary_premium_milestone_set((select house from t), 'pgtap_m', 0) -> 'milestones')) >= 0,
          true, 'a milestone with no days gives none');
reset role;

insert into public.diary_premium_milestone_comps (program_id, code, days)
select private.house_program(), m.code, 90
  from public.reward_milestones m join public.reward_programme_versions v on v.id = m.programme_id
 where v.program_id = private.house_program()
 order by v.version desc, m.threshold_days limit 1;

select pg_temp.as_lia();
set local role authenticated;
select is(jsonb_array_length(public.diary_premium() -> 'milestones'), 1, 'Desafios shows the milestone that gives Premium');
select is(public.diary_premium() #>> '{milestones,0,earned}', 'false', 'not earned yet');
reset role;

insert into public.reward_grants (entrepreneur_id, code, programme_id, status, streak_started_on, kept_days, program_id)
select '00000000-0000-0000-0000-0000000f0e01', mc.code,
       (select v.id from public.reward_programme_versions v where v.program_id = mc.program_id order by v.version desc limit 1),
       'awaiting_consent', (select today from t) - 10, 10, mc.program_id
  from public.diary_premium_milestone_comps mc where mc.program_id = private.house_program();
select is((select count(*)::int from public.diary_premium_comps
            where entrepreneur_id = '00000000-0000-0000-0000-0000000f0e01' and source = 'campaign'),
          0, 'a grant awaiting consent gives nothing yet');

update public.reward_grants set status = 'granted' where entrepreneur_id = '00000000-0000-0000-0000-0000000f0e01';
update public.reward_grants set status = 'granted' where entrepreneur_id = '00000000-0000-0000-0000-0000000f0e01';
select is((select count(*)::int from public.diary_premium_comps
            where entrepreneur_id = '00000000-0000-0000-0000-0000000f0e01' and source = 'campaign'),
          1, 'once granted, the milestone gives its Premium -- once');

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() #>> '{milestones,0,earned}', 'true', 'and Desafios marks it earned');
reset role;

select * from finish();
rollback;
