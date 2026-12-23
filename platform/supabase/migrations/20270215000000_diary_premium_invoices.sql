-- Diário Premium: a nota fiscal for every payment (NFS-e).
--
-- The notas come from the Asaas account's company, Guessanti IT (founder's
-- confirmation, 22/12/2026, after her accountant). diary-billing asks Asaas
-- for one per payment received (POST /invoices with the payment), the year's
-- Pix and every month of Pix Automático alike, and asks for it to be
-- cancelled when the payment is refunded. The city authorizes it; Asaas's
-- webhook (INVOICE_*) brings back its number and PDF, and the diary shows it
-- beside the receipt. On dev the simulator gives a nota at once, with no PDF.
--
-- The rules live here, the calls in diary-billing:
--   * A payment received gets invoice_status 'pending' (a trigger, so every
--     path that records a payment counts: first payment, renewals, the
--     reconciliation).
--   * diary_billing_invoice_work hands diary-billing what to ask for, each
--     item claimed for 10 minutes so two calls never ask twice.
--   * A refunded payment: a nota that exists is to be cancelled
--     ('cancel_pending'); one never issued is not needed any more.
--   * Asking fails: tried again by the next call or the daily
--     reconciliation, up to 5 times, then 'error' for the console.
--   * Webhooks may come out of order: a nota never goes back from
--     authorized to scheduled, and a cancelled one stays cancelled.

-- ------------------------------------------------------------------ on each payment

alter table public.diary_billing_payments
  add column invoice_status      text check (invoice_status in ('pending', 'scheduled', 'authorized', 'error',
                                                                'cancel_pending', 'cancelling', 'cancelled',
                                                                'cancel_denied', 'not_needed')),
  add column invoice_ref         text check (invoice_ref is null or char_length(invoice_ref) <= 200),
  add column invoice_number      text check (invoice_number is null or char_length(invoice_number) <= 60),
  add column invoice_url         text check (invoice_url is null or (char_length(invoice_url) <= 500 and invoice_url ~ '^https://')),
  add column invoice_error       text check (invoice_error is null or char_length(invoice_error) <= 300),
  add column invoice_tries       integer not null default 0 check (invoice_tries between 0 and 5),
  add column invoice_claimed_at  timestamptz;
create unique index diary_billing_payments_by_invoice on public.diary_billing_payments (psp, invoice_ref)
  where invoice_ref is not null;
create index diary_billing_payments_invoice_work on public.diary_billing_payments (psp, invoice_status)
  where invoice_status in ('pending', 'scheduled', 'cancel_pending', 'cancelling');

/** A payment received wants a nota; a refunded one wants its nota cancelled. */
create function private.diary_billing_invoice_due()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.status = 'received' and new.invoice_status is null and coalesce(new.amount_cents, 0) > 0 then
    new.invoice_status := 'pending';
  elsif new.status = 'refunded' and (tg_op = 'INSERT' or old.status is distinct from 'refunded') then
    new.invoice_status := case
      when new.invoice_status in ('scheduled', 'authorized', 'cancel_denied') then 'cancel_pending'
      when new.invoice_status in ('pending', 'error') and new.invoice_ref is null then 'not_needed'
      else new.invoice_status end;
    new.invoice_tries := case when new.invoice_status = 'cancel_pending' then 0 else new.invoice_tries end;
  end if;
  return new;
end;
$$;
revoke execute on function private.diary_billing_invoice_due() from public, anon, authenticated;

create trigger diary_billing_invoice_due
  before insert or update of status on public.diary_billing_payments
  for each row execute function private.diary_billing_invoice_due();

-- Payments received before this migration (dev only): a nota for each, if the PSP is asked.
update public.diary_billing_payments set invoice_status = 'pending'
 where status = 'received' and invoice_status is null and coalesce(amount_cents, 0) > 0;

-- ------------------------------------------------------------------ for diary-billing (service role)

/**
 * What diary-billing must ask p_psp for now: notas to request, notas to
 * cancel, and (p_check: the daily reconciliation) notas whose answer is late.
 * Each item is claimed for 10 minutes.
 */
create function public.diary_billing_invoice_work(p_psp text, p_check boolean default false, p_limit integer default 50)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_issue jsonb;
  v_cancel jsonb;
  v_check jsonb;
