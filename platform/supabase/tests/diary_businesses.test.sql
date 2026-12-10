-- More than one business (20270128).
--   npx supabase test db --workdir platform
--
-- Carla sells lunches (her first business) and opens a second one, cakes.
-- Each keeps its own lines, days, open days and salary; her day, the one the
-- campaign counts, is kept when either business recorded it (D3). Credit reads
-- her first business only (D5). Dani, another woman, can reach none of it.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(54);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000b0a01', 'b-carla@test'),
  ('00000000-0000-0000-0000-0000000b0a02', 'b-dani@test'),
  ('00000000-0000-0000-0000-0000000b0a03', 'b-eva@test'),
  ('00000000-0000-0000-0000-0000000b0a04', 'b-fia@test');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000b0e01', '00000000-0000-0000-0000-0000000b0a01', 'pgTAP Carla', 'Marmitas da Carla'),
  ('00000000-0000-0000-0000-0000000b0e02', '00000000-0000-0000-0000-0000000b0a02', 'pgTAP Dani', null);

create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- What the test keeps between steps: the businesses, and the day.
create temp table k (key text primary key, id uuid) on commit drop;
grant select, insert on k to authenticated;
create temp table t on commit drop as select private.sp_today() as today, private.sp_today() - 1 as yesterday;
grant select on t to authenticated;

-- ------------------------------------------------------------------ enrolment
select is((select count(*)::integer from diary_businesses where entrepreneur_id = '00000000-0000-0000-0000-0000000b0e01'), 1,
          'a woman who enrols has exactly one business');
select is((select name from diary_businesses where entrepreneur_id = '00000000-0000-0000-0000-0000000b0e01' and is_first),
          'Marmitas da Carla', 'her first business carries the name she gave at enrolment');
select is((select count(*)::integer from entrepreneurs e
            where not exists (select 1 from diary_businesses b where b.entrepreneur_id = e.id and b.is_first)), 0,
          'every woman already enrolled has a first business');

select ok(not has_function_privilege('anon', 'public.diary_business_add(jsonb)', 'execute'), 'anon cannot add a business');
select ok(has_function_privilege('authenticated', 'public.diary_business_add(jsonb)', 'execute'), 'a signed-in woman can');
select ok(not has_function_privilege('authenticated', 'private.business_record(uuid, text, date, jsonb, boolean, text)', 'execute'),
          'nobody writes a business''s day except through the diary');

-- ------------------------------------------------------------------ Carla
select pg_temp.as_user('00000000-0000-0000-0000-0000000b0a01');
set local role authenticated;

insert into k select 'first', (b ->> 'id')::uuid from jsonb_array_elements(public.diary_businesses()) b;
insert into k select 'cakes', (public.diary_business_add(
  '{"name":"Bolos da Carla","city":"Recife","state_uf":"pe","months_operating":"12","formalization":"mei"}') ->> 'id')::uuid;

select is(jsonb_array_length(public.diary_businesses()), 2, 'she adds a second business');
select is((public.diary_businesses() -> 0 ->> 'is_first')::boolean, true, 'her first business comes first');
select throws_ok($$ select public.diary_business_add('{"name":"   "}') $$, '22023', 'business_name_invalid', 'a new business needs a name');
select throws_ok($$ select public.diary_business_add('{"name":"Costura","formalization":"maybe"}') $$, '22023', 'business_profile_invalid',
                 'its profile is checked');

-- Each business has its own profile.
select is((select b ->> 'city' from jsonb_array_elements(public.diary_businesses()) b where b ->> 'id' = (select id from k where key = 'cakes')::text),
          'Recife', 'the cakes are in their own city');
select is((select b ->> 'state_uf' || '/' || (b ->> 'months_operating') || '/' || (b ->> 'formalization')
             from jsonb_array_elements(public.diary_businesses()) b where b ->> 'id' = (select id from k where key = 'cakes')::text),
          'PE/12/mei', 'with their own state, age and CNPJ');
select lives_ok($$ select public.diary_business_update((select id from k where key = 'first'),
                     '{"name":"Marmitas da Carla","city":"Olinda","state_uf":"PE","formalization":"none"}') $$,
                'she fills in her first business''s profile');

-- A sale in each, today: the first through the call an older browser makes.
select lives_ok($$ select public.diary_record(gen_random_uuid(), (select today from t),
                     '[{"kind":"sale","amount_cents":10000,"payment_method":"pix"}]'::jsonb) $$,
                'a record without a business goes to her first one');
select lives_ok($$ select public.diary_record(gen_random_uuid(), (select today from t),
                     '[{"kind":"sale","amount_cents":25000,"payment_method":"cash"}]'::jsonb,
                     p_business_id => (select id from k where key = 'cakes')) $$,
                'and one with a business goes to it');

