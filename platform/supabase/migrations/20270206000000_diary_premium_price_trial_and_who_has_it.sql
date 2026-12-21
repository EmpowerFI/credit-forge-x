-- Diário Premium, phase 1: its price, the 30-day trial, and who has Premium.
--
-- Founder's request, 17/12/2026 (PLAN_PREMIUM.md, decisions D1-D8): Premium
-- features, 30 days free to try, paid by Pix Automático, the price set in the
-- console. Nothing reaches production before she has tested it on dev.
--
-- This phase charges nothing. It holds what the charge will read:
--
--   * diary_premium_prices: every price ever set, the latest in force --
--     monthly, annual (null: no annual plan), the trial's length, and whether
--     Premium is offered to the women at all. Offered starts false, so the
--     migration reaching a database shows nothing to anyone until the owner
--     opens it in the console. A price is never edited, only followed by
--     another; the history is the table. (D3, a rise reaching who already
--     pays only after 30 days' notice, is phase 2's: today nobody pays.)
--   * diary_subscriptions: one row per woman. Phase 1 writes only her trial;
--     phase 2's PSP adapter writes active / grace / on_hold / expired /
--     cancelled, the states the shop app already used.
--   * diary_premium_comps: Premium given, not bought -- by the owner in the
--     console, or by a campaign milestone (D8). A comp never spends her trial
--     (D2), and it is not money: the campaign vault settles nothing for it,
--     so the smart contract's rules are untouched.
--   * diary_premium_milestone_comps: which milestone of which campaign gives
--     how many days of Premium. Kept beside the milestones, not inside their
--     frozen versions: setting it publishes no new version. A grant of that
--     milestone (reward_grants, granted) makes the comp, once.
--   * diary_premium_events: what happened to whose Premium, for the history.
--   * private.diary_premium(woman, day): the one rule for who has Premium,
--     which every Premium feature will check in the database (a hidden screen
--     protects nothing).
--
-- The trial (D1, D2): once per woman, started when she taps "Experimentar",
-- no payment details asked. From its 23rd day (8 days left, on 30) the diary
-- reminds her; on its end, Premium stops and everything stays hers to read
-- (D7, enforced by the features of phase 3).

-- ------------------------------------------------------------------ tables

create table public.diary_premium_prices (
  id             uuid primary key default gen_random_uuid(),
  monthly_cents  integer not null check (monthly_cents between 100 and 100000),
  annual_cents   integer check (annual_cents is null or annual_cents between 100 and 1000000),
  trial_days     integer not null check (trial_days between 0 and 90),
  offer_open     boolean not null default false,
  note           text check (note is null or char_length(note) <= 300),
  set_at         timestamptz not null default now(),
  set_by         uuid references auth.users (id) on delete set null,
  -- A year costs no more than twelve months, or nobody would choose it.
  constraint a_year_costs_less_than_twelve_months check (annual_cents is null or annual_cents <= monthly_cents * 12)
);

create table public.diary_subscriptions (
  entrepreneur_id   uuid primary key references public.entrepreneurs (id) on delete cascade,
  status            text not null check (status in ('trial', 'active', 'grace', 'on_hold', 'expired', 'cancelled')),
  plan              text check (plan in ('monthly', 'annual')),
  price_cents       integer check (price_cents is null or price_cents > 0),
  trial_started_on  date,
  trial_ends_on     date,
  period_ends_on    date,
  grace_ends_on     date,
  psp               text check (psp is null or psp ~ '^[a-z0-9_]{2,30}$'),
  psp_ref           text check (psp_ref is null or char_length(psp_ref) <= 200),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint a_trial_has_both_ends check ((trial_started_on is null) = (trial_ends_on is null)),
  constraint a_trial_ends_after_it_starts check (trial_ends_on is null or trial_ends_on >= trial_started_on),
  constraint who_pays_has_a_plan check (status not in ('active', 'grace') or (plan is not null and period_ends_on is not null))
);