begin
  with c as (
    update public.diary_billing_payments p set invoice_claimed_at = now()
     where p.id in (select x.id from public.diary_billing_payments x
                     where x.psp = p_psp and x.invoice_status = 'pending' and x.invoice_tries < 5
                       and (x.invoice_claimed_at is null or x.invoice_claimed_at < now() - interval '10 minutes')
                     order by x.paid_on, x.created_at limit p_limit for update skip locked)
    returning p.*)
  select coalesce(jsonb_agg(jsonb_build_object('payment_ref', c.psp_ref, 'plan', c.plan, 'amount_cents', c.amount_cents,
                                               'starts_on', c.period_starts_on, 'paid_until', c.period_ends_on,
                                               'paid_on', c.paid_on) order by c.paid_on, c.created_at), '[]'::jsonb)
    into v_issue from c;

  with c as (
    update public.diary_billing_payments p set invoice_claimed_at = now()
     where p.id in (select x.id from public.diary_billing_payments x
                     where x.psp = p_psp and x.invoice_status = 'cancel_pending' and x.invoice_tries < 5
                       and (x.invoice_claimed_at is null or x.invoice_claimed_at < now() - interval '10 minutes')
                     limit p_limit for update skip locked)
    returning p.*)
  select coalesce(jsonb_agg(jsonb_build_object('payment_ref', c.psp_ref, 'invoice_ref', c.invoice_ref)), '[]'::jsonb)
    into v_cancel from c;

  select coalesce(jsonb_agg(jsonb_build_object('payment_ref', x.psp_ref, 'invoice_ref', x.invoice_ref)), '[]'::jsonb)
    into v_check
    from (select psp_ref, invoice_ref from public.diary_billing_payments
           where p_check and psp = p_psp and invoice_ref is not null and invoice_status in ('scheduled', 'cancelling')
             and updated_at < now() - interval '1 hour'
           limit p_limit) x;

  return jsonb_build_object('issue', v_issue, 'cancel', v_cancel, 'check', v_check);
end;
$$;

/**
 * What the PSP said about a nota: asked for (scheduled), authorized by the
 * city, refused (error), being cancelled, cancelled, cancellation denied.
 * Found by its payment or by the nota's own reference (webhooks).
 */
