-- A nota fiscal for every payment (20270215).
--   npx supabase test db --workdir platform
--
-- Nina pays the year by Pix: her payment wants a nota, diary-billing asks for
-- it once, the city authorizes it and the diary shows it. She has it back in
-- her 7 days: the nota is to be cancelled. Olga's nota cannot be asked for:
-- after 5 tries the console sees it. Paula is refunded before her nota is
-- asked for: none is needed, unless one was on its way.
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
  ('00000000-0000-0000-0000-0000000f6a01', 'n-nina@test.dev'),
  ('00000000-0000-0000-0000-0000000f6a02', 'n-olga@test.dev'),
  ('00000000-0000-0000-0000-0000000f6a03', 'n-paula@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name) values
  ('00000000-0000-0000-0000-0000000f6e01', '00000000-0000-0000-0000-0000000f6a01', 'pgTAP Nina', 'Nina'),
  ('00000000-0000-0000-0000-0000000f6e02', '00000000-0000-0000-0000-0000000f6a02', 'pgTAP Olga', 'Olga'),
  ('00000000-0000-0000-0000-0000000f6e03', '00000000-0000-0000-0000-0000000f6a03', 'pgTAP Paula', 'Paula');
create temp table t on commit drop as
  select private.sp_today() as today,
         '00000000-0000-0000-0000-0000000f6e01'::uuid as nina,
         '00000000-0000-0000-0000-0000000f6e02'::uuid as olga,
         '00000000-0000-0000-0000-0000000f6e03'::uuid as paula;
create temp table k (name text primary key, v jsonb) on commit drop;
grant select on t to authenticated, service_role;
grant all on k to authenticated, service_role;

create function pg_temp.as_nina() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000f6a01', 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
$$;
create function pg_temp.invoice(p_ref text) returns text language sql as $$
  select invoice_status from public.diary_billing_payments where psp = 'nfse' and psp_ref = p_ref
$$;

-- Payments as diary_billing_paid records them (the trigger is what counts here).
insert into diary_billing_payments (entrepreneur_id, psp, psp_ref, plan, amount_cents, due_on, paid_on, status,
                                    period_starts_on, period_ends_on)
select nina, 'nfse', 'nf-pay-nina', 'annual', 19900, today, today, 'received', today, (today + interval '1 year')::date - 1 from t
union all
select olga, 'nfse', 'nf-pay-olga', 'monthly', 1990, today - 1, today - 1, 'received', today, today + 29 from t
union all
select paula, 'nfse', 'nf-pay-paula', 'monthly', 1990, today, today, 'received', today, today + 29 from t;
insert into diary_billing_payments (entrepreneur_id, psp, psp_ref, plan, amount_cents, due_on, status)
select olga, 'nfse', 'nf-pay-olga-late', 'monthly', 1990, today, 'overdue' from t;

select ok(not has_function_privilege('authenticated', 'public.diary_billing_invoice_work(text, boolean, integer)', 'execute'),
          'she cannot take the notas to ask for');
select ok(not has_function_privilege('authenticated',
            'public.diary_billing_invoice_update(text, text, text, text, text, text, text)', 'execute'),
          'nor say what the city answered');
select is(pg_temp.invoice('nf-pay-nina'), 'pending', 'a payment received wants a nota');
select is(pg_temp.invoice('nf-pay-olga-late'), null, 'a charge not paid does not');

select pg_temp.as_service();
set local role service_role;
insert into k values ('work', public.diary_billing_invoice_work('nfse'));
select is(jsonb_array_length((select v -> 'issue' from k where name = 'work')), 3, 'three notas to ask for');
select is((select v #>> '{issue,0,payment_ref}' from k where name = 'work'), 'nf-pay-olga', 'the oldest payment first');
select is(jsonb_array_length(public.diary_billing_invoice_work('nfse') -> 'issue'), 0, 'asked for once: claimed');

-- Nina's nota: asked for, then authorized; a late webhook does not undo it.
select is(public.diary_billing_invoice_update('nfse', 'nf-pay-nina', 'nf-inv-nina', 'scheduled') ->> 'applied', 'scheduled',
          'Asaas took the request');
select is(public.diary_billing_invoice_update('nfse', null, 'nf-inv-nina', 'authorized', '123',
            'https://nf.example/nina.pdf') ->> 'applied', 'authorized', 'the city authorized it');
select is(public.diary_billing_invoice_update('nfse', null, 'nf-inv-nina', 'scheduled') ->> 'applied', 'authorized',
          'a webhook out of order does not undo it');
select is(public.diary_billing_invoice_update('nfse', 'nf-pay-nina', 'nf-inv-other', 'authorized') ->> 'ignored',
          'other_invoice', 'a second nota for the same payment is not taken for hers');
reset role;

select pg_temp.as_nina();
set local role authenticated;
select is(public.diary_premium() #> '{payments,0,invoice}',
          jsonb_build_object('number', '123', 'url', 'https://nf.example/nina.pdf'), 'the diary shows her nota');
reset role;

-- She has it back in her 7 days: the nota is to be cancelled.
update diary_billing_payments set status = 'refunded', refunded_at = now() where psp = 'nfse' and psp_ref = 'nf-pay-nina';
select is(pg_temp.invoice('nf-pay-nina'), 'cancel_pending', 'refunded: her nota is to be cancelled');
select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_invoice_work('nfse') -> 'cancel',
          jsonb_build_array(jsonb_build_object('payment_ref', 'nf-pay-nina', 'invoice_ref', 'nf-inv-nina')),
          'diary-billing is asked to cancel it');
select is(public.diary_billing_invoice_update('nfse', null, 'nf-inv-nina', 'cancelling') ->> 'applied', 'cancelling',
          'the city is cancelling it');
select is(public.diary_billing_invoice_update('nfse', null, 'nf-inv-nina', 'cancelled') ->> 'applied', 'cancelled',
          'cancelled');
select is(public.diary_billing_invoice_update('nfse', null, 'nf-inv-nina', 'authorized') ->> 'applied', 'cancelled',
          'and it stays cancelled');
reset role;
select pg_temp.as_nina();
set local role authenticated;
select is(public.diary_premium() #> '{payments,0,invoice}', 'null'::jsonb, 'a cancelled nota is not shown');
reset role;

-- Olga's nota cannot be asked for.
select pg_temp.as_service();
set local role service_role;
select public.diary_billing_invoice_failed('nfse', 'nf-pay-olga', '400 invalid_municipalService: código inválido')
  from generate_series(1, 4);
select is(pg_temp.invoice('nf-pay-olga'), 'pending', 'four failures: still to be tried');
select null from public.diary_billing_invoice_failed('nfse', 'nf-pay-olga', '400 invalid_municipalService: código inválido');
select is(pg_temp.invoice('nf-pay-olga'), 'error', 'the fifth: an error for the console');
select is((select count(*) from jsonb_array_elements(public.diary_premium_billing_admin() -> 'invoice_problems') x
            where x ->> 'email' = 'n-olga@test.dev' and x ->> 'error' like '%código inválido'),
          1::bigint, 'the console shows it with what Asaas said');
reset role;

-- Paula is refunded before her nota is asked for.
update diary_billing_payments set invoice_claimed_at = null where psp = 'nfse' and psp_ref = 'nf-pay-paula';
update diary_billing_payments set status = 'refunded', refunded_at = now() where psp = 'nfse' and psp_ref = 'nf-pay-paula';
select is(pg_temp.invoice('nf-pay-paula'), 'not_needed', 'refunded before any nota: none is needed');
select pg_temp.as_service();
set local role service_role;
select is(public.diary_billing_invoice_update('nfse', 'nf-pay-paula', 'nf-inv-paula', 'scheduled') ->> 'applied',
          'cancel_pending', 'but one already on its way is cancelled once it exists');
select is(public.diary_billing_invoice_work('nfse') -> 'issue', '[]'::jsonb, 'nothing left to ask for');
reset role;

select * from finish();
rollback;
