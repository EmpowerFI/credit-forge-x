-- Diário Premium: a new price and who already subscribes (PLAN_PREMIUM.md D3, revised 22/12/2026).
--
-- A Pix Automático authorization carries a fixed amount, and Asaas documents
-- no way to change it. So, decided 22/12/2026: whoever subscribes keeps the
-- price she authorized. A new price is for new subscriptions; a year is
-- renewed at the price of the day, shown before she pays. When the monthly
-- price goes DOWN, a renewing monthly subscriber may move to it: one new Pix
-- (a new authorization at the lower amount, paying the month after the one
-- she has), and once it is paid diary-billing cancels her old authorization.
-- Her 7 days to change her mind stay those of when she first subscribed. No
-- 30-day notice: nothing she pays changes without her.

alter table public.diary_billing_checkouts
  add column switch_from jsonb,
  add column switch_done_at timestamptz;

/** Whether she may get a QR code for p_plan now; the reason if not. Now: moving to a lower monthly price. */
create or replace function private.diary_billing_refusal(p_entrepreneur_id uuid, p_plan text, p_day date)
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
  -- A monthly subscription that renews is already all she needs, unless the monthly price is now lower:
  -- then she may move to it (paid and renewing, not while a charge is failing).
  if v_sub.auto_renew and v_sub.status in ('active', 'grace') then
    if p_plan = 'monthly' and v_sub.plan = 'monthly' and v_sub.status = 'active'
       and v_price.monthly_cents < v_sub.price_cents then
      return null;
    end if;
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

create or replace function public.diary_billing_checkout_start(p_entrepreneur_id uuid, p_plan text, p_psp text)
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
  insert into public.diary_billing_checkouts (entrepreneur_id, plan, price_cents, period_starts_on, period_ends_on, psp,
                                             switch_from)
  values (p_entrepreneur_id, p_plan, v_cents, v_start, v_end, p_psp,
          -- A monthly subscription that renews, moving to a lower price: what to undo once this is paid.
          case when p_plan = 'monthly' and v_sub.plan = 'monthly' and v_sub.auto_renew and v_sub.psp_ref is not null then
            jsonb_build_object('psp', v_sub.psp, 'authorization_ref', v_sub.psp_ref,
                               'refund_until', v_sub.refund_until, 'refund_payment_ref', v_sub.refund_payment_ref)
          end)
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

revoke execute on function public.diary_billing_checkout_start(uuid, text, text) from public, anon, authenticated;
grant execute on function public.diary_billing_checkout_start(uuid, text, text) to service_role;

create or replace function public.diary_billing_apply(p_psp text, p_event_id text, p_kind text, p_data jsonb, p_body jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_result jsonb;
  v_switch public.diary_billing_checkouts%rowtype;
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
  -- A lower price paid: her 7 days to change her mind stay those of when she first subscribed,
  -- and the old authorization is for diary-billing to cancel (diary_billing_switch_done).
  if v_result ->> 'applied' = 'first_payment' then
    select * into v_switch from public.diary_billing_checkouts
     where entrepreneur_id = (v_result ->> 'entrepreneur_id')::uuid and status = 'paid' and switch_from is not null
       and switch_done_at is null and closed_at >= now() - interval '1 minute'
     order by closed_at desc limit 1;
    if v_switch.id is not null then
      update public.diary_subscriptions
         set refund_until = (v_switch.switch_from ->> 'refund_until')::date,
             refund_payment_ref = v_switch.switch_from ->> 'refund_payment_ref'
       where entrepreneur_id = v_switch.entrepreneur_id;
      insert into public.diary_premium_events (entrepreneur_id, kind, data)
      values (v_switch.entrepreneur_id, 'price_switched',
              jsonb_build_object('price_cents', v_switch.price_cents, 'paid_until', v_switch.period_ends_on));
      v_result := v_result || jsonb_build_object('cancel_authorization', jsonb_build_object(
        'checkout_id', v_switch.id, 'psp', v_switch.switch_from ->> 'psp',
        'authorization_ref', v_switch.switch_from ->> 'authorization_ref'));
    end if;
  end if;
  update public.diary_billing_events set result = v_result where id = v_id;
  return v_result;
end;
$$;

revoke execute on function public.diary_billing_apply(text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.diary_billing_apply(text, text, text, jsonb, jsonb) to service_role;

create or replace function public.diary_billing_reconcile_list(p_psp text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'authorizations', coalesce((select jsonb_agg(s.psp_ref) from public.diary_subscriptions s
                                 where s.psp = p_psp and s.auto_renew and s.psp_ref is not null), '[]'::jsonb),
    'checkouts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'plan', c.plan, 'psp_ref', c.psp_ref))
                             from public.diary_billing_checkouts c
                            where c.psp = p_psp and c.status in ('open', 'expired') and c.psp_ref is not null
                              and c.created_at > now() - interval '3 days'), '[]'::jsonb),
    -- A lower price paid whose old authorization is not cancelled yet.
    'switches', coalesce((select jsonb_agg(jsonb_build_object('checkout_id', c.id,
                                                              'authorization_ref', c.switch_from ->> 'authorization_ref'))
                            from public.diary_billing_checkouts c
                           where c.switch_from ->> 'psp' = p_psp and c.status = 'paid' and c.switch_done_at is null),
                          '[]'::jsonb))
$$;

revoke execute on function public.diary_billing_reconcile_list(text) from public, anon, authenticated;
grant execute on function public.diary_billing_reconcile_list(text) to service_role;

/** diary-billing cancelled the old authorization of a lower price she moved to. */
create function public.diary_billing_switch_done(p_checkout_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.diary_billing_checkouts set switch_done_at = now() where id = p_checkout_id and switch_done_at is null
$$;
revoke execute on function public.diary_billing_switch_done(uuid) from public, anon, authenticated;
grant execute on function public.diary_billing_switch_done(uuid) to service_role;