create function public.diary_billing_invoice_update(p_psp text, p_payment_ref text, p_invoice_ref text, p_status text,
                                                    p_number text default null, p_url text default null,
                                                    p_error text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_pay public.diary_billing_payments%rowtype;
  v_status text;
begin
  if p_status not in ('scheduled', 'authorized', 'error', 'cancelling', 'cancelled', 'cancel_denied') then
    return jsonb_build_object('ignored', 'status');
  end if;
  select * into v_pay from public.diary_billing_payments
   where psp = p_psp and ((p_invoice_ref is not null and invoice_ref = p_invoice_ref)
                          or (p_payment_ref is not null and psp_ref = p_payment_ref))
   order by (invoice_ref is not distinct from p_invoice_ref) desc
   limit 1 for update;
  if v_pay.id is null then
    return jsonb_build_object('ignored', 'unknown_invoice');
  end if;
  if v_pay.invoice_ref is not null and p_invoice_ref is not null and v_pay.invoice_ref <> p_invoice_ref then
    return jsonb_build_object('ignored', 'other_invoice');
  end if;

  v_status := case
    when v_pay.invoice_status = 'cancelled' then 'cancelled'
    -- Refunded while the nota was on its way: it still has to be cancelled once it exists.
    when v_pay.status = 'refunded' and p_status in ('scheduled', 'authorized') then 'cancel_pending'
    when v_pay.invoice_status = 'not_needed' then 'not_needed'
    when v_pay.invoice_status = 'cancel_pending' and p_status in ('scheduled', 'authorized') then 'cancel_pending'
    when v_pay.invoice_status = 'authorized' and p_status = 'scheduled' then 'authorized'
    when v_pay.invoice_status in ('cancelling', 'cancel_pending') and p_status = 'error' then 'cancel_denied'
    else p_status end;

  update public.diary_billing_payments
     set invoice_status = v_status,
         invoice_ref = coalesce(invoice_ref, p_invoice_ref),
         invoice_number = coalesce(nullif(btrim(p_number), ''), invoice_number),
         invoice_url = coalesce(case when p_url ~ '^https://' and char_length(p_url) <= 500 then p_url end, invoice_url),
         invoice_error = case when v_status in ('error', 'cancel_denied') then left(coalesce(p_error, p_status), 300) end,
         invoice_claimed_at = null,
         updated_at = now()
   where id = v_pay.id;
  return jsonb_build_object('applied', v_status, 'entrepreneur_id', v_pay.entrepreneur_id);
end;
$$;

/** Asking the PSP failed (its answer, never her data): tried again later, 5 times at most. */
create function public.diary_billing_invoice_failed(p_psp text, p_payment_ref text, p_error text)
returns void
language sql security definer set search_path = ''
as $$
  update public.diary_billing_payments
     set invoice_tries = least(invoice_tries + 1, 5),
         invoice_error = left(p_error, 300),
         invoice_status = case when invoice_tries + 1 >= 5 and invoice_status = 'pending' then 'error'
                               when invoice_tries + 1 >= 5 and invoice_status = 'cancel_pending' then 'cancel_denied'
                               else invoice_status end,
         invoice_claimed_at = null,
         updated_at = now()
   where psp = p_psp and psp_ref = p_payment_ref
$$;

revoke execute on function public.diary_billing_invoice_work(text, boolean, integer),
                           public.diary_billing_invoice_update(text, text, text, text, text, text, text),
                           public.diary_billing_invoice_failed(text, text, text)
  from public, anon, authenticated;
grant execute on function public.diary_billing_invoice_work(text, boolean, integer),
                          public.diary_billing_invoice_update(text, text, text, text, text, text, text),
                          public.diary_billing_invoice_failed(text, text, text)
  to service_role;

-- ------------------------------------------------------------------ for the diary


/** Her Premium today, the offer, her milestones (20270207), what she pays (20270212), and her notas fiscais. */
create or replace function public.diary_premium()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_today date := private.sp_today();
  v_program uuid := private.program_on(v_me, v_today);
begin
  return private.diary_premium(v_me, v_today)
         || jsonb_build_object(
              'offer', private.diary_premium_offer(),
              'milestones', coalesce((
                select jsonb_agg(jsonb_build_object(
                         'code', m.code, 'title', m.title, 'threshold_days', m.threshold_days, 'days', mc.days,
                         'earned', exists (select 1 from public.reward_grants rg
                                            where rg.entrepreneur_id = v_me and rg.program_id = v_program
                                              and rg.code = m.code and rg.status = 'granted'))
                       order by m.threshold_days)
                  from public.reward_programme_versions v
                  join public.reward_milestones m on m.programme_id = v.id
                  join public.diary_premium_milestone_comps mc on mc.program_id = v_program and mc.code = m.code
                 where v.program_id = v_program
                   and v.version = (select max(v2.version) from public.reward_programme_versions v2
                                     where v2.program_id = v_program)
              ), '[]'::jsonb),
              'can_subscribe', jsonb_build_object(
                'monthly', private.diary_billing_refusal(v_me, 'monthly', v_today) is null,
                'annual', private.diary_billing_refusal(v_me, 'annual', v_today) is null),
              -- Whether the PSP already has her CPF/CNPJ: then the diary does not ask again.
              'has_payer', exists (select 1 from public.diary_billing_customers c where c.entrepreneur_id = v_me),
              'checkout', (
                select jsonb_build_object('id', c.id, 'plan', c.plan, 'price_cents', c.price_cents,
                                          'starts_on', c.period_starts_on, 'paid_until', c.period_ends_on,
                                          'pix_payload', c.pix_payload, 'payee', c.payee, 'expires_at', c.expires_at,
                                          'simulated', c.psp = 'simulator')
                  from public.diary_billing_checkouts c
                 where c.entrepreneur_id = v_me and c.status = 'open' and c.expires_at > now()
                 order by c.created_at desc limit 1),
              'simulated', exists (select 1 from public.diary_subscriptions s
                                    where s.entrepreneur_id = v_me and s.psp = 'simulator'),
              'payments', coalesce((
                select jsonb_agg(jsonb_build_object('plan', p.plan, 'amount_cents', p.amount_cents, 'due_on', p.due_on,
                                                    'paid_on', p.paid_on, 'status', p.status,
                                                    'starts_on', p.period_starts_on, 'paid_until', p.period_ends_on,
                                                    'receipt_url', p.receipt_url,
                                                    -- Her nota fiscal, once the city authorized it (20270215).
                                                    'invoice', case when p.invoice_status in ('authorized', 'cancel_pending')
                                                                    then jsonb_build_object('number', p.invoice_number,
                                                                                            'url', p.invoice_url) end)
                                 order by p.created_at desc)
                  from (select * from public.diary_billing_payments
                         where entrepreneur_id = v_me order by created_at desc limit 12) p
              ), '[]'::jsonb));
end;
$$;
revoke execute on function public.diary_premium() from public, anon;
grant execute on function public.diary_premium() to authenticated;
-- ------------------------------------------------------------------ for empowerfi-dashboard


/**
 * The console's billing view: monthly recurring revenue, subscribers, charges
 * that failed in the last 30 days, refunds, and notas fiscais in trouble (20270215). Simulated subscriptions are
 * shown apart and never counted in the revenue.
 */
create or replace function public.diary_premium_billing_admin()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
begin
  perform private.require_campaign_manager();
  return jsonb_build_object(
    'today', v_today,
    'mrr_cents', coalesce((
      select sum(case when s.plan = 'monthly' then s.price_cents else round(s.price_cents / 12.0) end)
        from public.diary_subscriptions s join public.entrepreneurs e on e.id = s.entrepreneur_id
       where not e.is_simulated and s.psp <> 'simulator' and s.status in ('active', 'grace', 'cancelled')
         and s.period_ends_on >= v_today and coalesce(s.period_starts_on, v_today) <= v_today), 0),
    'subscribers', coalesce((
      select jsonb_agg(jsonb_build_object('entrepreneur_id', s.entrepreneur_id, 'email', u.email, 'name', e.display_name,
                                          'plan', s.plan, 'price_cents', s.price_cents, 'status', s.status,
                                          'paid_until', s.period_ends_on, 'renews', s.auto_renew, 'psp', s.psp,
                                          'state', private.diary_premium(s.entrepreneur_id, v_today) ->> 'state')
                       order by s.updated_at desc)
        from (select * from public.diary_subscriptions where plan is not null order by updated_at desc limit 200) s
        join public.entrepreneurs e on e.id = s.entrepreneur_id
        left join auth.users u on u.id = e.profile_id
    ), '[]'::jsonb),
    'failures', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email, 'due_on', p.due_on, 'reason', p.refused_reason,
                                          'retries', p.retries, 'status', p.status, 'psp', p.psp)
                       order by p.due_on desc)
        from public.diary_billing_payments p
        join public.entrepreneurs e on e.id = p.entrepreneur_id
        left join auth.users u on u.id = e.profile_id
       where p.due_on >= v_today - 30 and (p.status = 'overdue' or p.retries > 0)
    ), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email, 'amount_cents', p.amount_cents, 'refunded_at', p.refunded_at,
                                          'plan', p.plan, 'psp', p.psp)
                       order by p.refunded_at desc)
        from public.diary_billing_payments p
        join public.entrepreneurs e on e.id = p.entrepreneur_id
        left join auth.users u on u.id = e.profile_id
       where p.status = 'refunded' and p.refunded_at > now() - interval '90 days'
    ), '[]'::jsonb),
    -- Notas fiscais that need her: the city refused one, it could not be asked for, or it is late.
    'invoice_problems', coalesce((
      select jsonb_agg(jsonb_build_object('email', u.email, 'paid_on', p.paid_on, 'amount_cents', p.amount_cents,
                                          'plan', p.plan, 'invoice_status', p.invoice_status, 'error', p.invoice_error,
                                          'psp', p.psp)
                       order by p.paid_on desc)
        from public.diary_billing_payments p
        join public.entrepreneurs e on e.id = p.entrepreneur_id
        left join auth.users u on u.id = e.profile_id
       where p.invoice_status in ('error', 'cancel_denied')
          or (p.invoice_status in ('pending', 'scheduled', 'cancel_pending', 'cancelling')
              and p.updated_at < now() - interval '1 day')
    ), '[]'::jsonb));
end;
$$;
revoke execute on function public.diary_premium_billing_admin() from public, anon;
grant execute on function public.diary_premium_billing_admin() to authenticated;
