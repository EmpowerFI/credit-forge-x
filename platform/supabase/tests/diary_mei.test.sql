-- The MEI's fiscal basics (20270208): CNPJ data, the yearly limit, revenue by competência.
--   npx supabase test db --workdir platform
--
-- Bia's bakery is a MEI opened in April: its limit that year is nine twelfths.
-- A sale paid in three instalments counts whole in the month it happened.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(16);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000f1a01', 'm-bia@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f1e01', '00000000-0000-0000-0000-0000000f1a01', 'pgTAP Bia', 'Pães da Bia');
create temp table t on commit drop as
  select private.sp_today() as today, extract(year from private.sp_today())::int as y,
         private.first_business('00000000-0000-0000-0000-0000000f1e01') as b;
grant select on t to authenticated;

create function pg_temp.as_bia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f1a01', 'role', 'authenticated')::text, true);
$$;

select ok(private.cnpj_valid('11222333000181'), 'a CNPJ with the right check digits');
select ok(not private.cnpj_valid('11222333000182'), 'a wrong check digit');
select ok(not private.cnpj_valid('11111111111111'), 'fourteen times the same digit');
select is(private.mei_limit(2026, null), 8100000::bigint, 'R$ 81.000 a year');
select is(private.mei_limit(2026, '2026-04-10'), 6075000::bigint, 'opened in April: nine months of R$ 6.750');
select is(private.mei_limit(2026, '2025-04-10'), 8100000::bigint, 'the year after opening: the whole limit');

-- A sale in January, in three instalments paid later; a voided sale; an expense.
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, due_on, installments, message_id)
select '00000000-0000-0000-0000-0000000f1e01', b, make_date(y, 1, 15), 'sale', 300000, 'credit_card', make_date(y, 2, 15), 3, 'm-bia-1' from t;
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, message_id, voided_at, voided_by_message)
select '00000000-0000-0000-0000-0000000f1e01', b, make_date(y, 1, 16), 'sale', 999900, 'pix', 'm-bia-2', now(), 'm-bia-2v' from t;
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, category, message_id)
select '00000000-0000-0000-0000-0000000f1e01', b, make_date(y, 1, 17), 'expense', 50000, 'pix', 'stock', 'm-bia-3' from t;

select pg_temp.as_bia();
set local role authenticated;
select is(public.diary_mei() #>> '{months,0,cents}', '300000', 'the instalment sale counts whole in January; voided and expenses do not');
select is(public.diary_mei() ->> 'level', 'ok', 'far from the limit');
select is(public.diary_mei() -> 'fiscal', 'null'::jsonb, 'no CNPJ yet');

select throws_ok($$ select public.diary_business_fiscal_set(null, '{"cnpj": "11.222.333/0001-82"}') $$,
                 '22023', 'cnpj_invalid', 'a wrong CNPJ is refused');
select throws_ok($$ select public.diary_business_fiscal_set(null, '{"cnpj": "11222333000181", "activities": ["agro"]}') $$,
                 '22023', 'mei_activity_invalid', 'an unknown activity is refused');

select is(public.diary_business_fiscal_set(null, jsonb_build_object(
            'cnpj', '11.222.333/0001-81', 'legal_name', 'BIA PAES', 'cnae_code', '1091-1/02',
            'opened_on', make_date((select y from t), 4, 10), 'is_mei', true, 'activities', '["industria","comercio"]'::jsonb,
            'source', 'brasilapi')) #>> '{fiscal,cnpj}',
          '11222333000181', 'saved with the mask taken off');
select is(public.diary_mei() ->> 'limit_cents', '6075000', 'opened this April: the proportional limit');
select is(public.diary_mei() #>> '{fiscal,activities}', '["comercio", "industria"]', 'activities, sorted');
reset role;
select is((select formalization from diary_businesses where id = (select b from t)), 'mei', 'a MEI CNPJ makes the business a MEI');

-- Near the limit: 80% of 60.750 is 48.600.
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, message_id)
select '00000000-0000-0000-0000-0000000f1e01', b, make_date(y, 1, 20), 'sale', 4600000, 'pix', 'm-bia-4' from t;
select pg_temp.as_bia();
set local role authenticated;
select is(public.diary_mei() ->> 'level', 'near', 'past 80% of the limit');
reset role;

select * from finish();
rollback;
