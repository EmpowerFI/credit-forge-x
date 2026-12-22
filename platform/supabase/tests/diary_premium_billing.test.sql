-- Diário Premium, phase 2 (20270212): she pays, monthly by Pix Automático or
-- the year by one Pix.
--   npx supabase test db --workdir platform
--
-- Lia is in her trial and subscribes monthly: her first month starts after
-- the trial, her bank confirms the authorization, a renewal fails, is retried
-- inside the 7 days of grace and goes through; then she cancels and keeps
-- what she paid. Bia pays the year, changes her mind within 7 days and has it
-- all back. Every event counts once.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(46);

-- ------------------------------------------------------------------ fixtures
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f1a01', 'b-lia@test.dev'),
  ('00000000-0000-0000-0000-0000000f1a02', 'b-bia@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f1e01', '00000000-0000-0000-0000-0000000f1a01', 'pgTAP Lia', 'Bolos da Lia'),
  ('00000000-0000-0000-0000-0000000f1e02', '00000000-0000-0000-0000-0000000f1a02', 'pgTAP Bia', 'Costura da Bia');

create function pg_temp.as_lia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f1a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_bia() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f1a02', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
$$;
create temp table t on commit drop as
  select private.sp_today() as today,
         '00000000-0000-0000-0000-0000000f1e01'::uuid as lia,
         '00000000-0000-0000-0000-0000000f1e02'::uuid as bia;
create temp table k (name text primary key, v jsonb) on commit drop;
grant select on t to authenticated, service_role;
grant all on k to authenticated, service_role;

-- ------------------------------------------------------------------ who may call what
select ok(not has_function_privilege('authenticated', 'public.diary_billing_apply(text, text, text, jsonb, jsonb)', 'execute'),
          'she cannot feed events');
select ok(not has_function_privilege('authenticated', 'public.diary_billing_checkout_start(uuid, text, text)', 'execute'),
          'she cannot open a checkout behind the function');
select ok(not has_function_privilege('authenticated', 'public.diary_billing_sim_to_due(uuid)', 'execute'),
          'she cannot move the clock');
select ok(not has_function_privilege('anon', 'public.diary_premium_billing_admin()', 'execute'), 'anon cannot read billing');

-- ------------------------------------------------------------------ closed: no checkout
select pg_temp.as_service();
set local role service_role;
-- Whatever the database holds, close it first.
select null from public.diary_premium_price_set(1990, 19900, 30, false, 'pgTAP closed');
select throws_ok($$ select public.diary_billing_checkout_start((select lia from t), 'monthly', 'simulator') $$,
                 'P0001', 'premium_closed', 'no QR code while Premium is not offered');
reset role;
-- In one transaction now() never moves: the open price is set a second later to be the latest.
insert into diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note, set_at)
values (1990, 19900, 30, true, 'pgTAP open', now() + interval '1 second');
set local role service_role;
select throws_ok($$ select public.diary_billing_checkout_start((select lia from t), 'weekly', 'simulator') $$,
                 'P0001', 'premium_plan_invalid', 'only monthly or annual');
reset role;

-- ------------------------------------------------------------------ Lia subscribes in her trial
select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium_start_trial() ->> 'state', 'trial', 'Lia starts her trial');
select is(public.diary_premium() #>> '{can_subscribe,monthly}', 'true', 'she can subscribe in her trial');
select is(public.diary_premium() ->> 'has_payer', 'false', 'the PSP does not know her yet');
reset role;

select pg_temp.as_service();
set local role service_role;
insert into k select 'lia_co', public.diary_billing_checkout_start((select lia from t), 'monthly', 'simulator');
select is((select (v ->> 'starts_on')::date from k where name = 'lia_co'), (select today + 30 from t),
          'her first paid month starts the day after her trial');
select is((select (v ->> 'next_due_on')::date from k where name = 'lia_co'),
          (select ((today + 30 + interval '1 month')::date) from t), 'the first automatic charge is a month later');
select is((select (v ->> 'price_cents')::int from k where name = 'lia_co'), 1990, 'at the price in force');
select null from public.diary_billing_customer_set((select lia from t), 'simulator', 'sim_cus_lia');
select null from public.diary_billing_checkout_ready((select (v ->> 'checkout_id')::uuid from k where name = 'lia_co'),
                                           'sim_auth_lia', 'sim_sub_lia', '00020126SIMULADO', 'Guessanti', now() + interval '30 minutes');
reset role;

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() #>> '{checkout,payee}', 'Guessanti', 'the QR code says who charges');
select is(public.diary_premium() #>> '{checkout,simulated}', 'true', 'and that it is the simulator');
reset role;

select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_apply('simulator', 'ev1', 'payment_received',
            '{"payment_ref":"sim_pay_1","customer_ref":"sim_cus_lia","amount_cents":1990}'::jsonb) ->> 'applied',
          'first_payment', 'the QR code paid is her first payment');
select is(public.diary_billing_apply('simulator', 'ev1', 'payment_received',
            '{"payment_ref":"sim_pay_1","customer_ref":"sim_cus_lia","amount_cents":1990}'::jsonb) ->> 'duplicate',
          'true', 'the same event twice counts once');
select is(public.diary_billing_apply('simulator', 'ev1b', 'payment_received',
            '{"payment_ref":"sim_pay_1","customer_ref":"sim_cus_lia","amount_cents":1990}'::jsonb) ->> 'ignored',
          'already_received', 'the same payment under another event id counts once');
reset role;

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() ->> 'state', 'trial', 'her trial runs on: the paid month starts after it');
select is(public.diary_premium() ->> 'remind', 'false', 'and it no longer reminds her to subscribe');
select is(public.diary_premium() #>> '{subscription,renews}', 'false', 'not renewing until her bank confirms');
select is(public.diary_premium() -> 'checkout', 'null'::jsonb, 'the QR code is gone');
reset role;

select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_apply('simulator', 'ev2', 'authorization_active', '{"authorization_ref":"sim_auth_lia"}'::jsonb) ->> 'applied',
          'authorized', 'her bank confirms the authorization');
