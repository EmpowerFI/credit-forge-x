-- A bank statement fills past days (20270130).
--   npx supabase test db --workdir platform
--
-- Gabi's business joined the diary 20 days ago. She imports a statement and
-- confirms movements on past days: they become lines, and the days are kept
-- and marked as from a statement. Nothing she types may go back in time, and
-- a statement may go back up to 400 days, before her diary too (20270202).
-- A statement day counts for a reward only once she was in a campaign (D7),
-- and never when it is from before her diary began, nor for credit's sixty days. Hana, another woman,
-- cannot write into Gabi's import.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(28);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000c0a01', 's-gabi@test.dev'),
  ('00000000-0000-0000-0000-0000000c0a02', 's-hana@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000c0e01', '00000000-0000-0000-0000-0000000c0a01', 'pgTAP Gabi', 'Brechó da Gabi'),
  ('00000000-0000-0000-0000-0000000c0e02', '00000000-0000-0000-0000-0000000c0a02', 'pgTAP Hana', null);
update diary_businesses set created_at = now() - interval '20 days'
 where entrepreneur_id = '00000000-0000-0000-0000-0000000c0e01';
update entrepreneurs set created_at = now() - interval '20 days'
 where id = '00000000-0000-0000-0000-0000000c0e01';

create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

create temp table k (key text primary key, id uuid) on commit drop;
grant select, insert on k to authenticated;
create temp table t on commit drop as select private.sp_today() as today;
grant select on t to authenticated;

select ok(not has_function_privilege('anon', 'public.diary_statement_start(uuid, text, text, date, date, integer)', 'execute'),
          'anon cannot open an import');
select ok(has_function_privilege('authenticated', 'public.diary_statement_record(uuid, uuid, date, jsonb)', 'execute'),
          'a signed-in woman can record from one');
select ok(not has_function_privilege('authenticated', 'private.business_record(uuid, text, date, jsonb, boolean, text, uuid)', 'execute'),
          'nobody writes a past day except through an import');

-- ------------------------------------------------------------------ Gabi imports
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a01');
set local role authenticated;

insert into k select 'import', (public.diary_statement_start(null, 'ofx', 'Nubank',
  (select today - 15 from t), (select today from t), 12) ->> 'id')::uuid;
select is((public.diary_statement_start(null, 'ofx', null, (select today - 1 from t), (select today from t), 0) ->> 'since')::date,
          (select today - 20 from t), 'an import says the first day it may fill: the day her business joined');
select throws_ok($$ select public.diary_statement_start(null, 'ofx', null, (select today from t), (select today - 3 from t), 1) $$,
                 '22023', 'statement_period_invalid', 'a period that ends before it starts is refused');

select is((public.diary_statement_record((select id from k where key = 'import'), '00000000-0000-0000-0000-0000000c0f01',
            (select today - 10 from t), '[{"kind":"sale","amount_cents":4500,"payment_method":"pix"},
                                          {"kind":"expense","amount_cents":1200,"payment_method":"debit_card","category":"stock"}]')
           -> 'recorded' ->> 'lines')::integer, 2, 'she confirms two movements ten days ago');
select is((public.diary_statement_record((select id from k where key = 'import'), '00000000-0000-0000-0000-0000000c0f01',
            (select today - 10 from t), '[{"kind":"sale","amount_cents":4500,"payment_method":"pix"}]')
           -> 'recorded' ->> 'status'), 'duplicate', 'a retried request records nothing twice');
select is((public.diary_history(31) -> 0 ->> 'day')::date, (select today - 10 from t), 'the day shows in her history');

select throws_ok($$ select public.diary_record(gen_random_uuid(), (select today - 10 from t),
                     '[{"kind":"sale","amount_cents":100,"payment_method":"cash"}]') $$,
                 '22023', null, 'what she types still goes only on today or yesterday');
select throws_ok($$ select public.diary_statement_record((select id from k where key = 'import'), gen_random_uuid(),
                     (select today - 16 from t), '[{"kind":"sale","amount_cents":100,"payment_method":"pix"}]') $$,
                 '22023', 'statement_day_out_of_range', 'a day outside the import''s period is refused');
insert into k select 'wide', (public.diary_statement_start(null, 'ofx', null, (select today - 40 from t), (select today from t), 3) ->> 'id')::uuid;
select lives_ok($$ select public.diary_statement_record((select id from k where key = 'wide'), gen_random_uuid(),
                     (select today - 25 from t), '[{"kind":"sale","amount_cents":100,"payment_method":"pix"}]') $$,
                'a day before her diary began is recorded too');
select is((select count(*)::integer from jsonb_array_elements(public.diary_history(31)) h where (h ->> 'day')::date = (select today - 25 from t)),
          1, 'and shows in her history');
