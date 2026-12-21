-- Diário Premium, phase 3d (PLAN_PREMIUM.md, D6): projections and the export
-- of a period. Both are Premium; nothing is stored, so on expiry nothing is
-- lost (D7) -- she just stops seeing them.
--
-- Projections (founder's choice, 21/12/2026):
--   * the year: where her sales end in December at the pace she has kept this
--     year, against the MEI limit when the business is a MEI -- the day the
--     pace crosses it, and how much a month still fits until December;
--   * the next three months of cash (this one included): the instalments
--     already written down, to receive and to pay, plus the average month of
--     sales and expenses paid on the spot, from her last three months.
--
-- Export (founder's choice, 21/12/2026): one .csv from one month to another,
-- up to 24 months, every line she wrote; a month that is not over, or not
-- registered (a week with more than one day blank), goes in marked as such.
-- The monthly spreadsheet stays free and keeps its own rule.

-- ------------------------------------------------------------------ projections

/**
 * Her projections on a given day (the public function passes today; tests
 * pass fixed days).
 */
create function private.diary_projection_at(p_business_id uuid, p_today date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_f public.diary_business_fiscal%rowtype;
  v_mei boolean;
  v_bs uuid[];
  v_year integer := extract(year from p_today)::int;
  v_jan date := make_date(extract(year from p_today)::int, 1, 1);
  v_dec date := make_date(extract(year from p_today)::int, 12, 31);
  v_first_kept date;
  v_base date;
  v_days integer;
  v_so_far bigint;
  v_in_base bigint;
  v_rate numeric;
  v_projected bigint;
  v_limit bigint;
  v_crosses date;
  v_room bigint;
  v_year_json jsonb;
  v_this_month date := date_trunc('month', p_today)::date;
  v_hist integer;
  v_avg_in bigint;
  v_avg_out bigint;
  v_months jsonb;
begin
  select * into v_f from public.diary_business_fiscal where business_id = p_business_id;
  v_mei := v_f.is_mei is true;
  v_bs := case when v_mei then array(select private.mei_businesses(p_business_id)) else array[p_business_id] end;

  -- The year. Its pace counts from the day she started writing this year (or
  -- the CNPJ opened), so the months before her diary do not pull it down.
  select min(d.day) into v_first_kept
    from public.diary_business_days d
   where d.business_id = any (v_bs) and d.day between v_jan and p_today;

  select coalesce(sum(e.amount_cents), 0) into v_so_far
    from public.journal_entries e
   where e.business_id = any (v_bs) and e.kind = 'sale' and e.voided_at is null
     and e.occurred_on between v_jan and p_today;

  if v_mei then
    v_limit := private.mei_limit(v_year, v_f.opened_on);
  end if;

  if v_first_kept is not null then
    v_base := greatest(v_jan, v_first_kept, coalesce(v_f.opened_on, v_jan));
    v_days := p_today - v_base + 1;
  end if;

  if v_first_kept is null or v_days < 28 then
    v_year_json := jsonb_build_object('status', 'too_early', 'year', v_year, 'sales_cents', v_so_far,
                                      'limit_cents', v_limit, 'days', coalesce(v_days, 0));
  else
    select coalesce(sum(e.amount_cents), 0) into v_in_base
      from public.journal_entries e
     where e.business_id = any (v_bs) and e.kind = 'sale' and e.voided_at is null
       and e.occurred_on between v_base and p_today;
    v_rate := v_in_base::numeric / v_days;
    v_projected := v_so_far + round(v_rate * (v_dec - p_today))::bigint;
    if v_limit is not null and v_so_far < v_limit and v_projected > v_limit and v_rate > 0 then
      v_crosses := p_today + ceil((v_limit - v_so_far) / v_rate)::integer;
    end if;
    if v_limit is not null then
      v_room := greatest(v_limit - v_so_far, 0) / (13 - extract(month from p_today)::int);
    end if;
    v_year_json := jsonb_build_object(
      'status', 'ok',
      'year', v_year,
      'since', v_base,
      'sales_cents', v_so_far,
      'projected_cents', v_projected,
      'limit_cents', v_limit,
      'crosses_on', v_crosses,
      'room_per_month_cents', v_room,
      'level', case
                 when v_limit is null then null
                 when v_so_far > v_limit then 'over'
                 when v_projected > v_limit then 'will_cross'
                 when v_projected >= v_limit * 0.8 then 'near'
                 else 'ok' end
    );
  end if;

  -- Her typical month: the last three ended months with a day written,
  -- counting only what was paid on the spot (the instalments come in below,
  -- by the month they fall due).
  with m as (
    select g::date as first_day, (g + interval '1 month - 1 day')::date as last_day
      from generate_series(v_this_month - interval '12 months', v_this_month - interval '1 month', interval '1 month') g
  ),
  kept as (
    select m.* from m
     where exists (select 1 from public.diary_business_days d
                    where d.business_id = p_business_id and d.day between m.first_day and m.last_day)
     order by m.first_day desc
     limit 3
  ),
  sums as (
    select k.first_day,
           coalesce(sum(e.amount_cents) filter (where e.kind = 'sale'), 0) as cin,
           coalesce(sum(e.amount_cents) filter (where e.kind = 'expense' and e.category is distinct from 'withdrawal'), 0) as cout
      from kept k
      left join public.journal_entries e
        on e.business_id = p_business_id and e.voided_at is null and e.due_on is null
       and e.occurred_on between k.first_day and k.last_day
     group by k.first_day
  )
  select count(*), coalesce(round(avg(cin)), 0)::bigint, coalesce(round(avg(cout)), 0)::bigint
    into v_hist, v_avg_in, v_avg_out
    from sums;

  -- This month and the next two. This month: what already came in and went
  -- out, then the rest of it.
  with months as (
    select g::date as first_day, (g + interval '1 month - 1 day')::date as last_day
      from generate_series(v_this_month, v_this_month + interval '2 months', interval '1 month') g
  ),
  span as (
    select first_day, last_day,
           greatest(first_day, p_today + 1) as from_day,
           (last_day - greatest(first_day, p_today + 1) + 1)::numeric / (last_day - first_day + 1) as share_left
      from months
  ),
  actual as (
    -- As "Seu mês" counts it: on the spot by the day, instalments by the day they fall due.
    select coalesce(sum(x.cents) filter (where x.kind = 'sale'), 0) as cin,
           coalesce(sum(x.cents) filter (where x.kind = 'expense'), 0) as cout
      from (
        select e.kind, e.amount_cents as cents
          from public.journal_entries e
         where e.business_id = p_business_id and e.voided_at is null and e.due_on is null
           and e.occurred_on between v_this_month and p_today
           and (e.kind = 'sale' or e.category is distinct from 'withdrawal')
        union all
        select e.kind, i.amount_cents
          from public.journal_entries e
         cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
         where e.business_id = p_business_id and e.voided_at is null and e.due_on is not null
           and i.due_on between v_this_month and p_today
           and (e.kind = 'sale' or e.category is distinct from 'withdrawal')
      ) x
  ),
  scheduled as (
    select s.first_day,
           coalesce(sum(i.amount_cents) filter (where e.kind = 'sale'), 0) as cin,
           coalesce(sum(i.amount_cents) filter (where e.kind = 'expense'), 0) as cout
      from span s
      left join public.journal_entries e
        on e.business_id = p_business_id and e.voided_at is null and e.due_on is not null
       and e.occurred_on <= p_today
       and (e.kind = 'sale' or e.category is distinct from 'withdrawal')
      left join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
        on i.due_on between s.from_day and s.last_day
     group by s.first_day
  ),
  rows as (
    select s.first_day,
           case when s.first_day = v_this_month then a.cin else 0 end as done_in,
           case when s.first_day = v_this_month then a.cout else 0 end as done_out,
           sc.cin as sched_in, sc.cout as sched_out,
           round(v_avg_in * s.share_left)::bigint as usual_in,
           round(v_avg_out * s.share_left)::bigint as usual_out
      from span s
      join scheduled sc on sc.first_day = s.first_day
      cross join actual a
  )
  select jsonb_agg(jsonb_build_object(
           'period', to_char(r.first_day, 'YYYY-MM'),
           'done_in_cents', r.done_in, 'done_out_cents', r.done_out,
           'scheduled_in_cents', r.sched_in, 'scheduled_out_cents', r.sched_out,
           'usual_in_cents', r.usual_in, 'usual_out_cents', r.usual_out,
           'in_cents', r.done_in + r.sched_in + r.usual_in,
           'out_cents', r.done_out + r.sched_out + r.usual_out,
           'balance_cents', (r.done_in + r.sched_in + r.usual_in) - (r.done_out + r.sched_out + r.usual_out))
         order by r.first_day)
    into v_months
    from rows r;

  return jsonb_build_object(
    'business_id', p_business_id,
    'today', p_today,
    'is_mei', v_mei,
    'year', v_year_json,
    'cash', jsonb_build_object('history_months', v_hist, 'usual_in_cents', v_avg_in, 'usual_out_cents', v_avg_out,
                               'months', v_months)
  );
end;
$$;

revoke execute on function private.diary_projection_at(uuid, date) from public, anon, authenticated;

/** Her projections today, for her business (Premium). */
create function public.diary_projection(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
begin
  perform private.require_premium(private.diary_me());
  return private.diary_projection_at(v_b, private.sp_today());
end;
$$;

-- ------------------------------------------------------------------ export

/**
 * Every line from one month to another (YYYY-MM, at most 24 months, up to
 * this one), and each month's summary and whether it is registered.
 */
create function public.diary_period_export(p_from text, p_to text, p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_first date;
  v_last date;
  v_months jsonb := '[]'::jsonb;
  v_x jsonb;
  m date;
begin
  perform private.require_premium(private.diary_me());
  if p_from is null or p_from !~ '^\d{4}-(0[1-9]|1[0-2])$' or p_to is null or p_to !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'period_invalid' using errcode = '22023';
  end if;
  v_first := to_date(p_from || '-01', 'YYYY-MM-DD');
  v_last := (to_date(p_to || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date;
  if v_first > v_last then
    raise exception 'period_order' using errcode = '22023';
  end if;
  if v_first > v_today or date_trunc('month', v_last) > date_trunc('month', v_today) then
    raise exception 'period_in_the_future' using errcode = '22023';
  end if;
  if v_first + interval '24 months' <= v_last then
    raise exception 'period_too_long' using errcode = '22023';
  end if;

  for m in select g::date from generate_series(v_first, date_trunc('month', v_last), interval '1 month') g loop
    v_x := public.diary_month_export(to_char(m, 'YYYY-MM'), v_b);
    v_months := v_months || jsonb_build_array(
      (v_x - 'lines' - 'quiet_days' - 'summary')
      || jsonb_build_object('summary', public.diary_month_statement(to_char(m, 'YYYY-MM'), v_b)));
  end loop;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'months', v_months,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day', e.occurred_on,
               'kind', e.kind,
               'category', e.category,
               'payment_method', e.payment_method,
               'amount_cents', e.amount_cents,
               'installments', e.installments,
               'due_on', e.due_on,
               'sessions', e.sessions,
               'from_statement', e.statement_import_id is not null)
             order by e.occurred_on, e.recorded_at)
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null
         and e.occurred_on between v_first and least(v_last, v_today)), '[]'::jsonb),
    'quiet_days', coalesce((
      select jsonb_agg(j.day order by j.day)
        from public.diary_business_days j
       where j.business_id = v_b and j.no_activity
         and j.day between v_first and least(v_last, v_today)), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.diary_projection(uuid), public.diary_period_export(text, text, uuid) from public, anon;
grant execute on function public.diary_projection(uuid), public.diary_period_export(text, text, uuid) to authenticated;
