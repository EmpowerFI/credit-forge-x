-- Diário Premium, phase 3c: the DAS and the DASN on her calendar, and a
-- virtual reserve for the DAS. The founder's choices, 17/12/2026:
--
--   * The DAS value comes from a table by year (INSS + ICMS and/or ISS + any
--     new addition), kept in the console. 2025 and 2026 are filled in here;
--     2027 waits for the minimum-wage decree. Until a year is filled in, the
--     diary shows the latest year's value and says it is an estimate.
--   * Two push notices, free for every MEI with notifications on:
--       DAS  -- five days before it falls due and on the day, the second only
--               if she has not marked it paid. The DAS of a month falls due on
--               the 20th of the next month, or the next business day when the
--               20th is a weekend or a national holiday.
--       DASN -- on 1 May and on 25 May, the second only if she has not
--               marked it sent. It is due by 31 May.
--     They have their own table: diary_reminders is the daily reminder that
--     sponsors' numbers count, and these must not mix with it.
--   * The reserve (Premium, D6) is a goal for the next DAS: what she has set
--     aside, and how much a week to reach it by the due date. No money moves:
--     she taps "separei". Marking the DAS paid closes the month.
--
-- Paying and declaring happen on the government's sites (PGMEI, gov.br): the
-- diary links to them and never sends anything in her name.

-- ------------------------------------------------------------------ values

create table public.mei_das_values (
  year         integer primary key check (year between 2008 and 2100),
  inss_cents   integer not null check (inss_cents between 0 and 100000),
  icms_cents   integer not null check (icms_cents between 0 and 10000),
  iss_cents    integer not null check (iss_cents between 0 and 10000),
  -- Anything new on every DAS (e.g. a CBS/IBS share): added for every activity.
  extra_cents  integer not null default 0 check (extra_cents between 0 and 10000),
  note         text check (note is null or char_length(note) <= 300),
  set_at       timestamptz not null default now(),
  set_by       uuid
);
alter table public.mei_das_values enable row level security;
revoke all on public.mei_das_values from public, anon, authenticated;

-- 5% of the minimum wage, + R$1 ICMS, + R$5 ISS (LC 123/2006 art. 18-A).
insert into public.mei_das_values (year, inss_cents, icms_cents, iss_cents, note) values
  (2025, 7590, 100, 500, 'Salário mínimo R$ 1.518 (Decreto 12.342/2024)'),
  (2026, 8105, 100, 500, 'Salário mínimo R$ 1.621 (Decreto 12.797/2025)');

-- ------------------------------------------------------------------ her marks

-- One row per CNPJ and month (competência): what she set aside and when she paid.
create table public.diary_mei_das (
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  cnpj            text not null check (cnpj ~ '^[0-9]{14}$'),
  year            integer not null check (year between 2008 and 2100),
  month           integer not null check (month between 1 and 12),
  reserved_cents  bigint not null default 0 check (reserved_cents between 0 and 10000000),
  paid_on         date,
  updated_at      timestamptz not null default now(),
  primary key (entrepreneur_id, cnpj, year, month)
);
alter table public.diary_mei_das enable row level security;
revoke all on public.diary_mei_das from public, anon, authenticated;

create table public.diary_mei_dasn_sent (
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  cnpj            text not null check (cnpj ~ '^[0-9]{14}$'),
  year            integer not null check (year between 2008 and 2100),
  sent_on         date not null,
  primary key (entrepreneur_id, cnpj, year)
);
alter table public.diary_mei_dasn_sent enable row level security;
revoke all on public.diary_mei_dasn_sent from public, anon, authenticated;

-- The MEI notices are on unless she turns them off; apart from the daily reminder.
alter table public.diary_reminder_settings add column mei_alerts boolean not null default true;