insert into k select 'old', (public.diary_statement_start(null, 'ofx', null, (select today - 420 from t), (select today from t), 1) ->> 'id')::uuid;
select throws_ok($$ select public.diary_statement_record((select id from k where key = 'old'), gen_random_uuid(),
                     (select today - 401 from t), '[{"kind":"sale","amount_cents":100,"payment_method":"pix"}]') $$,
                 '22023', 'statement_day_out_of_range', 'but not more than 400 days back');
select throws_ok($$ select public.diary_statement_record((select id from k where key = 'wide'), gen_random_uuid(),
                     (select today + 1 from t), '[{"kind":"sale","amount_cents":100,"payment_method":"pix"}]') $$,
                 '22023', 'statement_day_out_of_range', 'and so is a day to come');
select throws_ok($$ select public.diary_statement_record((select id from k where key = 'wide'), gen_random_uuid(),
                     (select today - 3 from t), '[]') $$,
                 '22023', 'nothing to record', 'an import records lines, not an empty day');

-- Yesterday from the statement, then a sale she types herself: the day becomes hers.
select lives_ok($$ select public.diary_statement_record((select id from k where key = 'import'), gen_random_uuid(),
                     (select today - 1 from t), '[{"kind":"sale","amount_cents":900,"payment_method":"pix"}]') $$,
                'a statement line can fall on yesterday too');
reset role;
select is((select from_statement from journal_days where entrepreneur_id = '00000000-0000-0000-0000-0000000c0e01'
            and day = (select today - 10 from t)), true, 'a day kept only from a statement says so');
select is((select count(*)::integer from journal_entries where statement_import_id = (select id from k where key = 'import')),
          3, 'each line knows its import');
select is((select lines_confirmed from statement_imports where id = (select id from k where key = 'import')),
          3, 'and the import counts what she confirmed');
select is((select from_statement from journal_days where entrepreneur_id = '00000000-0000-0000-0000-0000000c0e01'
            and day = (select today - 1 from t)), true, 'yesterday, from the statement alone');
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a01');
set local role authenticated;
select lives_ok($$ select public.diary_record(gen_random_uuid(), (select today - 1 from t),
                     '[{"kind":"sale","amount_cents":300,"payment_method":"cash"}]') $$, 'she writes a sale yesterday herself');
reset role;
select is((select from_statement from journal_days where entrepreneur_id = '00000000-0000-0000-0000-0000000c0e01'
            and day = (select today - 1 from t)), false, 'and the day is hers, not the statement''s');

-- ------------------------------------------------------------------ Hana
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a02');
set local role authenticated;
select throws_ok($$ select public.diary_statement_record((select id from k where key = 'import'), gen_random_uuid(),
                     (select today - 2 from t), '[{"kind":"sale","amount_cents":100,"payment_method":"pix"}]') $$,
                 'P0002', 'statement_not_found', 'another woman cannot write into her import');
reset role;

-- ------------------------------------------------------------------ D7: a reward
select is(private.campaign_days_kept('00000000-0000-0000-0000-0000000c0e01', (select today - 15 from t), (select today - 2 from t)),
          0, 'outside a campaign, a statement day counts for no reward');
insert into sponsors (id, name, kind) values ('00000000-0000-0000-0000-0000000c05b1', 'pgTAP S Sponsor', 'foundation');
insert into programs (id, sponsor_id, name, period_start, period_end, funding_committed_cents, funding_deployed_cents) values
  ('00000000-0000-0000-0000-0000000c05d1', '00000000-0000-0000-0000-0000000c05b1', 'pgTAP S Campaign',
   (select today - 30 from t), (select today + 60 from t), 0, 0);
insert into program_participants (program_id, email, starts_on) values
  ('00000000-0000-0000-0000-0000000c05d1', 's-gabi@test.dev', (select today - 5 from t));
select is(private.campaign_days_kept('00000000-0000-0000-0000-0000000c0e01', (select today - 15 from t), (select today - 2 from t)),
          0, 'nor one from before she joined the campaign');
update program_participants set starts_on = (select today - 12 from t) where email = 's-gabi@test.dev';
select is(private.campaign_days_kept('00000000-0000-0000-0000-0000000c0e01', (select today - 15 from t), (select today - 2 from t)),
          1, 'once she was in it, the statement day counts');
update program_participants set starts_on = (select today - 30 from t) where email = 's-gabi@test.dev';
select is(private.campaign_days_kept('00000000-0000-0000-0000-0000000c0e01', (select today - 30 from t), (select today - 2 from t)),
          1, 'a statement day before her diary began counts for no reward, even inside the campaign');
select is(private.journal_days_kept('00000000-0000-0000-0000-0000000c0e01'),
          2, 'nor for credit''s sixty days: only her diary''s own days count');

select * from finish();
rollback;
