-- Diário Premium, phase 2: she pays for it. Monthly by Pix Automático, the
-- year by one ordinary Pix (PLAN_PREMIUM.md, founder's decisions 22/12/2026).
--
-- The PSP is Asaas (the account is in the name of Guessanti, the founder's
-- other company: the women's bank shows that name, and the diary says so at
-- the QR code). The Edge Function diary-billing talks to it, or to a
-- simulator on dev: Asaas's sandbox does not simulate Pix Automático. This
-- migration holds what both write and the one set of rules they share.
--
--   * diary_billing_customers: her customer at the PSP. Her CPF or CNPJ goes
--     to the PSP once and is not kept here.
--   * diary_billing_checkouts: one per QR code shown to her -- the plan, the
--     price, the period it pays for, the Pix copy-and-paste code. Monthly:
--     the code pays the first month AND authorizes the following ones
--     (Asaas "Jornada 3"). Annual: an ordinary Pix for the year.
--   * diary_billing_payments: every charge, with the period it paid for and
--     its retries.
--   * diary_billing_events: every webhook, once (Asaas delivers at least
--     once; the event id is unique), with what it did.
--   * diary_subscriptions gains the paid period's start, whether it renews,
--     the PSP's subscription and the 7-day refund window (CDC art. 49).
--
-- The rules:
--   * A paid period runs from period_starts_on to period_ends_on. Paying in
--     her trial (or with a year still running) starts the new period after
--     it: she never loses days she had.
--   * Monthly renews while the authorization is live (auto_renew). A charge
--     that fails gives 7 days of grace from its due day, with up to three new
--     attempts in them (D7; Asaas retryPolicy ALLOW_THREE_IN_SEVEN_DAYS).
--   * Cancelling stops the renewal; Premium lasts to the end of what she paid.
--   * Within 7 days of paying she can have it all back: Premium ends that day.
--   * The year never renews by itself (decision 22/12/2026): the diary offers
--     the next year before it ends.

-- ------------------------------------------------------------------ tables

alter table public.diary_subscriptions
  add column period_starts_on      date,
  add column auto_renew            boolean not null default false,
  add column psp_subscription_ref  text check (psp_subscription_ref is null or char_length(psp_subscription_ref) <= 200),
  add column refund_until          date,
  add column refund_payment_ref    text check (refund_payment_ref is null or char_length(refund_payment_ref) <= 200);

create table public.diary_billing_customers (
  entrepreneur_id  uuid not null references public.entrepreneurs (id) on delete cascade,
  psp              text not null check (psp ~ '^[a-z0-9_]{2,30}$'),
  customer_ref     text not null check (char_length(customer_ref) between 1 and 200),
  created_at       timestamptz not null default now(),
  primary key (entrepreneur_id, psp),
  unique (psp, customer_ref)
);

create table public.diary_billing_checkouts (
  id                    uuid primary key default gen_random_uuid(),
  entrepreneur_id       uuid not null references public.entrepreneurs (id) on delete cascade,
  plan                  text not null check (plan in ('monthly', 'annual')),
  price_cents           integer not null check (price_cents > 0),
  period_starts_on      date not null,
  period_ends_on        date not null,
  psp                   text not null check (psp ~ '^[a-z0-9_]{2,30}$'),
  psp_ref               text check (psp_ref is null or char_length(psp_ref) <= 200),
  psp_subscription_ref  text check (psp_subscription_ref is null or char_length(psp_subscription_ref) <= 200),
  pix_payload           text check (pix_payload is null or char_length(pix_payload) <= 2000),
  payee                 text check (payee is null or char_length(payee) <= 120),
  expires_at            timestamptz,
  -- The authorization went live before the payment's webhook came.
  authorized            boolean not null default false,
  status                text not null default 'creating' check (status in ('creating', 'open', 'paid', 'failed', 'expired')),
  created_at            timestamptz not null default now(),
  closed_at             timestamptz,
  constraint a_checkout_period_ends_after_it_starts check (period_ends_on >= period_starts_on)
);
create index diary_billing_checkouts_by_woman on public.diary_billing_checkouts (entrepreneur_id, created_at desc);
create unique index diary_billing_checkouts_by_ref on public.diary_billing_checkouts (psp, psp_ref) where psp_ref is not null;

create table public.diary_billing_payments (
  id                    uuid primary key default gen_random_uuid(),
  entrepreneur_id       uuid not null references public.entrepreneurs (id) on delete cascade,
  checkout_id           uuid references public.diary_billing_checkouts (id) on delete set null,
  psp                   text not null check (psp ~ '^[a-z0-9_]{2,30}$'),
  psp_ref               text not null check (char_length(psp_ref) between 1 and 200),
  plan                  text not null check (plan in ('monthly', 'annual')),
  amount_cents          integer check (amount_cents is null or amount_cents >= 0),
  due_on                date,
  paid_on               date,
  status                text not null check (status in ('overdue', 'received', 'refunded')),
  period_starts_on      date,
  period_ends_on        date,
  retries               integer not null default 0 check (retries between 0 and 3),
  instruction_ref       text check (instruction_ref is null or char_length(instruction_ref) <= 200),
  refused_reason        text check (refused_reason is null or char_length(refused_reason) <= 80),
  receipt_url           text check (receipt_url is null or (char_length(receipt_url) <= 500 and receipt_url ~ '^https://')),
  refunded_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (psp, psp_ref)
);
create index diary_billing_payments_by_woman on public.diary_billing_payments (entrepreneur_id, created_at desc);

create table public.diary_billing_events (
  id           bigint generated always as identity primary key,
  psp          text not null check (psp ~ '^[a-z0-9_]{2,30}$'),
  event_id     text not null check (char_length(event_id) between 1 and 200),
  kind         text not null check (kind ~ '^[a-z_]{2,40}$'),
  body         jsonb not null default '{}'::jsonb,
  result       jsonb,
  received_at  timestamptz not null default now(),
  unique (psp, event_id)
);

alter table public.diary_billing_customers enable row level security;
alter table public.diary_billing_checkouts enable row level security;
alter table public.diary_billing_payments enable row level security;
alter table public.diary_billing_events enable row level security;
revoke all on public.diary_billing_customers, public.diary_billing_checkouts, public.diary_billing_payments,
              public.diary_billing_events
  from anon, authenticated;

-- ------------------------------------------------------------------ who has Premium, now with a paid period

/**
 * Her Premium on p_day (replaces 20270206's). Paid: she is inside a period
 * she paid for (cancelled included: it lasts to its end), or in the 7 days of
 * grace after a monthly charge failed while the authorization is live.
 * Otherwise trial or comp as before. 'subscription' describes what she pays,
 * whether or not it gives Premium today.
 */
create or replace function private.diary_premium(p_entrepreneur_id uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_sub public.diary_subscriptions%rowtype;
  v_comp public.diary_premium_comps%rowtype;
  v_state text := null;
  v_until date := null;
  v_ever boolean;
  v_renews boolean;
begin
  select * into v_sub from public.diary_subscriptions where entrepreneur_id = p_entrepreneur_id;
  select * into v_comp from public.diary_premium_comps
   where entrepreneur_id = p_entrepreneur_id and revoked_at is null
     and p_day between starts_on and ends_on
   order by ends_on desc limit 1;
  v_renews := v_sub.auto_renew and v_sub.status in ('active', 'grace');

  if v_sub.status in ('active', 'grace', 'on_hold', 'cancelled')
     and p_day between coalesce(v_sub.period_starts_on, p_day) and v_sub.period_ends_on then
    v_state := 'active';
    v_until := v_sub.period_ends_on;
  elsif v_renews and v_sub.period_ends_on < p_day
        and p_day <= coalesce(v_sub.grace_ends_on, v_sub.period_ends_on + 7) then
    v_state := 'grace';
    v_until := coalesce(v_sub.grace_ends_on, v_sub.period_ends_on + 7);
  else
    if v_sub.trial_started_on is not null and p_day between v_sub.trial_started_on and v_sub.trial_ends_on then
      v_state := 'trial';
      v_until := v_sub.trial_ends_on;
    end if;
    if v_comp.id is not null and (v_until is null or v_comp.ends_on > v_until) then
      v_state := 'comp';
      v_until := v_comp.ends_on;
    end if;
  end if;

  if v_state is null then
    v_ever := v_sub.entrepreneur_id is not null
              or exists (select 1 from public.diary_premium_comps c
                          where c.entrepreneur_id = p_entrepreneur_id and c.starts_on <= p_day);
    v_state := case when v_ever then 'ended' else 'none' end;
  end if;

  return jsonb_build_object(
    'premium', v_state in ('active', 'grace', 'trial', 'comp'),
    'state', v_state,
    'until', v_until,
    'days_left', case when v_until is null then null else v_until - p_day + 1 end,
    -- A trial reminds her from its 23rd day, unless she has already paid for what follows.
    'remind', v_state = 'trial' and v_until - p_day + 1 <= 8
              and not (v_sub.period_ends_on is not null and v_sub.period_ends_on >= p_day
                       and v_sub.status in ('active', 'grace', 'cancelled')),
    'trial_used', v_sub.trial_started_on is not null,
    'trial_started_on', v_sub.trial_started_on,
    'trial_ends_on', v_sub.trial_ends_on,
    'plan', v_sub.plan,
    'comp_source', case when v_state = 'comp' then v_comp.source end,
    'comp_campaign', case when v_state = 'comp' and v_comp.program_id is not null
                          then (select g.name from public.programs g where g.id = v_comp.program_id) end,
    'subscription', case when v_sub.plan is not null and v_sub.status in ('active', 'grace', 'on_hold', 'cancelled') then
      jsonb_build_object(
        'plan', v_sub.plan,
        'price_cents', v_sub.price_cents,
        'starts_on', v_sub.period_starts_on,
        'paid_until', v_sub.period_ends_on,
        'renews', v_renews,
        'next_charge_on', case when v_renews then v_sub.period_ends_on + 1 end,
        'failed', v_sub.status = 'grace' and v_renews,
        'refund_until', case when v_sub.refund_until >= p_day then v_sub.refund_until end)
    end
  );
end;
$$;
revoke execute on function private.diary_premium(uuid, date) from public, anon, authenticated;

/** Whether she may get a QR code for p_plan now; the reason if not. */
create function private.diary_billing_refusal(p_entrepreneur_id uuid, p_plan text, p_day date)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_price public.diary_premium_prices := private.diary_premium_price();
  v_sub public.diary_subscriptions%rowtype;
begin
  if v_price.id is null or not v_price.offer_open then
    return 'premium_closed';
  end if;
  if p_plan not in ('monthly', 'annual') or (p_plan = 'annual' and v_price.annual_cents is null) then
    return 'premium_plan_invalid';
  end if;
  select * into v_sub from public.diary_subscriptions where entrepreneur_id = p_entrepreneur_id;
  -- A monthly subscription that renews is already all she needs.
  if v_sub.auto_renew and v_sub.status in ('active', 'grace') then
    return 'premium_already_subscribed';
  end if;
  -- A year can be renewed in its last 30 days, not earlier.
  if v_sub.status in ('active', 'cancelled') and v_sub.period_ends_on - p_day >= 30 then
    return 'premium_already_paid';
  end if;
  return null;
end;
$$;
revoke execute on function private.diary_billing_refusal(uuid, text, date) from public, anon, authenticated;

-- ------------------------------------------------------------------ for the diary

/** Her Premium today, the offer, her milestones (20270207), and now what she pays. */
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
                                                    'receipt_url', p.receipt_url)
                                 order by p.created_at desc)
                  from (select * from public.diary_billing_payments
                         where entrepreneur_id = v_me order by created_at desc limit 12) p
              ), '[]'::jsonb));