select is((select (public.diary_history(1) -> 0 -> 'entries' -> 0 ->> 'amount_cents')::bigint), 10000::bigint,
          'her first business''s day holds its own sale');
select is((select jsonb_array_length(public.diary_history(1) -> 0 -> 'entries')), 1, 'and only it');
select is((select (public.diary_history(1, (select id from k where key = 'cakes')) -> 0 -> 'entries' -> 0 ->> 'amount_cents')::bigint),
          25000::bigint, 'the cakes'' day holds the cakes'' sale');
select is((public.diary_month((select id from k where key = 'cakes')) ->> 'sales_cents')::bigint, 25000::bigint,
          'each business''s month adds its own sales');
select is((public.diary_month() ->> 'sales_cents')::bigint, 10000::bigint, 'and her first business''s, its own');
select is((public.diary_month_statement(null, (select id from k where key = 'cakes')) ->> 'sales_cents')::bigint, 25000::bigint,
          'the report of a business is that business''s');

-- Yesterday: lunches closed, cakes quiet too, then a cake sold.
select lives_ok($$ select public.diary_record(gen_random_uuid(), (select yesterday from t), '[]'::jsonb, true, 'closed') $$,
                'a closed day for her first business');
select lives_ok($$ select public.diary_record(gen_random_uuid(), (select yesterday from t), '[]'::jsonb, true, 'no_sales',
                     p_business_id => (select id from k where key = 'cakes')) $$,
                'a quiet day for the cakes');

-- Settings belong to the business.
select lives_ok($$ select public.diary_open_days_set('{6,7}', (select id from k where key = 'cakes')) $$, 'the cakes open on weekends');
select lives_ok($$ select public.diary_monthly_need_set(150000, (select id from k where key = 'cakes')) $$, 'and pay her R$ 1.500');
select is((public.diary_month((select id from k where key = 'cakes')) ->> 'monthly_need_cents')::bigint, 150000::bigint,
          'the salary is the business''s (D4)');
select is(public.diary_month() ->> 'monthly_need_cents', null, 'her first business''s stays unset');
select lives_ok($$ select public.diary_open_days_set('{1,2,3,4,5}') $$, 'the lunches open on weekdays');

-- Correcting a cake sale keeps it among the cakes.
select lives_ok($$ select public.diary_correct_entry(
                     (select (public.diary_history(1, (select id from k where key = 'cakes')) -> 0 -> 'entries' -> 0 ->> 'id')::uuid),
                     '{"kind":"sale","amount_cents":30000,"payment_method":"cash"}'::jsonb, gen_random_uuid()) $$,
                'she corrects the cake sale');
select is((public.diary_month((select id from k where key = 'cakes')) ->> 'sales_cents')::bigint, 30000::bigint,
          'the correction stays in its business');

-- Archiving.
select throws_ok($$ select public.diary_business_archive((select id from k where key = 'first')) $$, 'P0001', 'first_business_stays',
                 'her first business cannot be archived');
select lives_ok($$ select public.diary_business_archive((select id from k where key = 'cakes')) $$, 'the cakes can');
select throws_ok($$ select public.diary_record(gen_random_uuid(), (select today from t),
                      '[{"kind":"sale","amount_cents":100,"payment_method":"pix"}]'::jsonb,
                      p_business_id => (select id from k where key = 'cakes')) $$,
                 'P0001', 'business_archived', 'an archived business takes no new lines');
select is((public.diary_month((select id from k where key = 'cakes')) ->> 'sales_cents')::bigint, 30000::bigint,
          'and keeps its history');

select is(jsonb_array_length(public.diary_her_days(2)), 2, 'her days are hers, whichever business kept them');
select is((public.diary_businesses() -> 0 ->> 'open_days'), '[1, 2, 3, 4, 5]',
          'her first business keeps its weekdays');

-- ------------------------------------------------------------------ her day, credit
reset role;
select is((select count(*)::integer from journal_days
            where entrepreneur_id = '00000000-0000-0000-0000-0000000b0e01' and day = (select today from t)), 1,
          'two businesses recording one day make one day of hers');
select is((select no_activity from journal_days
            where entrepreneur_id = '00000000-0000-0000-0000-0000000b0e01' and day = (select yesterday from t)), true,
          'quiet in both, her day is quiet');
select is((select private.campaign_days_kept('00000000-0000-0000-0000-0000000b0e01', (select yesterday from t), (select today from t))), 2,
          'the campaign counts her days, not her businesses'' (D3)');
select is((public.journal_dre('00000000-0000-0000-0000-0000000b0e01', (select today from t), (select today from t)) ->> 'revenue_cents')::bigint,
          10000::bigint, 'credit reads her first business only (D5)');
select is((select open_days from entrepreneurs where id = '00000000-0000-0000-0000-0000000b0e01'), '{1,2,3,4,5}'::smallint[],
          'with the cakes archived, her open days are the lunches'' alone');
