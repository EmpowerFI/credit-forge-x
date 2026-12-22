-- The DAS and DASN on her calendar, and the DAS reserve (20270210).
--   npx supabase test db --workdir platform
--
-- Bia's MEI opened in 2025 and sells and serves (comércio + serviços), with
-- notifications on one phone. Ana's MEI has no phone subscribed. Cris has a
-- phone but turned the MEI notices off. The sender's clock is passed in, so
-- the notices are tested on fixed days whatever today is.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(48);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f3a01', 'd-bia@test.dev'),
  ('00000000-0000-0000-0000-0000000f3a02', 'd-ana@test.dev'),
  ('00000000-0000-0000-0000-0000000f3a03', 'd-cris@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f3e01', '00000000-0000-0000-0000-0000000f3a01', 'pgTAP Bia', 'Bia Bolos'),
  ('00000000-0000-0000-0000-0000000f3e02', '00000000-0000-0000-0000-0000000f3a02', 'pgTAP Ana', 'Ana Costura'),
  ('00000000-0000-0000-0000-0000000f3e03', '00000000-0000-0000-0000-0000000f3a03', 'pgTAP Cris', 'Cris Unhas');
insert into push_subscriptions (entrepreneur_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-0000000f3e01', 'https://fcm.googleapis.com/fcm/send/pgtap-bia', repeat('p', 60), repeat('a', 20)),
  ('00000000-0000-0000-0000-0000000f3e03', 'https://fcm.googleapis.com/fcm/send/pgtap-cris', repeat('p', 60), repeat('a', 20));

create temp table t on commit drop as
  select private.sp_today() as today, private.first_business('00000000-0000-0000-0000-0000000f3e01') as b;
grant select on t to authenticated;
create temp table nx (year int, month int, due date) on commit drop;
grant select, insert on nx to authenticated;

create function pg_temp.as_bia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f3a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_ana() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f3a02', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_cris() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f3a03', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.mine(p_kind text) returns bigint language sql as $$
  select count(*) from public.diary_mei_alerts where entrepreneur_id = '00000000-0000-0000-0000-0000000f3e01' and kind = p_kind
$$;

-- ------------------------------------------------------------------ the calendar
select is(private.easter(2026), date '2026-04-05', 'Easter 2026');
select is(private.easter(2027), date '2027-03-28', 'Easter 2027');
select is(private.mei_das_due(2026, 1), date '2026-02-20', 'January''s DAS falls due on 20 February');
select is(private.mei_das_due(2026, 5), date '2026-06-22', 'the 20th on a Saturday moves to Monday');
select is(private.mei_das_due(2026, 10), date '2026-11-23', 'the 20th on a holiday (Consciência Negra, a Friday) moves to Monday');
select is(private.mei_das_due(2027, 1), date '2027-02-22', 'February 2027: Saturday to Monday');
select is(private.br_no_bank_day(date '2027-02-09'), true, 'Carnival Tuesday 2027 has no bank business');
select is(private.mei_das_value(2026, array['comercio', 'servicos']) ->> 'total_cents', '8705', 'comércio + serviços in 2026: R$ 87,05');
select is(private.mei_das_value(2026, array['industria']) ->> 'total_cents', '8205', 'indústria in 2026: R$ 82,05');
select is(private.mei_das_value(2026, array['servicos']) ->> 'total_cents', '8605', 'serviços in 2026: R$ 86,05');
select is(private.mei_das_value(2099, array['servicos']) ->> 'estimated', 'true', 'a year not filled in is the latest year''s, estimated');
select is(private.mei_das_value(2026, array[]::text[]) ->> 'total_cents', null, 'no activity, no value');

-- ------------------------------------------------------------------ for her
select pg_temp.as_bia();
set local role authenticated;

select throws_ok($$ select public.diary_mei_das() $$, '22023', 'mei_cnpj_required', 'no DAS card without a MEI CNPJ');
select throws_ok($$ select * from public.mei_das_values $$, '42501', null, 'the table is read through the diary');

select from public.diary_business_fiscal_set(null, jsonb_build_object(
  'cnpj', '11222333000181', 'legal_name', 'BIA BOLOS', 'opened_on', date '2025-03-10',
  'is_mei', true, 'activities', '["comercio","servicos"]'::jsonb, 'source', 'typed'));

insert into nx select (d #>> '{next,year}')::int, (d #>> '{next,month}')::int from (select public.diary_mei_das() as d) x;
reset role;
update nx set due = private.mei_das_due(year, month);
set local role authenticated;
select is(public.diary_mei_das() #>> '{next,due_on}', (select due::text from nx), 'the next DAS and its due date');
select is((public.diary_mei_das() #>> '{next,due_on}')::date >= (select today from t), true, 'the next DAS is not past due');
select is(public.diary_mei_das() #>> '{next,paid_on}', null, 'not marked paid yet');
select is((public.diary_mei_das() #>> '{next,per_week_cents}')::bigint > 0, true, 'a weekly amount to set aside');
select is(public.diary_mei_das() ->> 'pgmei_url' like 'https://www8.receita.fazenda.gov.br/%', true, 'the link is the Receita''s own');
select is(public.diary_mei_das() #>> '{alerts,has_device}', 'true', 'her phone is subscribed');

select throws_ok($$ select public.diary_mei_das_reserve(null, (select year from nx), (select month from nx), 3000) $$,
                 'P0001', 'premium_required', 'the reserve is Premium');
select is(public.diary_mei_das_paid(null, (select year from nx), (select month from nx), true) #>> '{next,paid_on}',
          (select today::text from t), 'marking it paid is free');
select is(public.diary_mei_das() #>> '{next,per_week_cents}', '0', 'nothing more to set aside once paid');
select is(public.diary_mei_das_paid(null, (select year from nx), (select month from nx), false) #>> '{next,paid_on}',
          null, 'and it can be unmarked');
select throws_ok($$ select public.diary_mei_das_paid(null, extract(year from (select today from t))::int + 1, 1, true) $$,
                 '22023', 'mei_period_in_future', 'no paying a month still to come');
select throws_ok($$ select public.diary_mei_das_paid(null, 2025, 2, true) $$,
                 '22023', 'mei_period_before_opening', 'no DAS before the CNPJ opened');

set local role postgres;
insert into diary_premium_comps (entrepreneur_id, source, starts_on, ends_on)
select '00000000-0000-0000-0000-0000000f3e01', 'console', today, today + 29 from t;
set local role authenticated;

select is(public.diary_mei_das_reserve(null, (select year from nx), (select month from nx), 3000) #>> '{next,reserved_cents}',
          '3000', 'with Premium she sets R$ 30 aside');
select is((public.diary_mei_das() #>> '{next,per_week_cents}')::bigint,
          ceil((8705 - 3000)::numeric / (public.diary_mei_das() #>> '{next,weeks_left}')::int)::bigint,
          'the rest, spread over the weeks left');
select throws_ok($$ select public.diary_mei_das_reserve(null, (select year from nx), (select month from nx), -5000) $$,
                 '22023', 'mei_reserve_below_zero', 'the reserve never goes below zero');
select throws_ok($$ select public.diary_mei_das_reserve(null, (select year from nx), (select month from nx), 0) $$,
                 '22023', 'mei_reserve_amount_invalid', 'zero is not an amount');

select throws_ok($$ select public.diary_mei_dasn_sent(null, extract(year from (select today from t))::int, true) $$,
                 '22023', 'mei_period_in_future', 'this year''s DASN is sent next year');
select is(public.diary_mei_dasn_sent(null, 2025, true) is not null, true, 'last year''s DASN can be marked sent');

select from public.diary_mei_alerts_set(false);
select is(public.diary_mei_das() #>> '{alerts,enabled}', 'false', 'she can turn the notices off');
select from public.diary_mei_alerts_set(true);

select pg_temp.as_ana();
select throws_ok($$ select public.diary_mei_das((select b from t)) $$, 'P0002', 'no_such_business', 'Ana cannot read Bia''s DAS');
select throws_ok($$ select public.diary_mei_alert_claim() $$, '42501', null, 'only the sender claims notices');
select from public.diary_business_fiscal_set(null, jsonb_build_object(
  'cnpj', '11444777000161', 'opened_on', date '2024-01-05', 'is_mei', true, 'activities', '["servicos"]'::jsonb, 'source', 'typed'));
select pg_temp.as_cris();
select from public.diary_business_fiscal_set(null, jsonb_build_object(
  'cnpj', '99888777000100', 'opened_on', date '2024-01-05', 'is_mei', true, 'activities', '["servicos"]'::jsonb, 'source', 'typed'));
select from public.diary_mei_alerts_set(false);
reset role;

-- ------------------------------------------------------------------ the sender, on fixed days
set local role service_role;
select from public.diary_mei_alert_claim(500, timestamptz '2027-02-17 08:00-03');
select is(pg_temp.mine('das_soon'), 0::bigint, 'nothing before 9h');
select from public.diary_mei_alert_claim(500, timestamptz '2027-02-17 10:00-03');
select is(pg_temp.mine('das_soon'), 1::bigint, 'five days before the DAS of January 2027 falls due');
select from public.diary_mei_alert_claim(500, timestamptz '2027-02-18 10:00-03');
select is(pg_temp.mine('das_soon'), 1::bigint, 'once per DAS');
select from public.diary_mei_alert_claim(500, timestamptz '2027-02-22 10:00-03');
select is(pg_temp.mine('das_due'), 1::bigint, 'on the day it falls due (Monday 22)');
select is((select count(*) from diary_mei_alerts a join entrepreneurs e on e.id = a.entrepreneur_id
            where e.id in ('00000000-0000-0000-0000-0000000f3e02', '00000000-0000-0000-0000-0000000f3e03')), 0::bigint,
          'none for Ana (no phone) or Cris (notices off)');

-- February 2027 marked paid: no notice for it in March.
reset role;
insert into diary_mei_das (entrepreneur_id, cnpj, year, month, paid_on)
values ('00000000-0000-0000-0000-0000000f3e01', '11222333000181', 2027, 2, date '2027-03-10');
set local role service_role;
select from public.diary_mei_alert_claim(500, timestamptz '2027-03-17 10:00-03');
select is((select count(*) from diary_mei_alerts where entrepreneur_id = '00000000-0000-0000-0000-0000000f3e01' and ref_month = 2),
          0::bigint, 'a DAS marked paid sends nothing');

select from public.diary_mei_alert_claim(500, timestamptz '2027-05-01 10:00-03');
select is(pg_temp.mine('dasn_soon'), 1::bigint, 'on 1 May, the DASN of 2026');
reset role;
insert into diary_mei_dasn_sent (entrepreneur_id, cnpj, year, sent_on)
values ('00000000-0000-0000-0000-0000000f3e01', '11222333000181', 2026, date '2027-05-03');
set local role service_role;
select from public.diary_mei_alert_claim(500, timestamptz '2027-05-26 10:00-03');
select is(pg_temp.mine('dasn_due'), 0::bigint, 'a DASN marked sent sends nothing on 25 May');

select public.diary_mei_alert_finished(
  (select id from diary_mei_alerts where entrepreneur_id = '00000000-0000-0000-0000-0000000f3e01' and kind = 'das_due'),
  jsonb_build_array(jsonb_build_object('subscription_id',
    (select id from push_subscriptions where endpoint like '%pgtap-bia'), 'status', 'accepted', 'http_status', 201)));
select is((select outcome from diary_mei_alerts where entrepreneur_id = '00000000-0000-0000-0000-0000000f3e01' and kind = 'das_due'),
          'accepted', 'the push service''s answer is kept');
select is((select count(*) from diary_reminders where entrepreneur_id = '00000000-0000-0000-0000-0000000f3e01'), 0::bigint,
          'the daily reminders (sponsors'' numbers) are untouched');
reset role;

-- ------------------------------------------------------------------ the console
select pg_temp.as_bia();
set local role authenticated;
select throws_ok($$ select public.diary_mei_das_value_set(2027, 8715, 100, 500) $$, '42501', null, 'she cannot set the DAS values');
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select is(public.diary_mei_das_value_set(2027, 8715, 100, 500, 100, 'pgTAP') #>> '{values,0,year}', '2027',
          'the console fills in 2027');
reset role;
select is(private.mei_das_value(2027, array['comercio']) ->> 'total_cents', '8915', 'and 2027 uses it, extra included');

select * from finish();
rollback;
