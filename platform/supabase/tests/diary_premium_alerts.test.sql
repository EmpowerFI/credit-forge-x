-- The Premium notices on her phone (20270213).
--   npx supabase test db --workdir platform
--
-- Lia's free trial and Ana's comp end on 30 March 2027; Bia's paid year too.
-- Cris's monthly renewal failed on 21 March. Duda is in her trial with no
-- phone; Eva is in her trial but already subscribed for what follows. The
-- sender's clock is passed in, so the notices are tested on fixed days.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f4a01', 'n-lia@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a02', 'n-ana@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a03', 'n-bia@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a04', 'n-cris@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a05', 'n-duda@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a06', 'n-eva@test.dev'),
  ('00000000-0000-0000-0000-0000000f4a07', 'n-fe@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f4e01', '00000000-0000-0000-0000-0000000f4a01', 'pgTAP Lia', 'Lia'),
  ('00000000-0000-0000-0000-0000000f4e02', '00000000-0000-0000-0000-0000000f4a02', 'pgTAP Ana', 'Ana'),
  ('00000000-0000-0000-0000-0000000f4e03', '00000000-0000-0000-0000-0000000f4a03', 'pgTAP Bia', 'Bia'),
  ('00000000-0000-0000-0000-0000000f4e04', '00000000-0000-0000-0000-0000000f4a04', 'pgTAP Cris', 'Cris'),
  ('00000000-0000-0000-0000-0000000f4e05', '00000000-0000-0000-0000-0000000f4a05', 'pgTAP Duda', 'Duda'),
  ('00000000-0000-0000-0000-0000000f4e06', '00000000-0000-0000-0000-0000000f4a06', 'pgTAP Eva', 'Eva'),
  ('00000000-0000-0000-0000-0000000f4e07', '00000000-0000-0000-0000-0000000f4a07', 'pgTAP Fê', 'Fê');
insert into push_subscriptions (entrepreneur_id, endpoint, p256dh, auth)
select ('00000000-0000-0000-0000-0000000f4e0' || n)::uuid, 'https://fcm.googleapis.com/fcm/send/pgtap-n' || n,
       repeat('p', 60), repeat('a', 20)
  from unnest(array[1, 2, 3, 4, 6, 7]) n;

insert into diary_subscriptions (entrepreneur_id, status, trial_started_on, trial_ends_on) values
  ('00000000-0000-0000-0000-0000000f4e01', 'trial', '2027-03-01', '2027-03-30'),
  ('00000000-0000-0000-0000-0000000f4e05', 'trial', '2027-03-01', '2027-03-30'),
  ('00000000-0000-0000-0000-0000000f4e07', 'trial', '2027-03-12', '2027-04-10');
insert into diary_subscriptions (entrepreneur_id, status, plan, price_cents, period_starts_on, period_ends_on, auto_renew, psp,
                                 grace_ends_on, trial_started_on, trial_ends_on) values
  ('00000000-0000-0000-0000-0000000f4e03', 'active', 'annual', 19900, '2026-03-31', '2027-03-30', false, 'simulator', null, null, null),
  ('00000000-0000-0000-0000-0000000f4e04', 'grace', 'monthly', 1990, '2027-02-21', '2027-03-20', true, 'simulator', '2027-03-27', null, null),
  ('00000000-0000-0000-0000-0000000f4e06', 'active', 'monthly', 1990, '2027-03-31', '2027-04-30', true, 'simulator', null,
   '2027-03-01', '2027-03-30');
insert into diary_premium_comps (entrepreneur_id, source, starts_on, ends_on, note) values
  ('00000000-0000-0000-0000-0000000f4e02', 'console', '2027-03-01', '2027-03-30', 'pgTAP');
-- Premium is offered (in one transaction now() never moves: a second later to be the latest).
insert into diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note, set_at)
values (1990, 19900, 30, true, 'pgTAP open', now() + interval '1 second');

create function pg_temp.kinds(p_who int) returns text language sql as $$
  select coalesce(string_agg(kind, ',' order by kind), '')
    from public.diary_premium_alerts where entrepreneur_id = ('00000000-0000-0000-0000-0000000f4e0' || p_who)::uuid
