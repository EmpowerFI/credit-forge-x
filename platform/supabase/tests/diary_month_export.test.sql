-- Her month as a spreadsheet (20270127): diary_month_export is the gate.
--   npx supabase test db --workdir platform
--
-- Ana opens Monday to Friday. Last month she recorded every weekday but one a
-- week, so the month counts: her weekends are closed days, not missing ones.
-- Bia opens every day and recorded only weekdays, so two days a week are
-- missing and the month does not count. Months are relative to today, so the
-- test does not age.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(18);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e7a1', 'x-ana@test'),
  ('00000000-0000-0000-0000-00000000e7a2', 'x-bia@test'),
  ('00000000-0000-0000-0000-00000000e7a3', 'x-nobody@test');
insert into entrepreneurs (id, profile_id, display_name, open_days) values
  ('00000000-0000-0000-0000-00000000e7e1', '00000000-0000-0000-0000-00000000e7a1', 'pgTAP Ana', '{1,2,3,4,5}'),
  ('00000000-0000-0000-0000-00000000e7e2', '00000000-0000-0000-0000-00000000e7a2', 'pgTAP Bia', '{1,2,3,4,5,6,7}');

create temp table m on commit drop as
  select date_trunc('month', private.sp_today() - interval '1 month')::date as first,
         (date_trunc('month', private.sp_today()) - interval '1 day')::date as last,
         to_char(private.sp_today() - interval '1 month', 'YYYY-MM') as period,
         to_char(private.sp_today(), 'YYYY-MM') as this_period,
         to_char(private.sp_today() - interval '2 months', 'YYYY-MM') as before_period;
grant select on m to authenticated;

-- Ana: every weekday of last month except each week's Wednesday. Mondays are
-- "no activity"; the other days carry a R$ 50 sale by Pix and Fridays a
-- R$ 20 packaging expense too. One extra sale is struck through.
insert into journal_days (entrepreneur_id, day, no_activity)
  select '00000000-0000-0000-0000-00000000e7e1'::uuid, d::date, extract(isodow from d) = 1
    from m, generate_series(m.first, m.last, interval '1 day') d
   where extract(isodow from d) between 1 and 5 and extract(isodow from d) <> 3;
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, category, message_id)
  select '00000000-0000-0000-0000-00000000e7e1'::uuid, d.day, 'sale', 5000, 'pix', null, 'pgtap-x-' || d.day
    from journal_days d where d.entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1' and not d.no_activity
  union all
  select '00000000-0000-0000-0000-00000000e7e1'::uuid, d.day, 'expense', 2000, 'cash', 'packaging', 'pgtap-xe-' || d.day
    from journal_days d where d.entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1' and extract(isodow from d.day) = 5;
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, message_id, voided_at, voided_by_message)
  select '00000000-0000-0000-0000-00000000e7e1'::uuid, m.first + 1, 'sale', 99900, 'cash', 'pgtap-x-void', now(), 'pgtap-x-void-by' from m;

-- Bia: every weekday of last month, nothing on weekends, though she opens them.
insert into journal_days (entrepreneur_id, day)
  select '00000000-0000-0000-0000-00000000e7e2'::uuid, d::date
    from m, generate_series(m.first, m.last, interval '1 day') d
   where extract(isodow from d) between 1 and 5;
insert into journal_entries (entrepreneur_id, occurred_on, kind, amount_cents, payment_method, message_id)
  select '00000000-0000-0000-0000-00000000e7e2'::uuid, m.first + 2, 'sale', 7000, 'cash', 'pgtap-xb' from m;

-- Her Friday expenses came from a bank statement (20270131's Origem column).
insert into statement_imports (id, business_id, entrepreneur_id, format, period_from, period_to, lines_suggested)
  select '00000000-0000-0000-0000-00000000e7f1', b.id, b.entrepreneur_id, 'ofx', m.first, m.last, 10
    from diary_businesses b, m where b.entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1';
update journal_entries set statement_import_id = '00000000-0000-0000-0000-00000000e7f1'
 where entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1' and kind = 'expense';

-- What the export must match, read before acting as her (she cannot read the tables).
create temp table expect on commit drop as
  select (select count(*)::integer from journal_entries where entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1' and voided_at is null) as lines,
         (select count(*)::integer from journal_days where entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1' and no_activity) as quiet,
         (select sum(amount_cents)::bigint from journal_entries
           where entrepreneur_id = '00000000-0000-0000-0000-00000000e7e1' and kind = 'sale' and voided_at is null) as sales;
grant select on expect to authenticated;

create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- ------------------------------------------------------------------ the gate
select ok(not has_function_privilege('anon', 'public.diary_month_export(text, uuid)', 'execute'), 'anon cannot export');
select ok(has_function_privilege('authenticated', 'public.diary_month_export(text, uuid)', 'execute'), 'a signed-in woman can ask');

select pg_temp.as_user('00000000-0000-0000-0000-00000000e7a1');
set local role authenticated;

create temp table ana on commit drop as select public.diary_month_export((select period from m)) as x;
select is((select x ->> 'status' from ana), 'ok', 'Ana registered last month: her closed weekends are not missing days');
select ok((select (x ->> 'closed')::integer from ana) > 0, 'her closed days are counted as such');
select is((select (x ->> 'worst_week_missing')::integer from ana), 1, 'one weekday a week missing is the tolerance');
select is((select jsonb_array_length(x -> 'lines') from ana),
          (select lines from expect),
          'every line she wrote, and only hers');
select ok(not exists (select 1 from ana, jsonb_array_elements(x -> 'lines') l where (l ->> 'amount_cents')::bigint = 99900),
          'a struck-through line is left out');
select ok(not exists (select 1 from ana, jsonb_array_elements(x -> 'lines') l
                       where (l ->> 'from_statement')::boolean <> (l ->> 'kind' = 'expense')),
          'each line says whether it came from a statement');
select ok(exists (select 1 from ana, jsonb_array_elements(x -> 'lines') l where (l ->> 'from_statement')::boolean),
          'the statement''s lines are among them');
select is((select jsonb_array_length(x -> 'quiet_days') from ana),
          (select quiet from expect),
          'the "no activity" days are listed');
select is((select x -> 'summary' from ana), public.diary_month_statement((select period from m)),
          'the summary is the Reports screen''s, figure for figure');
select is((select (x #>> '{summary,sales_cents}')::bigint from ana),
          (select sales from expect),
          'the summary''s sales add up her lines');

select is(public.diary_month_export((select this_period from m)) ->> 'status', 'not_ended', 'a month still running cannot be downloaded');
select is(public.diary_month_export((select before_period from m)) ->> 'status', 'not_kept', 'a month with nothing recorded cannot be downloaded');
select ok(not (public.diary_month_export((select this_period from m)) ? 'lines'), 'a refused month carries no lines');
select throws_ok($$ select public.diary_month_export('2026-13') $$, '22023', 'period_invalid', 'a malformed period is refused');

reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e7a2');
set local role authenticated;
select is(public.diary_month_export((select period from m)) ->> 'status', 'not_kept',
          'Bia opens on weekends and left them empty: two days a week missing');

reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e7a3');
set local role authenticated;
select throws_ok($$ select public.diary_month_export('2026-01') $$, 'P0002', 'not_enrolled', 'without a diary there is nothing to export');

select * from finish();
rollback;