create table public.diary_premium_milestone_comps (
  program_id  uuid not null references public.programs (id) on delete cascade,
  code        text not null check (code ~ '^[a-z0-9_]{2,40}$'),
  days        integer not null check (days between 1 and 365),
  set_at      timestamptz not null default now(),
  set_by      uuid references auth.users (id) on delete set null,
  primary key (program_id, code)
);

create table public.diary_premium_comps (
  id               uuid primary key default gen_random_uuid(),
  entrepreneur_id  uuid not null references public.entrepreneurs (id) on delete cascade,
  source           text not null check (source in ('console', 'campaign')),
  program_id       uuid references public.programs (id) on delete set null,
  reward_grant_id  uuid unique references public.reward_grants (id) on delete set null,
  starts_on        date not null,
  ends_on          date not null,
  note             text check (note is null or char_length(note) <= 300),
  granted_at       timestamptz not null default now(),
  granted_by       uuid references auth.users (id) on delete set null,
  revoked_at       timestamptz,
  revoked_by       uuid references auth.users (id) on delete set null,
  constraint a_comp_ends_after_it_starts check (ends_on >= starts_on)
);
create index diary_premium_comps_by_woman on public.diary_premium_comps (entrepreneur_id, ends_on desc);

create table public.diary_premium_events (
  id               bigint generated always as identity primary key,
  entrepreneur_id  uuid not null references public.entrepreneurs (id) on delete cascade,
  kind             text not null check (kind ~ '^[a-z_]{2,40}$'),
  data             jsonb not null default '{}'::jsonb,
  at               timestamptz not null default now(),
  actor            uuid references auth.users (id) on delete set null
);
create index diary_premium_events_by_woman on public.diary_premium_events (entrepreneur_id, at desc);

alter table public.diary_premium_prices enable row level security;
alter table public.diary_subscriptions enable row level security;
alter table public.diary_premium_milestone_comps enable row level security;
alter table public.diary_premium_comps enable row level security;
alter table public.diary_premium_events enable row level security;
revoke all on public.diary_premium_prices, public.diary_subscriptions, public.diary_premium_milestone_comps,
              public.diary_premium_comps, public.diary_premium_events
  from anon, authenticated;

-- The price the founder's document proposed (10/12/2026), not offered: the
-- console opens it.
insert into public.diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note)
values (1990, 19900, 30, false, 'Preço inicial do documento de 10/12/2026');

-- ------------------------------------------------------------------ the rule

/** The price in force: the latest set. */
create function private.diary_premium_price()
returns public.diary_premium_prices
language sql stable security definer set search_path = ''
as $$
  select p from public.diary_premium_prices p order by p.set_at desc, p.id desc limit 1
$$;

/**
 * Her Premium on p_day. state is paid (active or grace, phase 2), trial,
 * comp, ended (she had Premium and it is over) or none (never had it). When
 * several give it, the one lasting longest names it -- a trial on ties, so
 * its reminder shows. remind: a trial with 8 days or fewer left.
 */
create function private.diary_premium(p_entrepreneur_id uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_sub public.diary_subscriptions%rowtype;
  v_comp public.diary_premium_comps%rowtype;
  v_state text := null;
  v_until date := null;
  v_ever boolean;
begin
  select * into v_sub from public.diary_subscriptions where entrepreneur_id = p_entrepreneur_id;
  select * into v_comp from public.diary_premium_comps
   where entrepreneur_id = p_entrepreneur_id and revoked_at is null
     and p_day between starts_on and ends_on
   order by ends_on desc limit 1;

  if v_sub.status = 'active' and v_sub.period_ends_on >= p_day then
    v_state := 'active';
    v_until := v_sub.period_ends_on;
  elsif v_sub.status = 'grace' and coalesce(v_sub.grace_ends_on, v_sub.period_ends_on) >= p_day then
    v_state := 'grace';
    v_until := coalesce(v_sub.grace_ends_on, v_sub.period_ends_on);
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
    'remind', v_state = 'trial' and v_until - p_day + 1 <= 8,
    'trial_used', v_sub.trial_started_on is not null,
    'trial_started_on', v_sub.trial_started_on,
    'trial_ends_on', v_sub.trial_ends_on,
    'plan', v_sub.plan,
    'comp_source', case when v_state = 'comp' then v_comp.source end,
    'comp_campaign', case when v_state = 'comp' and v_comp.program_id is not null
                          then (select g.name from public.programs g where g.id = v_comp.program_id) end
  );