$$;
create function pg_temp.claim(p_at timestamptz) returns jsonb language sql as $$
  select public.diary_premium_alert_claim(500, p_at)
$$;

select ok(not has_function_privilege('authenticated', 'public.diary_premium_alert_claim(integer, timestamptz)', 'execute'),
          'she cannot claim notices');
select ok(not has_function_privilege('anon', 'public.diary_premium_alert_finished(uuid, jsonb)', 'execute'),
          'nor finish them');

-- 22 March, before 9h: nobody.
select null from pg_temp.claim('2027-03-22 08:00-03');
select is((select count(*) from diary_premium_alerts where entrepreneur_id::text like '00000000-0000-0000-0000-0000000f4e0%'),
          0::bigint, 'nothing before 9h');

-- 22 March, 10h: Lia's trial has 9 days left; Bia's year 9; Cris's charge failed.
select null from pg_temp.claim('2027-03-22 10:00-03');
select is(pg_temp.kinds(1), '', 'a trial 9 days from its end: not yet');
select is(pg_temp.kinds(3), 'annual_soon', 'the paid year, 9 days from its end: renew');
select is(pg_temp.kinds(4), 'charge_failed', 'the monthly charge failed: leave the money in the account');

-- 24 March: 7 days left of the trial and the comp.
select null from pg_temp.claim('2027-03-24 10:00-03');
select is(pg_temp.kinds(1), 'trial_soon', 'Lia: 7 days left of her trial');
select is(pg_temp.kinds(2), 'comp_soon', 'Ana: 7 days left of her comp');
select is(pg_temp.kinds(3), 'annual_soon', 'Bia is not told twice');
select is(pg_temp.kinds(4), 'charge_failed', 'Cris is not told twice');
select is(pg_temp.kinds(5), '', 'Duda has no phone');
select is(pg_temp.kinds(6), '', 'Eva already subscribed for after her trial');

-- 30 March: the last day of each.
select is(jsonb_array_length(pg_temp.claim('2027-03-30 10:00-03')
                             -> 0 -> 'subscriptions'), 1, 'a claimed notice carries her device');
select is(pg_temp.kinds(1) || '|' || pg_temp.kinds(2) || '|' || pg_temp.kinds(3),
          'trial_last,trial_soon|comp_last,comp_soon|annual_last,annual_soon', 'the last day: one more each');

-- 31 March: over; nothing more.
select null from pg_temp.claim('2027-03-31 10:00-03');
select is((select count(*) from diary_premium_alerts where entrepreneur_id::text like '00000000-0000-0000-0000-0000000f4e0%'),
          7::bigint, 'two per period at most, one for the failed charge');

-- What the push services answered.
select public.diary_premium_alert_finished(
  (select id from diary_premium_alerts where entrepreneur_id = '00000000-0000-0000-0000-0000000f4e01' and kind = 'trial_last'),
  jsonb_build_array(jsonb_build_object('subscription_id',
    (select id from push_subscriptions where endpoint like '%pgtap-n1'), 'status', 'accepted', 'http_status', 201)));
select is((select outcome from diary_premium_alerts
            where entrepreneur_id = '00000000-0000-0000-0000-0000000f4e01' and kind = 'trial_last'),
          'accepted', 'the outcome is recorded');

-- Premium no longer offered: Fê, 6 days from the end of her trial, is not told to subscribe.
insert into diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note, set_at)
values (1990, 19900, 30, false, 'pgTAP closed', now() + interval '2 seconds');
select null from pg_temp.claim('2027-04-05 10:00-03');
select is(pg_temp.kinds(7), '', 'no notice to subscribe while Premium is not offered');
-- Offered again: she is.
insert into diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note, set_at)
values (1990, 19900, 30, true, 'pgTAP reopen', now() + interval '3 seconds');
select null from pg_temp.claim('2027-04-05 11:00-03');
select is(pg_temp.kinds(7), 'trial_soon', 'offered again: she is told');

select * from finish();
rollback;
