-- Marketing, the same in her month report as in her attestation (20270204).
--   npx supabase test db --workdir platform
--
-- Marketing is a variable expense unless, in each of the last three complete
-- months, she spent within 10% of the three months' average on it. A month
-- that has ended is judged with the two before it; a month still running, by
-- the three before it. The month report and the attestation agree.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(8);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000d0a02', 'a-lia@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000d0e02', '00000000-0000-0000-0000-0000000d0a02', 'pgTAP Lia', 'Bolos da Lia');
update entrepreneurs set created_at = now() - interval '200 days' where id = '00000000-0000-0000-0000-0000000d0e02';

create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create temp table t on commit drop as select date_trunc('month', private.sp_today())::date as this_month;
grant select on t to authenticated;
create function pg_temp.month(p_back integer) returns text language sql as $$
  select to_char((select this_month from t) - make_interval(months => p_back), 'YYYY-MM');
$$;

select ok(not has_function_privilege('authenticated', 'private.marketing_is_fixed(uuid, date)', 'execute'),
          'nobody asks the helper from outside');

-- R$ 20, 21 and 19 on the 10th of each of the last three complete months; nothing before.
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, category, due_on, installments, message_id)
select '00000000-0000-0000-0000-0000000d0e02', ((select this_month from t) - make_interval(months => g))::date + 9, 'expense',
       case g when 1 then 2000 when 2 then 2100 else 1900 end, 'pix', 'marketing', null, 1, gen_random_uuid()::text
  from generate_series(1, 3) g;

select pg_temp.as_user('00000000-0000-0000-0000-0000000d0a02');
set local role authenticated;
select is((public.diary_month_statement() ->> 'marketing_fixed')::boolean, true,
          'this month, judged by the three before it: fixed');
select is((public.diary_month_statement(pg_temp.month(1)) ->> 'marketing_fixed')::boolean, true,
          'last month, judged with the two before it: fixed');
select is((public.diary_month_statement(pg_temp.month(2)) ->> 'marketing_fixed')::boolean, false,
          'two months ago there was a month without any before it: variable');
select is(public.diary_attestation() -> 'biggest_fixed' ->> 'category', 'marketing',
          'and the attestation says the same as this month''s report');

set local role postgres;
-- An extra R$ 10 in a payment plan, its single instalment falling due last month.
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, category, due_on, installments, message_id)
values ('00000000-0000-0000-0000-0000000d0e02', (select this_month from t) - 45, 'expense', 1000, 'credit_card', 'marketing',
        ((select this_month from t) - interval '1 month')::date + 19, 1, gen_random_uuid()::text);
set local role authenticated;
select is((public.diary_month_statement() ->> 'marketing_fixed')::boolean, false,
          'half again as much last month, counted when it fell due: variable');
select is(public.diary_attestation() -> 'biggest_variable' ->> 'category', 'marketing', 'in the attestation too');
select is((public.diary_month_statement(pg_temp.month(1)) -> 'expenses_by_category' -> 0 ->> 'category'), 'marketing',
          'the month report still lists what she spent; only its kind changes');

select * from finish();
rollback;