end;
$$;

/** What the diary shows of the offer: whether it is open, and the price. */
create function private.diary_premium_offer()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('open', coalesce(p.offer_open, false), 'monthly_cents', p.monthly_cents,
                            'annual_cents', p.annual_cents, 'trial_days', coalesce(p.trial_days, 0))
    from (select (private.diary_premium_price()).*) p
$$;

revoke execute on function private.diary_premium_price(), private.diary_premium(uuid, date), private.diary_premium_offer()
  from public, anon, authenticated;

-- ------------------------------------------------------------------ a milestone gives Premium

/** A granted milestone that gives Premium makes its comp, once, from the day it is granted. */
create function private.diary_premium_on_grant()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_days integer;
  v_today date := private.sp_today();
begin
  if new.status <> 'granted' or new.is_simulated then
    return new;
  end if;
  if exists (select 1 from public.entrepreneurs e where e.id = new.entrepreneur_id and e.is_simulated) then
    return new;
  end if;
  select m.days into v_days from public.diary_premium_milestone_comps m
   where m.program_id = new.program_id and m.code = new.code;
  if v_days is null then
    return new;
  end if;
  insert into public.diary_premium_comps (entrepreneur_id, source, program_id, reward_grant_id, starts_on, ends_on)
  values (new.entrepreneur_id, 'campaign', new.program_id, new.id, v_today, v_today + v_days - 1)
  on conflict (reward_grant_id) do nothing;
  if found then
    insert into public.diary_premium_events (entrepreneur_id, kind, data)
    values (new.entrepreneur_id, 'comp_granted',
            jsonb_build_object('source', 'campaign', 'program_id', new.program_id, 'code', new.code, 'days', v_days));
  end if;
  return new;
end $$;
revoke execute on function private.diary_premium_on_grant() from public, anon, authenticated;

create trigger a_milestone_may_give_premium
  after insert or update of status on public.reward_grants
  for each row execute function private.diary_premium_on_grant();

-- ------------------------------------------------------------------ for the diary

/** Her Premium today, and the offer. */
create function public.diary_premium()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  return private.diary_premium(private.diary_me(), private.sp_today())
         || jsonb_build_object('offer', private.diary_premium_offer());
end;
$$;

/** Starts her trial: once, while Premium is offered with a trial. No payment details. */
create function public.diary_premium_start_trial()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_today date := private.sp_today();
  v_price public.diary_premium_prices := private.diary_premium_price();
begin
  if v_price.id is null or not v_price.offer_open or v_price.trial_days < 1 then
    raise exception 'premium_trial_closed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.diary_subscriptions where entrepreneur_id = v_me and trial_started_on is not null) then
    raise exception 'premium_trial_used' using errcode = 'P0001';
  end if;
  insert into public.diary_subscriptions (entrepreneur_id, status, trial_started_on, trial_ends_on)
  values (v_me, 'trial', v_today, v_today + v_price.trial_days - 1)
  on conflict (entrepreneur_id) do update
    set trial_started_on = excluded.trial_started_on,
        trial_ends_on = excluded.trial_ends_on,
        status = case when public.diary_subscriptions.status in ('active', 'grace')
                      then public.diary_subscriptions.status else 'trial' end,
        updated_at = now();
  insert into public.diary_premium_events (entrepreneur_id, kind, data, actor)
  values (v_me, 'trial_started', jsonb_build_object('days', v_price.trial_days), auth.uid());
  return public.diary_premium();
end;
$$;

revoke execute on function public.diary_premium(), public.diary_premium_start_trial() from public, anon;
grant execute on function public.diary_premium(), public.diary_premium_start_trial() to authenticated;