update diary_businesses set archived_at = null where id = (select id from k where key = 'cakes');
select is((select open_days from entrepreneurs where id = '00000000-0000-0000-0000-0000000b0e01'), '{1,2,3,4,5,6,7}'::smallint[],
          'with both open, her open days are every day either opens');
select is((select city || '/' || formalization from entrepreneurs where id = '00000000-0000-0000-0000-0000000b0e01'), 'Olinda/none',
          'her record carries her first business''s profile, as credit and impact read it');
select is((select monthly_need_cents from entrepreneurs where id = '00000000-0000-0000-0000-0000000b0e01'), null::bigint,
          'and not the cakes'' salary');
update entrepreneurs set city = 'Paulista' where id = '00000000-0000-0000-0000-0000000b0e01';
select is((select city from diary_businesses where id = (select id from k where key = 'first')), 'Paulista',
          'a write straight onto her record is her first business''s');
select throws_ok($$ insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, message_id)
                    values ('00000000-0000-0000-0000-0000000b0e02', (select id from k where key = 'cakes'),
                            (select today from t), 'sale', 100, 'pix', 'pgtap-b-cross') $$,
                 '23503', null, 'a line can never sit in another woman''s business');

-- ------------------------------------------------------------------ Dani
select pg_temp.as_user('00000000-0000-0000-0000-0000000b0a02');
set local role authenticated;
select throws_ok($$ select public.diary_history(31, (select id from k where key = 'cakes')) $$, 'P0002', 'no_such_business',
                 'another woman cannot read Carla''s business');

-- ------------------------------------------------------------------ enrolling with more than one
select pg_temp.as_user('00000000-0000-0000-0000-0000000b0a03');
select lives_ok($$ select public.diary_enrol(
  '{"name":"Eva","adult_woman":true,"consented":true,"age_range":"25_34","city":"Natal","state_uf":"RN",
    "business_name":"Salão da Eva","businesses":[{"name":"Doces da Eva","city":"Natal","state_uf":"RN"}]}', 'pgtap') $$,
  'she enrols with two businesses');
reset role;
select is((select string_agg(coalesce(name, '-'), ',' order by not is_first) from diary_businesses b
             join entrepreneurs e on e.id = b.entrepreneur_id where e.profile_id = '00000000-0000-0000-0000-0000000b0a03'),
          'Salão da Eva,Doces da Eva', 'both are hers, the first named as she gave it');
select pg_temp.as_user('00000000-0000-0000-0000-0000000b0a04');
set local role authenticated;
select throws_ok($$ select public.diary_enrol(
  '{"name":"Fia","adult_woman":true,"consented":true,"age_range":"25_34","businesses":[{"name":""}]}', 'pgtap') $$,
  '22023', 'business_name_invalid', 'an unnamed second business stops her enrolment');
reset role;
select is((select count(*)::integer from entrepreneurs where profile_id = '00000000-0000-0000-0000-0000000b0a04'), 0,
          'and nothing of it is kept');

-- ------------------------------------------------------------------ the console counts her businesses
update auth.users set email = 'b-carla@test.dev' where id = '00000000-0000-0000-0000-0000000b0a01';
insert into sponsors (id, name, kind) values ('00000000-0000-0000-0000-0000000b05b1', 'pgTAP B Sponsor', 'foundation');
insert into programs (id, sponsor_id, name, period_start, period_end, funding_committed_cents, funding_deployed_cents) values
  ('00000000-0000-0000-0000-0000000b05d1', '00000000-0000-0000-0000-0000000b05b1', 'pgTAP B Campaign', '2026-06-01', '2027-05-31', 0, 0);
insert into program_participants (program_id, email, starts_on) values
  ('00000000-0000-0000-0000-0000000b05d1', 'b-carla@test.dev', '2026-06-01'),
  ('00000000-0000-0000-0000-0000000b05d1', 'b-nobody@test.dev', '2026-06-01');
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
select is((select (p ->> 'businesses')::integer from jsonb_array_elements(public.campaign_participants('00000000-0000-0000-0000-0000000b05d1')) p
            where p ->> 'email' = 'b-carla@test.dev'), 2, 'the console sees Carla keeps two businesses');
update diary_businesses set archived_at = now() where id = (select id from k where key = 'cakes');
select is((select (p ->> 'businesses')::integer from jsonb_array_elements(public.campaign_participants('00000000-0000-0000-0000-0000000b05d1')) p
            where p ->> 'email' = 'b-carla@test.dev'), 1, 'an archived one is not counted');
select ok((select p -> 'businesses' = 'null'::jsonb from jsonb_array_elements(public.campaign_participants('00000000-0000-0000-0000-0000000b05d1')) p
            where p ->> 'email' = 'b-nobody@test.dev'), 'a woman not yet enrolled has no count');

select * from finish();
rollback;
