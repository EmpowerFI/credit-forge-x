-- Projections and the export of a period (20270211).
--   npx supabase test db --workdir platform
--
-- Bia's MEI opened in 2025. She started her diary on 4 January 2027, sells
-- R$ 10.000 a month on the spot, sold R$ 6.000 in three card instalments in
-- December, and bought R$ 3.000 in two in February. The projections are read
-- on 15 March 2027 through the private function, whatever today is. Ana has
-- no Premium.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f4a01', 'p-bia@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a02', 'p-ana@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f4e01', '00000000-0000-0000-0000-0000000f4a01', 'pgTAP Bia', 'Bia Bolos'),
  ('00000000-0000-0000-0000-0000000f4e02', '00000000-0000-0000-0000-0000000f4a02', 'pgTAP Ana', 'Ana Costura');

create temp table t on commit drop as
  select private.sp_today() as today, private.first_business('00000000-0000-0000-0000-0000000f4e01') as b;
grant select on t to authenticated;
create temp table p (j jsonb) on commit drop;
grant select, insert, delete on p to authenticated;

create function pg_temp.as_bia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f4a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_ana() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f4a02', 'role', 'authenticated')::text, true);
$$;

insert into diary_business_fiscal (business_id, entrepreneur_id, cnpj, legal_name, opened_on, is_mei, activities, source)
select b, '00000000-0000-0000-0000-0000000f4e01', '11222333000181', 'BIA BOLOS', date '2025-03-10', true,
       array['comercio'], 'typed' from t;

insert into diary_business_days (business_id, entrepreneur_id, day)
select b, '00000000-0000-0000-0000-0000000f4e01', d::date from t,
       unnest(array['2027-01-04', '2027-01-10', '2027-02-10', '2027-03-10']) d;

insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, category, installments, due_on, message_id)
select '00000000-0000-0000-0000-0000000f4e01', b, x.day::date, x.kind, x.cents, x.method, x.category, x.n, x.due::date, x.id from t,
  (values
     ('2027-01-10', 'sale', 1000000, 'pix', null, 1::smallint, null, 'p-1'),
     ('2027-01-10', 'expense', 200000, 'pix', 'stock', 1::smallint, null, 'p-2'),
     ('2027-02-10', 'sale', 1000000, 'pix', null, 1::smallint, null, 'p-3'),
     ('2027-02-10', 'expense', 50000, 'pix', 'withdrawal', 1::smallint, null, 'p-4'),
     ('2027-02-20', 'expense', 300000, 'credit_card', 'equipment', 2::smallint, '2027-04-05', 'p-5'),
     ('2027-03-10', 'sale', 1000000, 'pix', null, 1::smallint, null, 'p-6'),
     ('2026-12-20', 'sale', 600000, 'credit_card', null, 3::smallint, '2027-03-10', 'p-7')
  ) x (day, kind, cents, method, category, n, due, id);

-- ------------------------------------------------------------------ the year
insert into p select private.diary_projection_at(b, date '2027-03-15') from t;