end;
$$;
revoke execute on function public.diary_premium() from public, anon;
grant execute on function public.diary_premium() to authenticated;

-- ------------------------------------------------------------------ for diary-billing (service role)

/**
 * Opens a checkout for p_plan: checks she may, closes any earlier QR code,
 * fixes the price and the period it pays for, and returns what the PSP needs.
 */
create function public.diary_billing_checkout_start(p_entrepreneur_id uuid, p_plan text, p_psp text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_price public.diary_premium_prices := private.diary_premium_price();
  v_sub public.diary_subscriptions%rowtype;
  v_refusal text;
  v_start date := v_today;
  v_end date;
  v_cents integer;
  v_id uuid;
begin
  perform 1 from public.entrepreneurs where id = p_entrepreneur_id for update;
  if not found then
    raise exception 'not_enrolled' using errcode = 'P0002';
  end if;
  v_refusal := private.diary_billing_refusal(p_entrepreneur_id, p_plan, v_today);
  if v_refusal is not null then
    raise exception '%', v_refusal using errcode = 'P0001';
  end if;

  select * into v_sub from public.diary_subscriptions where entrepreneur_id = p_entrepreneur_id;
  -- Her trial and a paid period still running are hers: the new one starts after them.
  if v_sub.trial_ends_on >= v_today then
    v_start := greatest(v_start, v_sub.trial_ends_on + 1);
  end if;
  if v_sub.status in ('active', 'cancelled') and v_sub.period_ends_on >= v_today then
    v_start := greatest(v_start, v_sub.period_ends_on + 1);
  end if;
  v_cents := case p_plan when 'annual' then v_price.annual_cents else v_price.monthly_cents end;
  v_end := (v_start + case p_plan when 'annual' then interval '1 year' else interval '1 month' end)::date - 1;

  update public.diary_billing_checkouts set status = 'expired', closed_at = now()
   where entrepreneur_id = p_entrepreneur_id and status in ('creating', 'open');
  insert into public.diary_billing_checkouts (entrepreneur_id, plan, price_cents, period_starts_on, period_ends_on, psp)
  values (p_entrepreneur_id, p_plan, v_cents, v_start, v_end, p_psp)
  returning id into v_id;

  return jsonb_build_object(
    'checkout_id', v_id, 'plan', p_plan, 'price_cents', v_cents,
    'starts_on', v_start, 'paid_until', v_end,
    -- Monthly: the first automatic charge falls due the day after this period.
    'next_due_on', case when p_plan = 'monthly' then v_end + 1 end,
    'today', v_today,
    'customer_ref', (select c.customer_ref from public.diary_billing_customers c
                      where c.entrepreneur_id = p_entrepreneur_id and c.psp = p_psp),
    'name', (select coalesce(nullif(btrim(e.display_name), ''), 'Empreendedora') from public.entrepreneurs e
              where e.id = p_entrepreneur_id),
    'email', (select u.email from public.entrepreneurs e join auth.users u on u.id = e.profile_id
               where e.id = p_entrepreneur_id));
end;
$$;

/** Her customer at the PSP, made once. */
create function public.diary_billing_customer_set(p_entrepreneur_id uuid, p_psp text, p_customer_ref text)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.diary_billing_customers (entrepreneur_id, psp, customer_ref)
  values (p_entrepreneur_id, p_psp, p_customer_ref)
  on conflict (entrepreneur_id, psp) do update set customer_ref = excluded.customer_ref
$$;

/** The PSP made the QR code: the checkout is open until it expires. */
create function public.diary_billing_checkout_ready(p_checkout_id uuid, p_psp_ref text, p_subscription_ref text,
                                                    p_pix_payload text, p_payee text, p_expires_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.diary_billing_checkouts
     set psp_ref = p_psp_ref, psp_subscription_ref = p_subscription_ref, pix_payload = p_pix_payload,
         payee = p_payee, expires_at = p_expires_at, status = 'open'
   where id = p_checkout_id and status = 'creating';
  if not found then
    raise exception 'checkout_not_found' using errcode = 'P0002';
  end if;
end;
$$;

/** The PSP refused to make it. */
create function public.diary_billing_checkout_failed(p_checkout_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.diary_billing_checkouts set status = 'failed', closed_at = now()
   where id = p_checkout_id and status in ('creating', 'open')
$$;

/**
 * What diary-billing may act on for her: the live authorization to cancel,
 * and the payment she may still have back (within 7 days of paying).
 */
create function public.diary_billing_targets(p_entrepreneur_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'psp', s.psp,
    'authorization_ref', case when s.auto_renew and s.status in ('active', 'grace') then s.psp_ref end,
    'refund_payment_ref', case when s.refund_until >= private.sp_today()
                                and exists (select 1 from public.diary_billing_payments p
                                             where p.psp = s.psp and p.psp_ref = s.refund_payment_ref
                                               and p.status = 'received')
                               then s.refund_payment_ref end,
    'open_checkout', (select jsonb_build_object('id', c.id, 'psp', c.psp, 'psp_ref', c.psp_ref, 'plan', c.plan)
                        from public.diary_billing_checkouts c
                       where c.entrepreneur_id = p_entrepreneur_id and c.status = 'open'
                       order by c.created_at desc limit 1))
    from (select 1) one
    left join public.diary_subscriptions s on s.entrepreneur_id = p_entrepreneur_id
$$;

-- ------------------------------------------------------------------ what a PSP event does

/** Whose customer this is. */
create function private.diary_billing_owner(p_psp text, p_customer_ref text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select entrepreneur_id from public.diary_billing_customers where psp = p_psp and customer_ref = p_customer_ref
$$;

/**
 * A payment received. Her first (a checkout: by its id as the payment's
 * external reference, or her open checkout) starts or extends her paid
 * period; a monthly renewal extends it by a month from where it ended.
 */
create function private.diary_billing_paid(p_psp text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref text := p_data ->> 'payment_ref';
  v_today date := private.sp_today();
  v_paid_on date := coalesce((p_data ->> 'paid_on')::date, private.sp_today());
  v_cents integer := (p_data ->> 'amount_cents')::integer;
  v_pay public.diary_billing_payments%rowtype;
  v_checkout public.diary_billing_checkouts%rowtype;
  v_sub public.diary_subscriptions%rowtype;
  v_eid uuid;
  v_start date;
  v_end date;
begin
  if v_ref is null then
    return jsonb_build_object('ignored', 'no_payment_ref');
  end if;
  select * into v_pay from public.diary_billing_payments where psp = p_psp and psp_ref = v_ref for update;
  if v_pay.status in ('received', 'refunded') then
    return jsonb_build_object('ignored', 'already_' || v_pay.status);
  end if;

  if coalesce(p_data ->> 'external_ref', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_checkout from public.diary_billing_checkouts
     where id = (p_data ->> 'external_ref')::uuid and psp = p_psp for update;
  end if;
  v_eid := coalesce(v_checkout.entrepreneur_id, v_pay.entrepreneur_id, private.diary_billing_owner(p_psp, p_data ->> 'customer_ref'));
  if v_eid is null then
    return jsonb_build_object('ignored', 'unknown_customer');
  end if;
  select * into v_sub from public.diary_subscriptions where entrepreneur_id = v_eid for update;

  -- Not a renewal she already owed: her open checkout's first payment.
  if v_checkout.id is null and v_pay.id is null
     and not (v_sub.psp_subscription_ref is not null and v_sub.psp_subscription_ref = p_data ->> 'subscription_ref'
              and v_sub.auto_renew) then
    select * into v_checkout from public.diary_billing_checkouts
     where entrepreneur_id = v_eid and psp = p_psp and status in ('open', 'creating', 'expired')
       and created_at > now() - interval '2 days'
     order by created_at desc limit 1 for update;
  end if;

  if v_checkout.id is not null then
    if v_checkout.status = 'paid' then
      return jsonb_build_object('ignored', 'checkout_already_paid');
    end if;
    update public.diary_billing_checkouts set status = 'paid', closed_at = now() where id = v_checkout.id;
    insert into public.diary_subscriptions as s (
      entrepreneur_id, status, plan, price_cents, period_starts_on, period_ends_on, psp, psp_ref,
      psp_subscription_ref, auto_renew, refund_until, refund_payment_ref)
    values (v_eid, 'active', v_checkout.plan, v_checkout.price_cents, v_checkout.period_starts_on,
            v_checkout.period_ends_on, p_psp, case when v_checkout.plan = 'monthly' then v_checkout.psp_ref end,
            v_checkout.psp_subscription_ref, v_checkout.plan = 'monthly' and v_checkout.authorized,
            v_paid_on + 6, v_ref)
    on conflict (entrepreneur_id) do update set
      status = 'active',
      plan = excluded.plan,
      price_cents = excluded.price_cents,
      -- A year renewed before it ended keeps the start of the one running.
      period_starts_on = case when s.status in ('active', 'cancelled') and s.period_starts_on is not null
                                   and s.period_ends_on + 1 >= excluded.period_starts_on
                              then s.period_starts_on else excluded.period_starts_on end,
      period_ends_on = excluded.period_ends_on,
      grace_ends_on = null,
      psp = excluded.psp,
      psp_ref = excluded.psp_ref,
      psp_subscription_ref = excluded.psp_subscription_ref,
      auto_renew = excluded.auto_renew,
      refund_until = excluded.refund_until,
      refund_payment_ref = excluded.refund_payment_ref,
      updated_at = now();
    insert into public.diary_billing_payments (entrepreneur_id, checkout_id, psp, psp_ref, plan, amount_cents, due_on,
                                               paid_on, status, period_starts_on, period_ends_on, receipt_url)
    values (v_eid, v_checkout.id, p_psp, v_ref, v_checkout.plan, coalesce(v_cents, v_checkout.price_cents),
            coalesce((p_data ->> 'due_on')::date, v_paid_on), v_paid_on, 'received',
            v_checkout.period_starts_on, v_checkout.period_ends_on, p_data ->> 'receipt_url')
    on conflict (psp, psp_ref) do update set status = 'received', paid_on = excluded.paid_on, updated_at = now();
    insert into public.diary_premium_events (entrepreneur_id, kind, data)
    values (v_eid, 'subscribed', jsonb_build_object('plan', v_checkout.plan, 'price_cents', v_checkout.price_cents,
                                                    'paid_until', v_checkout.period_ends_on, 'psp', p_psp));
    return jsonb_build_object('applied', 'first_payment', 'entrepreneur_id', v_eid, 'paid_until', v_checkout.period_ends_on);
  end if;

  -- A monthly renewal: the month after the one paid, or the one this charge already names.
  if v_sub.plan is distinct from 'monthly' or v_sub.period_ends_on is null then
    return jsonb_build_object('ignored', 'no_monthly_subscription');
  end if;
  v_start := coalesce(v_pay.period_starts_on, v_sub.period_ends_on + 1);
  v_end := coalesce(v_pay.period_ends_on, (v_start + interval '1 month')::date - 1);
  insert into public.diary_billing_payments (entrepreneur_id, psp, psp_ref, plan, amount_cents, due_on, paid_on, status,
                                             period_starts_on, period_ends_on, receipt_url)
  values (v_eid, p_psp, v_ref, 'monthly', coalesce(v_cents, v_sub.price_cents), coalesce((p_data ->> 'due_on')::date, v_start),
          v_paid_on, 'received', v_start, v_end, p_data ->> 'receipt_url')
  on conflict (psp, psp_ref) do update
    set status = 'received', paid_on = excluded.paid_on, amount_cents = excluded.amount_cents,
        receipt_url = coalesce(excluded.receipt_url, diary_billing_payments.receipt_url), updated_at = now();
  update public.diary_subscriptions
     set status = case when status = 'cancelled' then 'cancelled' else 'active' end,
         period_ends_on = greatest(period_ends_on, v_end), grace_ends_on = null, updated_at = now()
   where entrepreneur_id = v_eid;
  insert into public.diary_premium_events (entrepreneur_id, kind, data)
  values (v_eid, 'renewed', jsonb_build_object('paid_until', v_end, 'late', v_pay.id is not null));
  return jsonb_build_object('applied', 'renewal', 'entrepreneur_id', v_eid, 'paid_until', v_end, 'today', v_today);
end;
$$;

/**
 * A monthly charge refused by her bank (no balance, or another reason). The
 * grace runs 7 days from its due day. Returns the next attempt to ask the
 * PSP for, if any: at most three, inside those 7 days, two days apart when
 * there is room so she can top up.
 */
create function private.diary_billing_failed(p_psp text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_ref text := p_data ->> 'payment_ref';
  v_reason text := left(p_data ->> 'reason', 80);
  v_sub public.diary_subscriptions%rowtype;
  v_pay public.diary_billing_payments%rowtype;
  v_eid uuid;
  v_due date;
  v_retry date;
begin
  if v_ref is null then
    return jsonb_build_object('ignored', 'no_payment_ref');
  end if;
  select * into v_pay from public.diary_billing_payments where psp = p_psp and psp_ref = v_ref for update;
  if v_pay.status in ('received', 'refunded') then
    return jsonb_build_object('ignored', 'already_' || v_pay.status);
  end if;
  v_eid := coalesce(v_pay.entrepreneur_id, private.diary_billing_owner(p_psp, p_data ->> 'customer_ref'),
                    (select s.entrepreneur_id from public.diary_subscriptions s
                      where s.psp = p_psp and s.psp_ref = p_data ->> 'authorization_ref'));
  if v_eid is null then
    return jsonb_build_object('ignored', 'unknown_customer');
  end if;
  select * into v_sub from public.diary_subscriptions where entrepreneur_id = v_eid for update;
  if v_sub.plan is distinct from 'monthly' or not v_sub.auto_renew then
    return jsonb_build_object('ignored', 'not_renewing');
  end if;

  v_due := coalesce(v_pay.due_on, (p_data ->> 'due_on')::date, v_sub.period_ends_on + 1);
  insert into public.diary_billing_payments as p (entrepreneur_id, psp, psp_ref, plan, amount_cents, due_on, status,
                                                  period_starts_on, period_ends_on, instruction_ref, refused_reason)
  values (v_eid, p_psp, v_ref, 'monthly', coalesce((p_data ->> 'amount_cents')::integer, v_sub.price_cents), v_due,
          'overdue', v_sub.period_ends_on + 1, (v_sub.period_ends_on + 1 + interval '1 month')::date - 1,
          p_data ->> 'instruction_ref', v_reason)
  on conflict (psp, psp_ref) do update
    set status = 'overdue', instruction_ref = coalesce(excluded.instruction_ref, p.instruction_ref),
        refused_reason = coalesce(excluded.refused_reason, p.refused_reason), updated_at = now()
  returning * into v_pay;

  update public.diary_subscriptions set status = 'grace', grace_ends_on = v_due + 7, updated_at = now()
   where entrepreneur_id = v_eid;

  -- Reasons another attempt cannot fix.
  if v_pay.retries < 3 and v_pay.instruction_ref is not null
     and coalesce(v_reason, '') not in ('ACCOUNT_CLOSED', 'EXCEEDED_MAXIMUM_RETRY_ATTEMPTS', 'OUT_OF_TIME_FRAME_FOR_RETRY',
                                        'POST_DUE_DATE_ATTEMPT_NOT_ALLOWED', 'PAYMENT_INSTRUCTION_WITHOUT_AUTHORIZATION',
                                        'PAYER_DECEASED') then
    v_retry := case when v_today + 2 <= v_due + 7 then v_today + 2
                    when v_today + 1 <= v_due + 7 then v_today + 1 end;
  end if;
  if v_retry is not null then
    update public.diary_billing_payments set retries = retries + 1 where id = v_pay.id;
  end if;
  insert into public.diary_premium_events (entrepreneur_id, kind, data)
  values (v_eid, 'charge_failed', jsonb_build_object('due_on', v_due, 'reason', v_reason, 'retry_on', v_retry,
                                                     'attempt', v_pay.retries + 1));
  return jsonb_build_object('applied', 'failed', 'entrepreneur_id', v_eid, 'grace_until', v_due + 7,
                            'retry', case when v_retry is not null then
                              jsonb_build_object('instruction_ref', v_pay.instruction_ref, 'due_on', v_retry) end);
end;
$$;

/** A payment given back (her 7 days, or by the console): Premium it paid for ends today. */
create function private.diary_billing_refunded(p_psp text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_pay public.diary_billing_payments%rowtype;
begin
  select * into v_pay from public.diary_billing_payments where psp = p_psp and psp_ref = p_data ->> 'payment_ref' for update;
  if v_pay.id is null then
    return jsonb_build_object('ignored', 'unknown_payment');
  end if;
  if v_pay.status = 'refunded' then
    return jsonb_build_object('ignored', 'already_refunded');
  end if;
  update public.diary_billing_payments set status = 'refunded', refunded_at = now(), updated_at = now() where id = v_pay.id;
  update public.diary_subscriptions
     set status = 'cancelled', auto_renew = false, grace_ends_on = null,
         period_ends_on = least(period_ends_on, v_today - 1), refund_until = null, updated_at = now()
   where entrepreneur_id = v_pay.entrepreneur_id;
  insert into public.diary_premium_events (entrepreneur_id, kind, data)
  values (v_pay.entrepreneur_id, 'refunded', jsonb_build_object('amount_cents', v_pay.amount_cents, 'plan', v_pay.plan));
  return jsonb_build_object('applied', 'refunded', 'entrepreneur_id', v_pay.entrepreneur_id);
end;
$$;

/** Her bank confirmed the authorization: the months that follow renew by themselves. */
create function private.diary_billing_authorized(p_psp text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref text := p_data ->> 'authorization_ref';
  v_eid uuid;
begin
  update public.diary_subscriptions
     set auto_renew = true,
         psp_subscription_ref = coalesce(psp_subscription_ref, p_data ->> 'subscription_ref'),
         updated_at = now()
   where psp = p_psp and psp_ref = v_ref and status in ('active', 'grace') and not auto_renew
  returning entrepreneur_id into v_eid;
  if v_eid is not null then
    return jsonb_build_object('applied', 'authorized', 'entrepreneur_id', v_eid);
  end if;
  -- Before the payment's own webhook: noted on the checkout, applied when it is paid.
  update public.diary_billing_checkouts
     set authorized = true, psp_subscription_ref = coalesce(psp_subscription_ref, p_data ->> 'subscription_ref')
   where psp = p_psp and psp_ref = v_ref and status in ('creating', 'open', 'expired')
  returning entrepreneur_id into v_eid;
  return case when v_eid is null then jsonb_build_object('ignored', 'unknown_authorization')
              else jsonb_build_object('applied', 'authorized_before_payment', 'entrepreneur_id', v_eid) end;
end;
$$;

/**
 * The authorization ended: she cancelled (in the diary or in her bank), her
 * bank refused it, or its QR code expired. Nothing renews; what she paid
 * lasts to its end.
 */
create function private.diary_billing_authorization_ended(p_psp text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref text := p_data ->> 'authorization_ref';
  v_reason text := left(coalesce(p_data ->> 'reason', 'OTHER'), 80);
  v_eid uuid;
begin
  update public.diary_billing_checkouts set status = 'failed', closed_at = now()
   where psp = p_psp and psp_ref = v_ref and status in ('creating', 'open');
  update public.diary_subscriptions
     set auto_renew = false, status = 'cancelled', grace_ends_on = null, updated_at = now()
   where psp = p_psp and psp_ref = v_ref and auto_renew
  returning entrepreneur_id into v_eid;
  if v_eid is null then
    return jsonb_build_object('ignored', 'nothing_renewing');
  end if;
  insert into public.diary_premium_events (entrepreneur_id, kind, data)
  values (v_eid, 'cancelled', jsonb_build_object('reason', v_reason));
  return jsonb_build_object('applied', 'cancelled', 'entrepreneur_id', v_eid, 'reason', v_reason);
end;
$$;

/**
 * One PSP event, once. p_kind is diary-billing's neutral name for it:
 * payment_received, payment_failed, payment_refunded, authorization_active,
 * authorization_ended; anything else is kept and does nothing. Returns what
 * it did, and for a failed charge the retry to ask for.
 */
create function public.diary_billing_apply(p_psp text, p_event_id text, p_kind text, p_data jsonb, p_body jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_result jsonb;
begin
  insert into public.diary_billing_events (psp, event_id, kind, body)
  values (p_psp, p_event_id, p_kind, coalesce(p_body, '{}'::jsonb))
  on conflict (psp, event_id) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('duplicate', true);
  end if;
  v_result := case p_kind
    when 'payment_received' then private.diary_billing_paid(p_psp, p_data)
    when 'payment_failed' then private.diary_billing_failed(p_psp, p_data)
    when 'payment_refunded' then private.diary_billing_refunded(p_psp, p_data)
    when 'authorization_active' then private.diary_billing_authorized(p_psp, p_data)
    when 'authorization_ended' then private.diary_billing_authorization_ended(p_psp, p_data)
    else jsonb_build_object('ignored', 'kind')
  end;
  update public.diary_billing_events set result = v_result where id = v_id;
  return v_result;
end;
$$;

/** What the daily reconciliation asks the PSP about: live authorizations and recent open checkouts. */
create function public.diary_billing_reconcile_list(p_psp text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'authorizations', coalesce((select jsonb_agg(s.psp_ref) from public.diary_subscriptions s
                                 where s.psp = p_psp and s.auto_renew and s.psp_ref is not null), '[]'::jsonb),
    'checkouts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'plan', c.plan, 'psp_ref', c.psp_ref))
                             from public.diary_billing_checkouts c
                            where c.psp = p_psp and c.status in ('open', 'expired') and c.psp_ref is not null
                              and c.created_at > now() - interval '3 days'), '[]'::jsonb))
$$;

/**
 * Dev only: the simulator's clock. Moves her simulated subscription back so
 * that today is the day its next charge falls due, to try a renewal, a
 * failure and its grace without waiting a month. Refuses anything not
 * simulated.
 */
create function public.diary_billing_sim_to_due(p_entrepreneur_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_shift integer;
begin
  select period_ends_on - private.sp_today() + 1 into v_shift
    from public.diary_subscriptions
   where entrepreneur_id = p_entrepreneur_id and psp = 'simulator' and period_ends_on is not null
   for update;
  if v_shift is null then
    raise exception 'not_simulated' using errcode = 'P0001';
  end if;
  update public.diary_subscriptions
     set period_starts_on = period_starts_on - v_shift, period_ends_on = period_ends_on - v_shift,
         grace_ends_on = grace_ends_on - v_shift, refund_until = refund_until - v_shift,
         trial_started_on = trial_started_on - v_shift, trial_ends_on = trial_ends_on - v_shift, updated_at = now()
   where entrepreneur_id = p_entrepreneur_id;
  update public.diary_billing_payments
     set due_on = due_on - v_shift, paid_on = paid_on - v_shift,
         period_starts_on = period_starts_on - v_shift, period_ends_on = period_ends_on - v_shift
   where entrepreneur_id = p_entrepreneur_id and psp = 'simulator';
  return jsonb_build_object('shifted_days', v_shift);
end;
$$;

revoke execute on function private.diary_billing_owner(text, text), private.diary_billing_paid(text, jsonb),
                           private.diary_billing_failed(text, jsonb), private.diary_billing_refunded(text, jsonb),
                           private.diary_billing_authorized(text, jsonb), private.diary_billing_authorization_ended(text, jsonb)
  from public, anon, authenticated;
revoke execute on function public.diary_billing_checkout_start(uuid, text, text),
                           public.diary_billing_customer_set(uuid, text, text),
                           public.diary_billing_checkout_ready(uuid, text, text, text, text, timestamptz),
                           public.diary_billing_checkout_failed(uuid),
                           public.diary_billing_targets(uuid),
                           public.diary_billing_apply(text, text, text, jsonb, jsonb),
                           public.diary_billing_reconcile_list(text),
                           public.diary_billing_sim_to_due(uuid)
  from public, anon, authenticated;
grant execute on function public.diary_billing_checkout_start(uuid, text, text),
                          public.diary_billing_customer_set(uuid, text, text),
                          public.diary_billing_checkout_ready(uuid, text, text, text, text, timestamptz),
                          public.diary_billing_checkout_failed(uuid),
                          public.diary_billing_targets(uuid),
                          public.diary_billing_apply(text, text, text, jsonb, jsonb),
                          public.diary_billing_reconcile_list(text),
                          public.diary_billing_sim_to_due(uuid)
  to service_role;

-- ------------------------------------------------------------------ for empowerfi-dashboard

/**
 * The console's billing view: monthly recurring revenue, subscribers, charges
 * that failed in the last 30 days, and refunds. Simulated subscriptions are
 * shown apart and never counted in the revenue.
 */
create function public.diary_premium_billing_admin()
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
    ), '[]'::jsonb));
end;
$$;
revoke execute on function public.diary_premium_billing_admin() from public, anon;
grant execute on function public.diary_premium_billing_admin() to authenticated;

-- ------------------------------------------------------------------ the daily reconciliation

/**
 * Once a day diary-billing asks the PSP about every live authorization and
 * recent QR code, and applies what a lost webhook would have. Like
 * dispatch_diary_push: the URL and the secret come from the vault
 * (diary_billing_url, diary_billing_secret); without them it does nothing.
 */
create function private.dispatch_diary_billing()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'diary_billing_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'diary_billing_secret';
  if v_url is null or v_secret is null then
    raise warning 'dispatch_diary_billing: vault secrets diary_billing_url / diary_billing_secret are not set';
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-diary-billing-secret', v_secret),
    body := '{"action":"reconcile"}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;
revoke execute on function private.dispatch_diary_billing() from public, anon, authenticated;

-- 06:10 in São Paulo (09:10 UTC), before she opens the diary.
select cron.schedule('diary-billing-reconcile', '10 9 * * *', $$select private.dispatch_diary_billing()$$);