-- ------------------------------------------------------------------ for empowerfi-dashboard

/**
 * The console's Diary Premium card: the price in force and its history, how
 * many women are in each state today, the comps, and which campaign
 * milestones give Premium (the milestones of each campaign's latest version,
 * for campaigns that offer rewards and have not ended).
 */
create function public.diary_premium_admin()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
begin
  perform private.require_campaign_manager();
  return jsonb_build_object(
    'today', v_today,
    'price', (select to_jsonb(p) - 'set_by' from public.diary_premium_prices p order by p.set_at desc, p.id desc limit 1),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'monthly_cents', p.monthly_cents, 'annual_cents', p.annual_cents,
                                          'trial_days', p.trial_days, 'offer_open', p.offer_open, 'note', p.note,
                                          'set_at', p.set_at,
                                          'set_by_email', (select u.email from auth.users u where u.id = p.set_by))
                       order by p.set_at desc)
        from (select * from public.diary_premium_prices order by set_at desc, id desc limit 20) p
    ), '[]'::jsonb),
    'counts', (
      select jsonb_build_object(
               'trial', count(*) filter (where s ->> 'state' = 'trial'),
               'comp', count(*) filter (where s ->> 'state' = 'comp'),
               'active', count(*) filter (where s ->> 'state' = 'active'),
               'grace', count(*) filter (where s ->> 'state' = 'grace'),
               'ended', count(*) filter (where s ->> 'state' = 'ended'),
               'trial_used', count(*) filter (where (s ->> 'trial_used')::boolean))
        from (select private.diary_premium(w.id, v_today) as s
                from (select entrepreneur_id as id from public.diary_subscriptions
                      union select entrepreneur_id from public.diary_premium_comps) w
                join public.entrepreneurs e on e.id = w.id
               where not e.is_simulated) x
    ),
    'comps', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'email', u.email, 'name', e.display_name, 'source', c.source,
                                          'campaign', g.name, 'starts_on', c.starts_on, 'ends_on', c.ends_on,
                                          'note', c.note, 'revoked', c.revoked_at is not null,
                                          'live', c.revoked_at is null and v_today between c.starts_on and c.ends_on)
                       order by c.granted_at desc)
        from (select * from public.diary_premium_comps order by granted_at desc limit 50) c
        join public.entrepreneurs e on e.id = c.entrepreneur_id
        left join auth.users u on u.id = e.profile_id
        left join public.programs g on g.id = c.program_id
    ), '[]'::jsonb),
    'milestones', coalesce((
      select jsonb_agg(jsonb_build_object('program_id', g.id, 'campaign', g.name, 'is_default', g.is_default,
                                          'code', m.code, 'title', m.title, 'threshold_days', m.threshold_days,
                                          'days', mc.days)
                       order by g.is_default, g.name, m.threshold_days)
        from public.programs g
        join public.reward_programme_versions v on v.program_id = g.id
         and v.version = (select max(v2.version) from public.reward_programme_versions v2 where v2.program_id = g.id)
        join public.reward_milestones m on m.programme_id = v.id
        left join public.diary_premium_milestone_comps mc on mc.program_id = g.id and mc.code = m.code
       where not g.is_simulated and g.offers_rewards
         and (g.is_default or g.period_end is null or g.period_end >= v_today)
    ), '[]'::jsonb)
  );
end;
$$;

