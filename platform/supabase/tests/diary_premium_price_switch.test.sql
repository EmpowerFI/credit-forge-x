-- A new price and who already subscribes (20270214).
--   npx supabase test db --workdir platform
--
-- Rui pays R$ 19,90 a month by Pix Automático. The price rises: nothing
-- changes for her. It drops to R$ 14,90: she may move to it with a new Pix;
-- once paid, her old authorization is handed back to be cancelled, and its
-- cancellation does not end her Premium.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(16);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000f5a01', 's-rui@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name)
values ('00000000-0000-0000-0000-0000000f5e01', '00000000-0000-0000-0000-0000000f5a01', 'pgTAP Rui', 'Rui');
create temp table t on commit drop as
  select private.sp_today() as today, '00000000-0000-0000-0000-0000000f5e01'::uuid as rui;
create temp table k (name text primary key, v jsonb) on commit drop;
grant select on t to service_role;
grant all on k to service_role;
insert into diary_subscriptions (entrepreneur_id, status, plan, price_cents, period_starts_on, period_ends_on, auto_renew,
                                 psp, psp_ref, psp_subscription_ref)
select rui, 'active', 'monthly', 1990, today - 10, today + 19, true, 'simulator', 'sw-auth-old', 'sw-sub-old' from t;
insert into diary_billing_customers (entrepreneur_id, psp, customer_ref)
select rui, 'simulator', 'sw-cus' from t;

create function pg_temp.price(p_monthly int, p_at int) returns void language sql as $$
  insert into public.diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note, set_at)
  values (p_monthly, least(19900, p_monthly * 12), 30, true, 'pgTAP', now() + make_interval(secs => p_at))
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
$$;

-- The price rises: she keeps hers.
select pg_temp.price(2490, 1);
select is(private.diary_billing_refusal((select rui from t), 'monthly', (select today from t)), 'premium_already_subscribed',
          'a higher price: nothing to do for her');
select is((select price_cents from diary_subscriptions where entrepreneur_id = (select rui from t)), 1990, 'she still pays R$ 19,90');

-- The price drops.
select pg_temp.price(1490, 2);
select is(private.diary_billing_refusal((select rui from t), 'monthly', (select today from t)), null,
          'a lower price: she may move to it');
update diary_subscriptions set status = 'grace' where entrepreneur_id = (select rui from t);
select is(private.diary_billing_refusal((select rui from t), 'monthly', (select today from t)), 'premium_already_subscribed',
          'not while a charge is failing');
update diary_subscriptions set status = 'active' where entrepreneur_id = (select rui from t);

select pg_temp.as_service();
set local role service_role;
insert into k values ('co', public.diary_billing_checkout_start((select rui from t), 'monthly', 'simulator'));
select is((select (v ->> 'price_cents')::int from k where name = 'co'), 1490, 'the new Pix is at the lower price');
select is((select (v ->> 'starts_on')::date from k where name = 'co'), (select today + 20 from t),
          'it pays the month after the one she has');
select null from public.diary_billing_checkout_ready((select (v ->> 'checkout_id')::uuid from k where name = 'co'),
  'sw-auth-new', 'sw-sub-new', 'SIMULADO', 'Guessanti', now() + interval '30 minutes');
insert into k values ('paid', public.diary_billing_apply('simulator', 'sw-ev-1', 'payment_received', jsonb_build_object(
  'payment_ref', 'sw-pay-1', 'external_ref', (select v ->> 'checkout_id' from k where name = 'co'),
  'customer_ref', 'sw-cus', 'amount_cents', 1490)));
select is((select v ->> 'applied' from k where name = 'paid'), 'first_payment', 'the new Pix is paid');
select is((select v #>> '{cancel_authorization,authorization_ref}' from k where name = 'paid'), 'sw-auth-old',
          'her old authorization is handed back to be cancelled');
reset role;

select is((select price_cents || ' ' || psp_ref || ' ' || period_ends_on::text from diary_subscriptions
            where entrepreneur_id = (select rui from t)),
          (select '1490 sw-auth-new ' || (v ->> 'paid_until') from k where name = 'co'),
          'she pays R$ 14,90 from now on, paid to the end of the new month');
select is((select refund_until from diary_subscriptions where entrepreneur_id = (select rui from t)), null,
          'no new 7 days to have it back: she did not newly subscribe');
select is((select count(*) from diary_premium_events where entrepreneur_id = (select rui from t) and kind = 'price_switched'),
          1::bigint, 'the switch is recorded');

set local role service_role;
select is(jsonb_array_length(public.diary_billing_reconcile_list('simulator') -> 'switches'), 1,
          'until cancelled, the reconciliation retries it');
select is(public.diary_billing_apply('simulator', 'sw-ev-2', 'authorization_ended',
            jsonb_build_object('authorization_ref', 'sw-auth-old', 'reason', 'REQUESTED')) ->> 'ignored',
          'nothing_renewing', 'the old authorization ending does not end her Premium');
select null from public.diary_billing_switch_done((select (v ->> 'checkout_id')::uuid from k where name = 'co'));
select is(jsonb_array_length(public.diary_billing_reconcile_list('simulator') -> 'switches'), 0, 'cancelled: done');
select is(public.diary_billing_apply('simulator', 'sw-ev-3', 'authorization_active',
            jsonb_build_object('authorization_ref', 'sw-auth-new')) ->> 'applied',
          'authorized', 'her bank confirms the new authorization');
reset role;
select is((select status || ' ' || auto_renew from diary_subscriptions where entrepreneur_id = (select rui from t)),
          'active true', 'she renews at the lower price');

select * from finish();
rollback;