-- One notice per woman, kind and period, whatever happens to the sender.
create table public.diary_mei_alerts (
  id              uuid primary key default gen_random_uuid(),
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  kind            text not null check (kind in ('das_soon', 'das_due', 'dasn_soon', 'dasn_due')),
  ref_year        integer not null,
  ref_month       integer check (ref_month between 1 and 12),
  due_on          date not null,
  claimed_at      timestamptz not null default now(),
  finished_at     timestamptz,
  outcome         text check (outcome in ('accepted', 'failed')),
  is_simulated    boolean not null default false,
  constraint one_notice_per_period unique nulls not distinct (entrepreneur_id, kind, ref_year, ref_month)
);
alter table public.diary_mei_alerts enable row level security;
revoke all on public.diary_mei_alerts from public, anon, authenticated;

-- ------------------------------------------------------------------ the calendar

/** Easter Sunday (anonymous Gregorian algorithm). */
create function private.easter(p_year integer)
returns date
language plpgsql immutable set search_path = ''
as $$
declare
  a int := p_year % 19; b int := p_year / 100; c int := p_year % 100;
  d int := b / 4; e int := b % 4; f int := (b + 8) / 25; g int := (b - f + 1) / 3;
  h int := (19 * a + b - d - g + 15) % 30; i int := c / 4; k int := c % 4;
  l int := (32 + 2 * e + 2 * i - h - k) % 7; m int := (a + 11 * h + 22 * l) / 451;
