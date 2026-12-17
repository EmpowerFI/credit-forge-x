-- The MEI's monthly report and DASN (20270209).
--   npx supabase test db --workdir platform
--
-- Bia's bakery is a MEI opened last year that sells bread (indústria) and
-- resells drinks (comércio). Making a report is Premium; reading one is not.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f2a01', 'r-bia@test.dev'),
  ('00000000-0000-0000-0000-0000000f2a02', 'r-ana@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f2e01', '00000000-0000-0000-0000-0000000f2a01', 'pgTAP Bia', 'Pães da Bia'),
  ('00000000-0000-0000-0000-0000000f2e02', '00000000-0000-0000-0000-0000000f2a02', 'pgTAP Ana', 'Doces da Ana');
create temp table t on commit drop as
  select private.sp_today() as today, extract(year from private.sp_today())::int as y,
         private.first_business('00000000-0000-0000-0000-0000000f2e01') as b;
grant select on t to authenticated;
create temp table ids (id uuid) on commit drop;
grant select, insert on ids to authenticated;

create function pg_temp.as_bia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f2a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_ana() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f2a02', 'role', 'authenticated')::text, true);
$$;

insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, message_id)
select '00000000-0000-0000-0000-0000000f2e01', b, make_date(y, 1, 15), 'sale', 300000, 'pix', 'r-bia-1' from t;

select pg_temp.as_bia();
set local role authenticated;

select throws_ok($$ select public.diary_mei_report_draft(null, (select y from t), 1) $$,
                 '22023', 'mei_cnpj_required', 'no report without a CNPJ marked as MEI');

select from public.diary_business_fiscal_set(null, jsonb_build_object(
  'cnpj', '11222333000181', 'legal_name', 'BIA PAES', 'opened_on', make_date((select y from t) - 1, 3, 1),
  'is_mei', true, 'activities', '["industria","comercio"]'::jsonb, 'source', 'typed'));

select is(public.diary_mei_report_draft(null, (select y from t), 1) ->> 'total_cents', '300000', 'the draft shows January''s sales');
select is(public.diary_mei_report_draft(null, (select y from t), 1) -> 'saved', 'null'::jsonb, 'no report made yet');
select throws_ok($$ select public.diary_mei_report_save(null, (select y from t), 1, '{"industria": {"total_cents": 300000}}') $$,
                 'P0001', 'premium_required', 'making the report needs Premium');

set local role postgres;
insert into diary_premium_comps (entrepreneur_id, source, starts_on, ends_on)
select '00000000-0000-0000-0000-0000000f2e01', 'console', today, today + 29 from t;
set local role authenticated;

select throws_ok($$ select public.diary_mei_report_save(null, (select y from t), 1,
                    '{"industria": {"total_cents": 200000}, "comercio": {"total_cents": 50000}}') $$,
                 '22023', 'mei_report_split_mismatch', 'the split must add up to the month''s sales');
select throws_ok($$ select public.diary_mei_report_save(null, (select y from t), 1,
                    '{"industria": {"total_cents": 200000, "with_nf_cents": 200001}, "comercio": {"total_cents": 100000}}') $$,
                 '22023', 'mei_report_amount_invalid', 'more with nota than the total');
select throws_ok($$ select public.diary_mei_report_save(null, (select y from t), 1, '{"servicos": {"total_cents": 300000}}') $$,
                 '22023', 'mei_activity_invalid', 'an activity the CNPJ does not have');
select throws_ok($$ select public.diary_mei_report_save(null, (select y from t) + 1, 1, '{}') $$,
                 '22023', 'mei_period_in_future', 'no report for a month still to come');
select throws_ok($$ select public.diary_mei_report_save(null, (select y from t) - 1, 2, '{}') $$,
                 '22023', 'mei_period_before_opening', 'no report before the CNPJ opened');

insert into ids select (public.diary_mei_report_save(null, (select y from t), 1,
  '{"industria": {"total_cents": 200000, "with_nf_cents": 50000}, "comercio": {"total_cents": 100000}}') ->> 'id')::uuid;
select is(public.diary_mei_report((select id from ids)) #>> '{lines,industria,without_nf_cents}', '150000',
          'what had no nota is the rest of the activity''s month');
select is(public.diary_mei_report((select id from ids)) ->> 'cnpj', '11222333000181', 'the report keeps the CNPJ');
select is(public.diary_mei_report_draft(null, (select y from t), 1) #>> '{saved,id}', (select id::text from ids),
          'the draft shows the report she made');

select is(public.diary_dasn_draft(null, (select y from t)) ->> 'icms_cents', '300000',
          'comércio and indústria add up from the monthly reports');
select is(public.diary_dasn_draft(null, (select y from t)) -> 'months_missing', '[]'::jsonb, 'every month with sales has its report');

set local role postgres;
insert into journal_entries (entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, message_id)
select '00000000-0000-0000-0000-0000000f2e01', b, make_date(y, 2, 10), 'sale', 100000, 'pix', 'r-bia-2' from t;
set local role authenticated;
select is(public.diary_dasn_draft(null, (select y from t)) -> 'months_missing', '[2]'::jsonb,
          'a month with sales and no report is pointed out');

select throws_ok($$ select public.diary_dasn_save(null, (select y from t), '{"icms_cents": 250000}') $$,
                 '22023', 'dasn_employee_required', 'the DASN asks about an employee');
select throws_ok($$ select public.diary_dasn_save(null, (select y from t), '{"icms_cents": 400001, "had_employee": false}') $$,
                 '22023', 'mei_report_amount_invalid', 'comércio and indústria cannot pass the year''s sales');
select is(public.diary_dasn_save(null, (select y from t), '{"icms_cents": 250000, "had_employee": false}') #>> '{lines,iss_cents}',
          '150000', 'serviços are the rest of the year');

-- Only serviços now: the diary works out the split by itself.
select from public.diary_business_fiscal_set(null, jsonb_build_object(
  'cnpj', '11222333000181', 'legal_name', 'BIA PAES', 'opened_on', make_date((select y from t) - 1, 3, 1),
  'is_mei', true, 'activities', '["servicos"]'::jsonb, 'source', 'typed'));
select is(public.diary_mei_report_save(null, (select y from t), 2, '{"servicos": {"with_nf_cents": 1000}}') #>> '{lines,servicos,total_cents}',
          '100000', 'one activity takes the whole month');
select is(public.diary_dasn_draft(null, (select y from t)) ->> 'icms_cents', '0', 'only serviços: nothing under ICMS');

-- Premium ends: she cannot make more, but what she made stays hers to read.
set local role postgres;
update diary_premium_comps set revoked_at = now() where entrepreneur_id = '00000000-0000-0000-0000-0000000f2e01';
set local role authenticated;
select throws_ok($$ select public.diary_mei_report_save(null, (select y from t), 2, '{}') $$,
                 'P0001', 'premium_required', 'no new report after Premium ends');
select is(jsonb_array_length(public.diary_mei_reports(null, (select y from t))), 3, 'her three reports are still listed');
select is(public.diary_mei_report((select id from ids)) ->> 'total_cents', '300000', 'and she can still open one');

select pg_temp.as_ana();
select throws_ok($$ select public.diary_mei_report((select id from ids)) $$,
                 'P0002', 'mei_report_not_found', 'nobody else opens her report');

select * from finish();
rollback;