/** Sets a new price: it is in force from now. Reais in cents; annual null for no annual plan. */
create function public.diary_premium_price_set(p_monthly_cents integer, p_annual_cents integer, p_trial_days integer,
                                               p_offer_open boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  if p_monthly_cents is null or p_monthly_cents not between 100 and 100000 then
    raise exception 'premium_monthly_invalid' using errcode = '22023';
  end if;
  if p_annual_cents is not null and (p_annual_cents not between 100 and 1000000) then
    raise exception 'premium_annual_invalid' using errcode = '22023';
  end if;
  if p_annual_cents > p_monthly_cents * 12 then
    raise exception 'premium_annual_over_twelve_months' using errcode = '22023';
  end if;
  if p_trial_days is null or p_trial_days not between 0 and 90 then
    raise exception 'premium_trial_days_invalid' using errcode = '22023';
  end if;
  insert into public.diary_premium_prices (monthly_cents, annual_cents, trial_days, offer_open, note, set_by)
  values (p_monthly_cents, p_annual_cents, p_trial_days, coalesce(p_offer_open, false),
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  return public.diary_premium_admin();
end;
$$;

/** Gives a woman p_days of Premium from today, found by her e-mail. */
create function public.diary_premium_comp_grant(p_email text, p_days integer, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_eid uuid;
  v_today date := private.sp_today();
begin
  perform private.require_campaign_manager();
  if p_days is null or p_days not between 1 and 365 then
    raise exception 'premium_comp_days_invalid' using errcode = '22023';
  end if;
  select e.id into v_eid
    from auth.users u join public.entrepreneurs e on e.profile_id = u.id
   where lower(btrim(u.email)) = lower(btrim(p_email))
   limit 1;
  if v_eid is null then
    raise exception 'premium_comp_no_diary' using errcode = 'P0002';
  end if;
  insert into public.diary_premium_comps (entrepreneur_id, source, starts_on, ends_on, note, granted_by)
  values (v_eid, 'console', v_today, v_today + p_days - 1, nullif(btrim(coalesce(p_note, '')), ''), auth.uid());
  insert into public.diary_premium_events (entrepreneur_id, kind, data, actor)
  values (v_eid, 'comp_granted', jsonb_build_object('source', 'console', 'days', p_days), auth.uid());
  return public.diary_premium_admin();
end;
$$;

/** Ends a comp now: from today it gives no Premium. */
create function public.diary_premium_comp_revoke(p_comp_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_eid uuid;
begin
  perform private.require_campaign_manager();
  update public.diary_premium_comps
     set revoked_at = now(), revoked_by = auth.uid()
   where id = p_comp_id and revoked_at is null
  returning entrepreneur_id into v_eid;
  if v_eid is null then
    raise exception 'premium_comp_not_found' using errcode = 'P0002';
  end if;
  insert into public.diary_premium_events (entrepreneur_id, kind, data, actor)
  values (v_eid, 'comp_revoked', jsonb_build_object('comp_id', p_comp_id), auth.uid());
  return public.diary_premium_admin();
end;
$$;

/**
 * How many days of Premium a campaign milestone gives; null or 0 gives none.
 * Applies to grants from now on: whoever already earned it keeps what she had.
 */
create function public.diary_premium_milestone_set(p_program_id uuid, p_code text, p_days integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  if not exists (select 1 from public.programs where id = p_program_id and not is_simulated) then
    raise exception 'campaign_not_found' using errcode = 'P0002';
  end if;
  if coalesce(p_days, 0) = 0 then
    delete from public.diary_premium_milestone_comps where program_id = p_program_id and code = p_code;
  elsif p_days not between 1 and 365 then
    raise exception 'premium_comp_days_invalid' using errcode = '22023';
  else
    insert into public.diary_premium_milestone_comps (program_id, code, days, set_by)
    values (p_program_id, p_code, p_days, auth.uid())
    on conflict (program_id, code) do update set days = excluded.days, set_at = now(), set_by = excluded.set_by;
  end if;
  return public.diary_premium_admin();
end;
$$;

revoke execute on function public.diary_premium_admin(),
                           public.diary_premium_price_set(integer, integer, integer, boolean, text),
                           public.diary_premium_comp_grant(text, integer, text),
                           public.diary_premium_comp_revoke(uuid),
                           public.diary_premium_milestone_set(uuid, text, integer)
  from public, anon;
grant execute on function public.diary_premium_admin(),
                          public.diary_premium_price_set(integer, integer, integer, boolean, text),
                          public.diary_premium_comp_grant(text, integer, text),
                          public.diary_premium_comp_revoke(uuid),
                          public.diary_premium_milestone_set(uuid, text, integer)
  to authenticated;