begin
  return make_date(p_year, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
end;
$$;

/** A day with no bank business nationwide: weekend, national holiday, Carnival. */
create function private.br_no_bank_day(p_day date)
returns boolean
language sql immutable set search_path = ''
as $$
  select extract(isodow from p_day) in (6, 7)
      or to_char(p_day, 'MM-DD') in ('01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25')
      or p_day in (private.easter(extract(year from p_day)::int) - 48,   -- Carnival Monday
                   private.easter(extract(year from p_day)::int) - 47,   -- Carnival Tuesday
                   private.easter(extract(year from p_day)::int) - 2,    -- Good Friday
                   private.easter(extract(year from p_day)::int) + 60)   -- Corpus Christi
$$;

/** When the DAS of a month (competência) falls due: the 20th of the next month, or the next business day. */
create function private.mei_das_due(p_year integer, p_month integer)
returns date
language plpgsql immutable set search_path = ''
as $$
declare
  v date := (make_date(p_year, p_month, 1) + interval '1 month')::date + 19;
begin
  while private.br_no_bank_day(v) loop
    v := v + 1;
  end loop;
  return v;
end;
$$;

/** The DAS of a year for these activities: the year's row, or the latest before it (estimated). */
create function private.mei_das_value(p_year integer, p_activities text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'year', p_year,
           'from_year', v.year,
           'estimated', v.year <> p_year,
           'inss_cents', v.inss_cents,
           'icms_cents', case when p_activities && array['comercio', 'industria'] then v.icms_cents else 0 end,
           'iss_cents', case when 'servicos' = any (p_activities) then v.iss_cents else 0 end,
           'extra_cents', v.extra_cents,
           'total_cents', case when coalesce(cardinality(p_activities), 0) = 0 then null else
                            v.inss_cents + v.extra_cents
                            + case when p_activities && array['comercio', 'industria'] then v.icms_cents else 0 end
                            + case when 'servicos' = any (p_activities) then v.iss_cents else 0 end end)
    from (select * from public.mei_das_values where year <= p_year order by year desc limit 1) v
$$;

/** The DAS she should be paying next: last month's until its due date, then this month's. */
create function private.mei_das_next(p_f public.diary_business_fiscal, p_today date)
returns table (year integer, month integer)
language plpgsql stable set search_path = ''
as $$
declare
  v_prev date := (date_trunc('month', p_today) - interval '1 month')::date;
  v_open date := date_trunc('month', coalesce(p_f.opened_on, date '2008-01-01'))::date;
begin
  if p_today <= private.mei_das_due(extract(year from v_prev)::int, extract(month from v_prev)::int)
     and v_prev >= v_open then
    return query select extract(year from v_prev)::int, extract(month from v_prev)::int;
  else
    return query select extract(year from p_today)::int, extract(month from p_today)::int;
  end if;
end;
$$;

/** The DASN she has to send next: last year's until 31 May, then this year's. Null before the CNPJ's first year. */
create function private.mei_dasn_year(p_f public.diary_business_fiscal, p_today date)
returns integer
language sql stable set search_path = ''
as $$
  select y from (select case when p_today <= make_date(extract(year from p_today)::int, 5, 31)
                             then extract(year from p_today)::int - 1
                             else extract(year from p_today)::int end as y) x
   where p_f.opened_on is null or extract(year from p_f.opened_on)::int <= y
$$;

revoke execute on function private.easter(integer), private.br_no_bank_day(date), private.mei_das_due(integer, integer),
  private.mei_das_value(integer, text[]), private.mei_das_next(public.diary_business_fiscal, date),
  private.mei_dasn_year(public.diary_business_fiscal, date)
from public, anon, authenticated;

-- ------------------------------------------------------------------ for her

/**
 * Meu MEI's DAS card: the next DAS (value, due date, whether she marked it
 * paid, her reserve and the weekly amount to reach it), last month's if it is
 * overdue and not marked paid, the DASN she has to send next, and her notices.
 * Free: the reserve's numbers are read here; adding to it is Premium.
 */
create function public.diary_mei_das(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
  v_today date := private.sp_today();
  v_y integer; v_m integer;
  v_due date;
  v_value jsonb;
  v_d public.diary_mei_das%rowtype;
  v_weeks integer;
  v_left bigint;
  v_prev date;
  v_prev_due date;
  v_overdue jsonb;
  v_dasn integer;
begin
  v_f := private.mei_fiscal(v_b);
  select n.year, n.month into v_y, v_m from private.mei_das_next(v_f, v_today) n;
  v_due := private.mei_das_due(v_y, v_m);
  v_value := private.mei_das_value(v_y, v_f.activities);
  select * into v_d from public.diary_mei_das
   where entrepreneur_id = v_me and cnpj = v_f.cnpj and year = v_y and month = v_m;
  v_weeks := greatest(1, ceil((v_due - v_today + 1) / 7.0)::int);
  v_left := greatest(0, coalesce((v_value ->> 'total_cents')::bigint, 0) - coalesce(v_d.reserved_cents, 0));

  -- Last month's, when this month's is the next: overdue unless marked paid.
  v_prev := (make_date(v_y, v_m, 1) - interval '1 month')::date;
  v_prev_due := private.mei_das_due(extract(year from v_prev)::int, extract(month from v_prev)::int);
  if v_prev_due < v_today and v_today - v_prev_due <= 45
     and v_prev >= date_trunc('month', coalesce(v_f.opened_on, date '2008-01-01'))::date
     and not exists (select 1 from public.diary_mei_das d
                      where d.entrepreneur_id = v_me and d.cnpj = v_f.cnpj and d.paid_on is not null
                        and d.year = extract(year from v_prev)::int and d.month = extract(month from v_prev)::int) then
    v_overdue := jsonb_build_object('year', extract(year from v_prev)::int, 'month', extract(month from v_prev)::int,
                                    'due_on', v_prev_due);
  end if;

  v_dasn := private.mei_dasn_year(v_f, v_today);

  return jsonb_build_object(
    'business_id', v_b,
    'cnpj', v_f.cnpj,
    'today', v_today,
    'activities', to_jsonb(v_f.activities),
    'pgmei_url', 'https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao',
    'dasn_url', 'https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao',
    'next', jsonb_build_object(
      'year', v_y, 'month', v_m, 'due_on', v_due, 'value', v_value,
      'paid_on', v_d.paid_on,
      'reserved_cents', coalesce(v_d.reserved_cents, 0),
      'weeks_left', v_weeks,
      'per_week_cents', case when v_d.paid_on is null then ceil(v_left::numeric / v_weeks)::bigint else 0 end),
    'overdue', v_overdue,
    'dasn', case when v_dasn is null then null else jsonb_build_object(
      'year', v_dasn, 'deadline', make_date(v_dasn + 1, 5, 31),
      'sent_on', (select s.sent_on from public.diary_mei_dasn_sent s
                   where s.entrepreneur_id = v_me and s.cnpj = v_f.cnpj and s.year = v_dasn)) end,
    'alerts', jsonb_build_object(
      'enabled', coalesce((select s.mei_alerts from public.diary_reminder_settings s where s.entrepreneur_id = v_me), true),
      'has_device', exists (select 1 from public.push_subscriptions p where p.entrepreneur_id = v_me and p.disabled_at is null))
  );
end;
$$;

/** A DAS month she can mark: from the CNPJ's opening to this month. */
create function private.mei_das_month_ok(p_f public.diary_business_fiscal, p_year integer, p_month integer)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_month is null or p_year is null then
    raise exception 'mei_period_invalid' using errcode = '22023';
  end if;
  perform private.mei_check_period(p_f, p_year, p_month);
end;
$$;
revoke execute on function private.mei_das_month_ok(public.diary_business_fiscal, integer, integer) from public, anon, authenticated;

/** Marks a month's DAS paid today, or unmarks it. Free: it silences the notice. */
create function public.diary_mei_das_paid(p_business_id uuid, p_year integer, p_month integer, p_paid boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
begin
  v_f := private.mei_fiscal(v_b);
  perform private.mei_das_month_ok(v_f, p_year, p_month);
  insert into public.diary_mei_das (entrepreneur_id, cnpj, year, month, paid_on)
  values (v_me, v_f.cnpj, p_year, p_month, case when p_paid then private.sp_today() end)
  on conflict (entrepreneur_id, cnpj, year, month) do update
    set paid_on = case when p_paid then coalesce(diary_mei_das.paid_on, private.sp_today()) end, updated_at = now();
  return public.diary_mei_das(v_b);
end;
$$;

/** Adds to (or, negative, takes from) the month's reserve. Premium. */
create function public.diary_mei_das_reserve(p_business_id uuid, p_year integer, p_month integer, p_add_cents bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
  v_now bigint;
begin
  v_f := private.mei_fiscal(v_b);
  perform private.require_premium(v_me);
  perform private.mei_das_month_ok(v_f, p_year, p_month);
  if p_add_cents is null or p_add_cents = 0 or abs(p_add_cents) > 1000000 then
    raise exception 'mei_reserve_amount_invalid' using errcode = '22023';
  end if;
  select reserved_cents into v_now from public.diary_mei_das
   where entrepreneur_id = v_me and cnpj = v_f.cnpj and year = p_year and month = p_month;
  if coalesce(v_now, 0) + p_add_cents < 0 then
    raise exception 'mei_reserve_below_zero' using errcode = '22023';
  end if;
  insert into public.diary_mei_das (entrepreneur_id, cnpj, year, month, reserved_cents)
  values (v_me, v_f.cnpj, p_year, p_month, p_add_cents)
  on conflict (entrepreneur_id, cnpj, year, month) do update
    set reserved_cents = diary_mei_das.reserved_cents + p_add_cents, updated_at = now();
  return public.diary_mei_das(v_b);
end;
$$;

/** Marks a year's DASN-SIMEI sent today, or unmarks it. Free: it silences the notice. */
create function public.diary_mei_dasn_sent(p_business_id uuid, p_year integer, p_sent boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
begin
  v_f := private.mei_fiscal(v_b);
  perform private.mei_check_period(v_f, p_year, null);
  if p_year >= extract(year from private.sp_today())::int then
    raise exception 'mei_period_in_future' using errcode = '22023';
  end if;
  if p_sent then
    insert into public.diary_mei_dasn_sent (entrepreneur_id, cnpj, year, sent_on)
    values (v_me, v_f.cnpj, p_year, private.sp_today())
    on conflict (entrepreneur_id, cnpj, year) do nothing;
  else
    delete from public.diary_mei_dasn_sent where entrepreneur_id = v_me and cnpj = v_f.cnpj and year = p_year;
  end if;
  return public.diary_mei_das(v_b);
end;
$$;

/** Turns the DAS and DASN notices on or off. */
create function public.diary_mei_alerts_set(p_enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
begin
  insert into public.diary_reminder_settings (entrepreneur_id, mei_alerts) values (v_me, coalesce(p_enabled, true))
  on conflict (entrepreneur_id) do update set mei_alerts = coalesce(p_enabled, true), updated_at = now();
end;
$$;

revoke execute on function public.diary_mei_das(uuid), public.diary_mei_das_paid(uuid, integer, integer, boolean),
  public.diary_mei_das_reserve(uuid, integer, integer, bigint), public.diary_mei_dasn_sent(uuid, integer, boolean),
  public.diary_mei_alerts_set(boolean)
from public, anon;
grant execute on function public.diary_mei_das(uuid), public.diary_mei_das_paid(uuid, integer, integer, boolean),
  public.diary_mei_das_reserve(uuid, integer, integer, bigint), public.diary_mei_dasn_sent(uuid, integer, boolean),
  public.diary_mei_alerts_set(boolean)
to authenticated;

-- ------------------------------------------------------------------ the console

/** The DAS values by year, for the console. */
create function public.diary_mei_das_values_admin()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  return jsonb_build_object(
    'today', private.sp_today(),
    'values', coalesce((
      select jsonb_agg(jsonb_build_object('year', v.year, 'inss_cents', v.inss_cents, 'icms_cents', v.icms_cents,
                                          'iss_cents', v.iss_cents, 'extra_cents', v.extra_cents, 'note', v.note,
                                          'set_at', v.set_at,
                                          'set_by_email', (select u.email from auth.users u where u.id = v.set_by))
                       order by v.year desc)
        from public.mei_das_values v), '[]'::jsonb));
end;
$$;

/** Sets (or corrects) a year's DAS values, in cents. */
create function public.diary_mei_das_value_set(p_year integer, p_inss_cents integer, p_icms_cents integer,
                                               p_iss_cents integer, p_extra_cents integer default 0, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  if p_year is null or p_year not between 2008 and 2100 then
    raise exception 'mei_das_year_invalid' using errcode = '22023';
  end if;
  if p_inss_cents is null or p_inss_cents not between 1000 and 100000
     or p_icms_cents is null or p_icms_cents not between 0 and 10000
     or p_iss_cents is null or p_iss_cents not between 0 and 10000
     or coalesce(p_extra_cents, 0) not between 0 and 10000 then
    raise exception 'mei_das_value_invalid' using errcode = '22023';
  end if;
  insert into public.mei_das_values (year, inss_cents, icms_cents, iss_cents, extra_cents, note, set_at, set_by)
  values (p_year, p_inss_cents, p_icms_cents, p_iss_cents, coalesce(p_extra_cents, 0),
          nullif(btrim(coalesce(p_note, '')), ''), now(), auth.uid())
  on conflict (year) do update
    set inss_cents = excluded.inss_cents, icms_cents = excluded.icms_cents, iss_cents = excluded.iss_cents,
        extra_cents = excluded.extra_cents, note = excluded.note, set_at = now(), set_by = auth.uid();
  return public.diary_mei_das_values_admin();
end;
$$;

revoke execute on function public.diary_mei_das_values_admin(),
  public.diary_mei_das_value_set(integer, integer, integer, integer, integer, text) from public, anon;
grant execute on function public.diary_mei_das_values_admin(),
  public.diary_mei_das_value_set(integer, integer, integer, integer, integer, text) to authenticated;

-- ------------------------------------------------------------------ the sender

/**
 * The DAS and DASN notices due now, claimed so none is sent twice. From 9h in
 * her time zone, for every woman with a MEI CNPJ, a device and the notices on:
 *   das_soon  -- 1 to 5 days before the next DAS falls due, not marked paid;
 *   das_due   -- on the due day, not marked paid;
 *   dasn_soon -- 1 to 24 May, last year's DASN not marked sent;
 *   dasn_due  -- 25 to 31 May, still not marked sent.
 * A notice missed on its day (the sender down) goes out later in its window.
 * p_now is for tests; the sender leaves it out.
 */
create function public.diary_mei_alert_claim(p_limit integer default 500, p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claimed jsonb;
begin
  with women as (
    select e.id, e.is_simulated,
           (p_now at time zone coalesce(s.time_zone, 'America/Sao_Paulo'))::date as today,
           (p_now at time zone coalesce(s.time_zone, 'America/Sao_Paulo'))::time as now_local
      from public.entrepreneurs e
      left join public.diary_reminder_settings s on s.entrepreneur_id = e.id
     where coalesce(s.mei_alerts, true)
       and exists (select 1 from public.push_subscriptions p where p.entrepreneur_id = e.id and p.disabled_at is null)
  ),
  meis as (
    select w.id, w.is_simulated, w.today, f
      from women w
      join public.diary_business_fiscal f on f.entrepreneur_id = w.id and f.is_mei
      join public.diary_businesses b on b.id = f.business_id and b.archived_at is null
     where w.now_local >= time '09:00'
  ),
  das as (
    select m.id, m.is_simulated, m.today, n.year, n.month, private.mei_das_due(n.year, n.month) as due,
           bool_and(exists (select 1 from public.diary_mei_das d
                             where d.entrepreneur_id = m.id and d.cnpj = (m.f).cnpj
                               and d.year = n.year and d.month = n.month and d.paid_on is not null)) as paid
      from meis m
      cross join lateral private.mei_das_next(m.f, m.today) n
     group by m.id, m.is_simulated, m.today, n.year, n.month
  ),
  dasn as (
    select m.id, m.is_simulated, m.today, y.year,
           bool_and(exists (select 1 from public.diary_mei_dasn_sent d
                             where d.entrepreneur_id = m.id and d.cnpj = (m.f).cnpj and d.year = y.year)) as sent
      from meis m
      cross join lateral (select private.mei_dasn_year(m.f, m.today) as year) y
     where y.year is not null and y.year = extract(year from m.today)::int - 1
       and extract(month from m.today) = 5
     group by m.id, m.is_simulated, m.today, y.year
  ),
  chosen as (
    select id, is_simulated, 'das_soon' as kind, year, month, due from das
     where not paid and today between due - 5 and due - 1
    union all
    select id, is_simulated, 'das_due', year, month, due from das
     where not paid and today = due
    union all
    select id, is_simulated, 'dasn_soon', year, null, make_date(year + 1, 5, 31) from dasn
     where not sent and extract(day from today) < 25
    union all
    select id, is_simulated, 'dasn_due', year, null, make_date(year + 1, 5, 31) from dasn
     where not sent and extract(day from today) >= 25
  ),
  limited as (
    select * from chosen order by id, kind limit greatest(p_limit, 0)
  ),
  claimed as (
    insert into public.diary_mei_alerts (entrepreneur_id, kind, ref_year, ref_month, due_on, is_simulated)
    select id, kind, year, month, due, is_simulated from limited
    on conflict on constraint one_notice_per_period do nothing
    returning id, entrepreneur_id, kind, ref_year, ref_month, due_on
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'alert_id', c.id, 'kind', c.kind, 'year', c.ref_year, 'month', c.ref_month, 'due_on', c.due_on,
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

/** What the push services answered for a notice: as diary_push_finished, without the per-attempt log. */
create function public.diary_mei_alert_finished(p_alert_id uuid, p_results jsonb)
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
  update public.diary_mei_alerts
     set finished_at = now(), outcome = case when v_any then 'accepted' else 'failed' end
   where id = p_alert_id;
end;
$$;

revoke execute on function public.diary_mei_alert_claim(integer, timestamptz), public.diary_mei_alert_finished(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.diary_mei_alert_claim(integer, timestamptz), public.diary_mei_alert_finished(uuid, jsonb) to service_role;
