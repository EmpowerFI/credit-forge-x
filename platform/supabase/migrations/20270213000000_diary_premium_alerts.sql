-- Diário Premium: the notices on her phone about her Premium (PLAN_PREMIUM.md, D1 and phase 2).
--
-- Decided 22/12/2026 ("Enxuto"), at most two notices for each end of a period:
--   trial_soon / trial_last   -- 7 to 2 days before her free trial ends, and on its last day;
--   comp_soon  / comp_last    -- the same for a comp (console or campaign milestone);
--   annual_soon / annual_last -- 30 to 2 days before her paid year ends, and on its last day;
--   charge_failed             -- once, when a monthly Pix Automático charge fails (grace).
-- A notice goes only while it is still of use: not when she has already paid
-- for what follows, nor when she could not subscribe or renew now anyway
-- (Premium not offered). From 9h in her time zone, like the MEI notices;
-- one missed on its day goes out later in its window. No figure, no name.
-- No switch of its own: they are about her own subscription, and turning the
-- diary's notifications off on her phone stops them too.
-- Sent by diary-push in its fifteen-minute run, after the MEI notices.

create table public.diary_premium_alerts (
  id              uuid primary key default gen_random_uuid(),
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  kind            text not null check (kind in ('trial_soon', 'trial_last', 'comp_soon', 'comp_last',
                                                'annual_soon', 'annual_last', 'charge_failed')),
  -- The last day of the period the notice is about: one notice per kind and period.
  ends_on         date not null,
  claimed_at      timestamptz not null default now(),
  finished_at     timestamptz,
  outcome         text check (outcome in ('accepted', 'failed')),
  is_simulated    boolean not null default false,
  constraint one_premium_notice_per_period unique (entrepreneur_id, kind, ends_on)
);
alter table public.diary_premium_alerts enable row level security;
revoke all on public.diary_premium_alerts from public, anon, authenticated;

/**
 * The Premium notices due now, claimed so none is sent twice. p_now is for
 * tests; the sender leaves it out.
 */
create function public.diary_premium_alert_claim(p_limit integer default 500, p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claimed jsonb;
begin
  with women as (
    select e.id, e.is_simulated,
           (p_now at time zone coalesce(s.time_zone, 'America/Sao_Paulo'))::date as today
      from public.entrepreneurs e
      left join public.diary_reminder_settings s on s.entrepreneur_id = e.id
     where (p_now at time zone coalesce(s.time_zone, 'America/Sao_Paulo'))::time >= time '09:00'
       and exists (select 1 from public.push_subscriptions p where p.entrepreneur_id = e.id and p.disabled_at is null)
  ),
  state as (
    select w.id, w.is_simulated, w.today,
           private.diary_premium(w.id, w.today) as p,
           sub.plan, sub.status, sub.auto_renew, sub.period_ends_on,
           -- Already paid for what follows today, or a monthly that renews by itself.
           coalesce(sub.status in ('active', 'grace', 'cancelled') and sub.period_ends_on >= w.today
                    or (sub.auto_renew and sub.status in ('active', 'grace')), false) as covered,
           private.diary_billing_refusal(w.id, 'monthly', w.today) is null
             or private.diary_billing_refusal(w.id, 'annual', w.today) is null as can_subscribe,
           private.diary_billing_refusal(w.id, 'annual', w.today) is null as can_renew_year
      from women w
      left join public.diary_subscriptions sub on sub.entrepreneur_id = w.id
  ),
  chosen as (
    -- The free trial or a comp ending, nothing paid after it.
    select id, is_simulated, (p ->> 'state') || case when (p ->> 'days_left')::int = 1 then '_last' else '_soon' end as kind,
           (p ->> 'until')::date as ends_on
      from state
     where p ->> 'state' in ('trial', 'comp') and (p ->> 'days_left')::int between 1 and 7
       and not covered and can_subscribe
    union all
    -- The paid year ending, not renewed yet.
    select id, is_simulated, case when period_ends_on = today then 'annual_last' else 'annual_soon' end, period_ends_on
      from state
     where p ->> 'state' = 'active' and plan = 'annual' and not coalesce(auto_renew, false)
       and period_ends_on - today between 0 and 29 and can_renew_year
    union all
    -- A monthly renewal that failed: she has 7 days of grace while the bank retries.
    select id, is_simulated, 'charge_failed', period_ends_on
      from state
     where p ->> 'state' = 'grace' and (p #>> '{subscription,failed}')::boolean
  ),
  limited as (
    select * from chosen order by id, kind limit greatest(p_limit, 0)
  ),
  claimed as (
    insert into public.diary_premium_alerts (entrepreneur_id, kind, ends_on, is_simulated)
    select id, kind, ends_on, is_simulated from limited
    on conflict on constraint one_premium_notice_per_period do nothing
    returning id, entrepreneur_id, kind, ends_on
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'alert_id', c.id, 'kind', c.kind, 'ends_on', c.ends_on,
           'subscriptions', (select coalesce(jsonb_agg(jsonb_build_object(
                                      'id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]'::jsonb)
                               from public.push_subscriptions p
                              where p.entrepreneur_id = c.entrepreneur_id and p.disabled_at is null)
         )), '[]'::jsonb)
    into v_claimed
    from claimed c;
  return v_claimed;
end;
$$;

/** What the push services answered for a notice: as diary_mei_alert_finished. */
create function public.diary_premium_alert_finished(p_alert_id uuid, p_results jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_r jsonb;
  v_sub uuid;
  v_status text;
  v_any boolean := false;
begin
  for v_r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    v_sub := (v_r ->> 'subscription_id')::uuid;
    v_status := v_r ->> 'status';
    if v_status = 'accepted' then
      v_any := true;
      update public.push_subscriptions set last_accepted_at = now(), failures = 0 where id = v_sub;
    elsif v_status = 'gone' then
      update public.push_subscriptions set disabled_at = now(), disabled_reason = 'gone'
       where id = v_sub and disabled_at is null;
    else
      update public.push_subscriptions
         set failures = failures + 1,
             disabled_at = case when failures + 1 >= 5 then now() else disabled_at end,
             disabled_reason = case when failures + 1 >= 5 then 'failing' else disabled_reason end
       where id = v_sub;
    end if;
  end loop;
  update public.diary_premium_alerts
     set finished_at = now(), outcome = case when v_any then 'accepted' else 'failed' end
   where id = p_alert_id;
end;
$$;

revoke execute on function public.diary_premium_alert_claim(integer, timestamptz), public.diary_premium_alert_finished(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.diary_premium_alert_claim(integer, timestamptz), public.diary_premium_alert_finished(uuid, jsonb)
  to service_role;
