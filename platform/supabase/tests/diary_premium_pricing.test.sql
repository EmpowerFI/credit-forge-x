-- The pricing assistant (20270215100000).
--   npx supabase test db --workdir platform
--
-- Bia's MEI sells cakes in Recife. In each of the last two complete months she
-- sold R$ 3.000 by Pix and R$ 1.000 on credit, spent R$ 1.000 on stock and took
-- R$ 500 home. Ana has no Premium.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f7a01', 'pr-bia@test.dev'),
  ('00000000-0000-0000-0000-0000000f7a02', 'pr-ana@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f7e01', '00000000-0000-0000-0000-0000000f7a01', 'pgTAP Bia', 'Bia Bolos'),
  ('00000000-0000-0000-0000-0000000f7e02', '00000000-0000-0000-0000-0000000f7a02', 'pgTAP Ana', 'Ana Costura');

create temp table t on commit drop as
  select private.sp_today() as today, private.first_business('00000000-0000-0000-0000-0000000f7e01') as b,
         (date_trunc('month', private.sp_today()) - interval '1 month')::date as m1,
         (date_trunc('month', private.sp_today()) - interval '2 months')::date as m2;
grant select on t to authenticated;
create temp table r (j jsonb) on commit drop;
grant select, insert, delete on r to authenticated;

create function pg_temp.as_bia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f7a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_ana() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f7a02', 'role', 'authenticated')::text, true);
$$;

update diary_businesses set city = 'Recife', state = 'PE', monthly_need_cents = 200000 from t where id = t.b;
insert into diary_business_fiscal (business_id, entrepreneur_id, cnpj, legal_name, opened_on, is_mei, activities, source)
select b, '00000000-0000-0000-0000-0000000f7e01', '11222333000181', 'BIA BOLOS', date '2025-03-10', true, array['comercio'], 'typed' from t;
insert into diary_premium_comps (entrepreneur_id, source, starts_on, ends_on)
select '00000000-0000-0000-0000-0000000f7e01', 'console', today, today + 29 from t;
insert into diary_business_days (business_id, entrepreneur_id, day)
select b, '00000000-0000-0000-0000-0000000f7e01', d from t, unnest(array[m1 + 9, m2 + 9]) d on conflict do nothing;
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, category, message_id)
select '00000000-0000-0000-0000-0000000f7e01', b, m.d, x.kind, x.cents, x.method, x.category, x.id || m.n from t,
  (select m1 + 9 as d, 'a' as n from t union all select m2 + 9, 'b' from t) m,
  (values ('sale', 300000, 'pix', null, 'pr-1'), ('sale', 100000, 'credit_card', null, 'pr-2'),
          ('expense', 100000, 'pix', 'stock', 'pr-3'), ('expense', 50000, 'pix', 'withdrawal', 'pr-4')) x (kind, cents, method, category, id);

-- ------------------------------------------------------------------ what the diary knows
select pg_temp.as_bia();
set local role authenticated;
insert into r select public.diary_pricing_context();
select is((select (j ->> 'premium')::boolean from r), true, 'Bia has Premium');
select is((select (j ->> 'months')::int from r), 2, 'two complete months recorded');
select is((select (j ->> 'expenses_cents')::bigint from r), 100000::bigint, 'business expenses a month: what she takes home is not one');
select is((select (j ->> 'sales_cents')::bigint from r), 400000::bigint, 'sales a month');
select is((select (j ->> 'fee_bps')::int from r), 125, 'a quarter of her sales on credit at 4,99%: 1,25%');
select is((select (j ->> 'pro_labore_cents')::bigint from r), 200000::bigint, 'her pró-labore goal');
select is((select j ->> 'city' from r), 'Recife', 'her city');
select is((select (j #>> '{research,left}')::int from r), 10, 'ten searches this month');
set local role postgres;
select is((select (j ->> 'das_cents')::bigint from r),
          (private.mei_das_value(extract(year from private.sp_today())::int, array['comercio']) ->> 'total_cents')::bigint,
          'her DAS, as Meu MEI computes it');

-- ------------------------------------------------------------------ saving prices
select pg_temp.as_bia();
set local role authenticated;
delete from r;
insert into r select public.diary_price_save('{"name":"Bolo de pote","kind":"product","unit":"unidade","material_cents":400,"minimum_cents":900,"suggested_cents":1100,"price_cents":1200}');
select is((select jsonb_array_length(j) from r), 1, 'she saves a price');
select is((select (j -> 0 ->> 'price_cents')::bigint from r), 1200::bigint, 'the price she chose');
select public.diary_price_save(jsonb_build_object('id', (select j -> 0 ->> 'id' from r), 'name', 'Bolo de pote', 'kind', 'product',
                                                  'material_cents', 450, 'price_cents', 1300));
select is((select (public.diary_prices() -> 0 ->> 'price_cents')::bigint), 1300::bigint, 'and changes it');
select throws_ok($$ select public.diary_price_save('{"name":"","kind":"product","price_cents":100}') $$, '22023', 'price_invalid',
                 'a price needs a name');

-- ------------------------------------------------------------------ the market range
delete from r;
insert into r select public.price_research_begin('  Bolo de  Pote ', 'product');
select is((select (j ->> 'cached')::boolean from r), false, 'a new search gets a slot');
select is((select j ->> 'city' from r), 'Recife', 'what leaves the diary: the item and her city');
select ok((select not (j ?| array['name', 'email', 'cnpj', 'entrepreneur_id']) from r), 'and nothing of who she is');
select throws_ok($$ select public.price_research_finish((select (j ->> 'research_id')::uuid from r), '{"found":false}') $$, '42501', null,
                 'only the sender records a result');
set local role postgres;
select public.price_research_finish((select (j ->> 'research_id')::uuid from r),
                                    '{"found":true,"low_cents":800,"typical_cents":1000,"high_cents":1500,"sources":[]}', 31000);
select pg_temp.as_bia();
set local role authenticated;
select is((select (public.price_research_begin('bolo de pote', 'product') ->> 'cached')::boolean), true,
          'the same item and city, written another way, comes from what was kept');
select is((select (public.diary_pricing_context() #>> '{research,left}')::int), 9, 'only the new search counted');

-- The eleventh new search of the month is refused.
set local role postgres;
insert into price_research_log (entrepreneur_id, key, cached, status)
select '00000000-0000-0000-0000-0000000f7e01', 'product|x' || n || '|recife|pe', false, 'done' from generate_series(1, 9) n;
select pg_temp.as_bia();
set local role authenticated;
select throws_ok($$ select public.price_research_begin('brigadeiro', 'product') $$, 'P0001', 'pricing_research_limit',
                 'ten new searches a month');

select pg_temp.as_ana();
select throws_ok($$ select public.price_research_begin('bainha', 'service') $$, 'P0001', 'premium_required', 'searching needs Premium');
select throws_ok($$ select public.diary_price_save('{"name":"Bainha","kind":"service","price_cents":2000}') $$, 'P0001', 'premium_required',
                 'so does saving a price');

select * from finish();
rollback;