select is((select j #>> '{year,status}' from p), 'ok', 'seventy-one days of diary are enough to project');
select is((select j #>> '{year,since}' from p), '2027-01-04', 'the pace counts from her first day this year');
select is((select (j #>> '{year,sales_cents}')::bigint from p), 3000000::bigint, 'R$ 30.000 sold by 15 March (by competência)');
select is((select (j #>> '{year,projected_cents}')::bigint from p), 15295775::bigint,
          'at R$ 30.000 in 71 days, the year ends near R$ 152.957,75');
select is((select (j #>> '{year,limit_cents}')::bigint from p), 8100000::bigint, 'the 2027 MEI limit');
select is((select j #>> '{year,level}' from p), 'will_cross', 'at this pace she passes the limit');
select is((select j #>> '{year,crosses_on}' from p), '2027-07-14', 'on 14 July');
select is((select (j #>> '{year,room_per_month_cents}')::bigint from p), 510000::bigint,
          'R$ 51.000 left over ten months: R$ 5.100 a month');

-- ------------------------------------------------------------------ the cash
select is((select (j #>> '{cash,history_months}')::int from p), 2, 'January and February have days written; December does not');
select is((select (j #>> '{cash,usual_in_cents}')::bigint from p), 1000000::bigint, 'her usual month sells R$ 10.000 on the spot');
select is((select (j #>> '{cash,usual_out_cents}')::bigint from p), 100000::bigint,
          'and spends R$ 1.000 on the spot (her withdrawal and the instalments do not count)');
select is((select jsonb_array_length(j #> '{cash,months}') from p), 3, 'this month and the next two');
select is((select j #>> '{cash,months,0,period}' from p), '2027-03', 'starting with March');
select is((select (j #>> '{cash,months,0,done_in_cents}')::bigint from p), 1200000::bigint,
          'March so far: R$ 10.000 on the spot and the first R$ 2.000 instalment');
select is((select (j #>> '{cash,months,0,usual_in_cents}')::bigint from p), 516129::bigint, 'plus 16/31 of a usual month');
select is((select (j #>> '{cash,months,0,balance_cents}')::bigint from p), 1664516::bigint, 'March ends about R$ 16.645,16 up');
select is((select (j #>> '{cash,months,1,scheduled_in_cents}')::bigint from p), 200000::bigint, 'April: the second card instalment');
select is((select (j #>> '{cash,months,1,scheduled_out_cents}')::bigint from p), 150000::bigint, 'April: half the equipment');
select is((select (j #>> '{cash,months,1,balance_cents}')::bigint from p), 950000::bigint, 'April: R$ 12.000 in, R$ 2.500 out');
select is((select (j #>> '{cash,months,2,in_cents}')::bigint from p), 1200000::bigint, 'May: the last instalment and a usual month');

delete from p;
insert into p select private.diary_projection_at(b, date '2027-01-20') from t;
select is((select j #>> '{year,status}' from p), 'too_early', 'seventeen days are too few to project the year');
select is((select (j #>> '{cash,history_months}')::int from p), 0, 'no ended month yet: the cash is the instalments alone');

-- ------------------------------------------------------------------ the gate and the export
select pg_temp.as_ana();
set local role authenticated;
select throws_ok($$ select public.diary_projection() $$, 'P0001', 'premium_required', 'projections need Premium');
select throws_ok($$ select public.diary_period_export('2026-01', '2026-02') $$, 'P0001', 'premium_required', 'so does the export');

set local role postgres;
insert into diary_premium_comps (entrepreneur_id, source, starts_on, ends_on)
select '00000000-0000-0000-0000-0000000f4e01', 'console', today, today + 29 from t;
insert into diary_business_days (business_id, entrepreneur_id, day)
select b, '00000000-0000-0000-0000-0000000f4e01', today from t
on conflict do nothing;
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, message_id)
select '00000000-0000-0000-0000-0000000f4e01', b, today, 'sale', 12345, 'cash', 'p-today' from t;

select pg_temp.as_bia();
set local role authenticated;

delete from p;
insert into p select public.diary_period_export(to_char((select today from t) - interval '2 months', 'YYYY-MM'),
                                                to_char((select today from t), 'YYYY-MM'));
select is((select jsonb_array_length(j -> 'months') from p), 3, 'three months, one row each');
select is((select j #>> '{months,2,status}' from p), 'not_ended', 'this month goes in, marked as not over');
select ok((select j -> 'lines' @> jsonb_build_array(jsonb_build_object('day', (select today from t), 'amount_cents', 12345)) from p),
          'today''s sale is in it, though the month is not registered');
select throws_ok($$ select public.diary_period_export('2026-05', '2026-03') $$, '22023', 'period_order', 'from after to');
select throws_ok($$ select public.diary_period_export('2024-01', to_char((select today from t), 'YYYY-MM')) $$,
                 '22023', 'period_too_long', 'more than 24 months');
select throws_ok($$ select public.diary_period_export(to_char((select today from t), 'YYYY-MM'),
                                                     to_char((select today from t) + interval '1 month', 'YYYY-MM')) $$,
                 '22023', 'period_in_the_future', 'no month still to come');

select * from finish();
rollback;