reset role;

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() #>> '{subscription,renews}', 'true', 'now it renews by itself');
select is(public.diary_premium() #>> '{can_subscribe,monthly}', 'false', 'and she cannot subscribe twice');
reset role;

-- ------------------------------------------------------------------ a renewal fails, is retried, goes through
select pg_temp.as_service();
set local role service_role;
-- The simulator's clock: today is the day the next charge falls due.
select ok((public.diary_billing_sim_to_due((select lia from t)) ->> 'shifted_days')::int > 30, 'the clock moves to the due day');
insert into k select 'fail', public.diary_billing_apply('simulator', 'ev3', 'payment_failed',
  '{"payment_ref":"sim_pay_2","customer_ref":"sim_cus_lia","instruction_ref":"sim_ins_2","reason":"PAYMENT_OVERDUE"}'::jsonb);
select is((select v ->> 'applied' from k where name = 'fail'), 'failed', 'no balance: the charge fails');
select is((select (v #>> '{retry,due_on}')::date from k where name = 'fail'), (select today + 2 from t),
          'a new attempt two days later');
reset role;

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() ->> 'state', 'grace', 'Premium goes on in the grace');
select is((public.diary_premium() ->> 'until')::date, (select today + 7 from t), 'for 7 days from the due day');
select is(public.diary_premium() #>> '{subscription,failed}', 'true', 'the diary knows the Pix failed');
reset role;

select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_apply('simulator', 'ev4', 'payment_failed',
            '{"payment_ref":"sim_pay_2","instruction_ref":"sim_ins_3","reason":"PAYMENT_OVERDUE"}'::jsonb) #>> '{retry,due_on}',
          (select (today + 2)::text from t), 'the second attempt');
select null from public.diary_billing_apply('simulator', 'ev5', 'payment_failed',
  '{"payment_ref":"sim_pay_2","instruction_ref":"sim_ins_4","reason":"PAYMENT_OVERDUE"}'::jsonb);
select is(public.diary_billing_apply('simulator', 'ev6', 'payment_failed',
            '{"payment_ref":"sim_pay_2","instruction_ref":"sim_ins_5","reason":"PAYMENT_OVERDUE"}'::jsonb) -> 'retry',
          'null'::jsonb, 'never more than three attempts');
select is(public.diary_billing_apply('simulator', 'ev7', 'payment_received',
            '{"payment_ref":"sim_pay_2","customer_ref":"sim_cus_lia","amount_cents":1990}'::jsonb) ->> 'applied',
          'renewal', 'the attempt goes through');
reset role;

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() ->> 'state', 'active', 'she is paid again');
select is((public.diary_premium() ->> 'until')::date, (select ((today + interval '1 month')::date - 1) from t),
          'for the month from the due day: paying late moves nothing');
select is(jsonb_array_length(public.diary_premium() -> 'payments'), 2, 'two receipts');
reset role;

-- ------------------------------------------------------------------ she cancels: what she paid is hers
select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_apply('simulator', 'ev8', 'authorization_ended',
            '{"authorization_ref":"sim_auth_lia","reason":"REQUESTED_BY_PAYER_USER"}'::jsonb) ->> 'applied',
          'cancelled', 'she cancels in her bank');
reset role;

select pg_temp.as_lia();
set local role authenticated;
select is(public.diary_premium() ->> 'state', 'active', 'Premium lasts to the end of the month she paid');
select is(public.diary_premium() #>> '{subscription,renews}', 'false', 'and nothing more is charged');
reset role;

-- ------------------------------------------------------------------ Bia pays the year, then has it back
select pg_temp.as_service();
set local role service_role;
insert into k select 'bia_co', public.diary_billing_checkout_start((select bia from t), 'annual', 'simulator');
select is((select (v ->> 'starts_on')::date from k where name = 'bia_co'), (select today from t), 'no trial: the year starts today');
select is((select v ->> 'next_due_on' from k where name = 'bia_co'), null, 'the year renews nothing by itself');
select null from public.diary_billing_customer_set((select bia from t), 'simulator', 'sim_cus_bia');
select null from public.diary_billing_checkout_ready((select (v ->> 'checkout_id')::uuid from k where name = 'bia_co'),
                                           'sim_pay_bia', null, '00020126SIMULADO', 'Guessanti', now() + interval '30 minutes');
select null from public.diary_billing_apply('simulator', 'ev9', 'payment_received',
  jsonb_build_object('payment_ref', 'sim_pay_bia', 'customer_ref', 'sim_cus_bia', 'amount_cents', 19900,
                     'external_ref', (select v ->> 'checkout_id' from k where name = 'bia_co')));
select is(public.diary_billing_targets((select bia from t)) ->> 'refund_payment_ref', 'sim_pay_bia',
          'within 7 days she may have it back');
reset role;

select pg_temp.as_bia();
set local role authenticated;
select is(public.diary_premium() ->> 'state', 'active', 'Bia has the year');
select is((public.diary_premium() #>> '{subscription,refund_until}')::date, (select today + 6 from t), 'for 7 days she can have it back');
reset role;

select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_apply('simulator', 'ev10', 'payment_refunded', '{"payment_ref":"sim_pay_bia"}'::jsonb) ->> 'applied',
          'refunded', 'the money goes back');
reset role;

select pg_temp.as_bia();
set local role authenticated;
select is(public.diary_premium() ->> 'state', 'ended', 'and Premium ends today');
reset role;

select * from finish();
rollback;
