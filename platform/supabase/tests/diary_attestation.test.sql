-- An attestation of engagement, not of credit (20270203).
--   npx supabase test db --workdir platform
--
-- Iara has kept her diary for a while. Her attestation is building until
-- sixty days, issued at sixty, complete at ninety; a statement's day before
-- her diary began does not count. Her money is counted as her month is, and
-- ranked: how her clients pay most often, her biggest fixed and variable
-- expenses; marketing is variable unless she spends about the same on it in
-- each of the last three complete months. No credit offer may be proposed to a partner, at any number of days.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(25);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000d0a01', 'a-iara@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000d0e01', '00000000-0000-0000-0000-0000000d0a01', 'pgTAP Iara', 'Doces da Iara');
update entrepreneurs set created_at = now() - interval '100 days' where id = '00000000-0000-0000-0000-0000000d0e01';

create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create temp table t on commit drop as select private.sp_today() as today;
grant select on t to authenticated;

-- Days -120 to -101 come from a statement, before her diary: history only.
insert into journal_days (entrepreneur_id, day, no_activity, from_statement)
select '00000000-0000-0000-0000-0000000d0e01', (select today from t) - g, true, true from generate_series(101, 120) g;
-- She kept 59 days of her own: one short of the attestation.
insert into journal_days (entrepreneur_id, day, no_activity)
select '00000000-0000-0000-0000-0000000d0e01', (select today from t) - g, true from generate_series(1, 59) g;

select ok(not has_function_privilege('anon', 'public.diary_attestation(uuid)', 'execute'), 'anon cannot read an attestation');
select ok(not has_function_privilege('authenticated', 'private.credit_offers_paused()', 'execute'), 'nobody lifts the pause from outside');

select pg_temp.as_user('00000000-0000-0000-0000-0000000d0a01');
set local role authenticated;
select is(public.diary_attestation() ->> 'status', 'building', 'fifty-nine days: still building');
select is((public.diary_attestation() ->> 'days_kept')::integer, 59, 'the statement''s days before her diary do not count');
select is(public.diary_attestation() ->> 'issued_on', null, 'not issued yet');

set local role postgres;
insert into journal_days (entrepreneur_id, day, no_activity)
values ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 60, true);
set local role authenticated;
select is(public.diary_attestation() ->> 'status', 'issued', 'sixty days: issued');
select is((public.diary_attestation() ->> 'issued_on')::date, (select today from t) - 1,
          'issued on the day of her sixtieth day, counted in order');

set local role postgres;
insert into journal_days (entrepreneur_id, day, no_activity)
select '00000000-0000-0000-0000-0000000d0e01', (select today from t) - g, true from generate_series(61, 90) g;
set local role authenticated;
select is(public.diary_attestation() ->> 'status', 'complete', 'ninety days: complete');
select is((public.diary_attestation() ->> 'since')::date, (select today from t) - 100, 'her diary began the day she joined');

-- ------------------------------------------------------------------ her money
set local role postgres;
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, category, due_on, installments, message_id) values
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 5, 'sale', 1000, 'pix', null, null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 5, 'sale', 1000, 'pix', null, null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 4, 'sale', 9000, 'cash', null, null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 4, 'expense', 3000, 'pix', 'rent_utilities', null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 4, 'expense', 800, 'pix', 'staff', null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 3, 'expense', 2500, 'pix', 'stock', null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 3, 'expense', 900, 'debit_card', 'packaging', null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 3, 'expense', 50000, 'pix', 'equipment', null, 1, gen_random_uuid()::text),
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 3, 'expense', 70000, 'pix', 'withdrawal', null, 1, gen_random_uuid()::text),
  -- Before her diary: not hers to attest.
  ('00000000-0000-0000-0000-0000000d0e01', (select today from t) - 110, 'sale', 99999, 'credit_card', null, null, 1, gen_random_uuid()::text);
set local role authenticated;

select is(public.diary_attestation() -> 'payment' ->> 'method', 'pix', 'her clients pay by Pix most often, by line, not by value');
select is((public.diary_attestation() -> 'payment' ->> 'lines')::integer, 2, 'two of her sales were by Pix');
select is((public.diary_attestation() -> 'payment' ->> 'total_lines')::integer, 3, 'out of three sales in her diary');
select is(public.diary_attestation() -> 'biggest_fixed' ->> 'category', 'rent_utilities', 'her biggest fixed expense');
select is((public.diary_attestation() -> 'biggest_fixed' ->> 'cents')::bigint, 3000::bigint, 'and how much');
select is(public.diary_attestation() -> 'biggest_variable' ->> 'category', 'stock',
          'her biggest variable expense; equipment and her pay are not ranked');
select is((select sum((m ->> 'sales_cents')::bigint)::bigint from jsonb_array_elements(public.diary_attestation() -> 'months') m),
          11000::bigint, 'the months add her sales from her diary''s first day');
select is((select sum((m ->> 'result_cents')::bigint)::bigint from jsonb_array_elements(public.diary_attestation() -> 'months') m),
          (11000 - 3000 - 800 - 2500 - 900 - 50000)::bigint, 'sales minus expenses; what she took home is not an expense');

-- ------------------------------------------------------------------ marketing
set local role postgres;
select ok(not private.marketing_is_steady(array[2000, 2100]::bigint[]), 'two months are not enough to call marketing fixed');
select ok(not private.marketing_is_steady(array[0, 0, 0]::bigint[]), 'nor three months without any');
select ok(private.marketing_is_steady(array[2000, 2100, 1900]::bigint[]), 'within 10% of the average each month: fixed');

-- The 25th of each of the last three complete months: always within her hundred days.
create temp table mk on commit drop as
select (date_trunc('month', (select today from t)) - make_interval(months => g))::date + 24 as day, g
  from generate_series(1, 3) g;
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, category, due_on, installments, message_id)
select '00000000-0000-0000-0000-0000000d0e01', mk.day, 'expense', case mk.g when 1 then 2000 when 2 then 2100 else 1900 end,
       'pix', 'marketing', null, 1, gen_random_uuid()::text from mk;
set local role authenticated;
select is(public.diary_attestation() -> 'biggest_fixed' ->> 'category', 'marketing',
          'about the same on marketing every month: a fixed expense, and her biggest');

set local role postgres;
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, category, due_on, installments, message_id)
select '00000000-0000-0000-0000-0000000d0e01', mk.day, 'expense', 1000, 'pix', 'marketing', null, 1, gen_random_uuid()::text
  from mk where mk.g = 1;
set local role authenticated;
select is(public.diary_attestation() -> 'biggest_variable' ->> 'category', 'marketing',
          'one month half again as much: marketing goes back to variable');
select is(public.diary_attestation() -> 'biggest_fixed' ->> 'category', 'rent_utilities', 'and rent is her biggest fixed again');

-- ------------------------------------------------------------------ no credit offer
set local role postgres;
insert into passport_recipients (id, code, name, kind, active)
values ('00000000-0000-0000-0000-0000000d0b01', 'pgtap_bank', 'Banco pgTAP', 'credit_partner', true);
select throws_ok($$ select private.share_propose('00000000-0000-0000-0000-0000000d0e01', '00000000-0000-0000-0000-0000000d0b01',
                     'credit_offer', private.share_default_indicators(), 3, 30, null, null) $$,
                 'P0001', 'credit_offers_paused', 'ninety days and still no credit offer: there is no financial model yet');
select is((select count(*)::integer from share_authorisations where entrepreneur_id = '00000000-0000-0000-0000-0000000d0e01'),
          0, 'nothing was proposed');

select * from finish();
rollback;
