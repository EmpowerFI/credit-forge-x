-- The month's .csv says where each line came from (PLAN_DIARY_NEXT.md,
-- feature 4's "Origem" column, which waited for feature 2): written by her,
-- or confirmed from a bank statement. diary_month_export gains one field per
-- line, from_statement; everything else is 20270128's function as it was.

-- 20270127's gate, for one business: its days, its open days, its lines.
create or replace function public.diary_month_export(p_period text, p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_first date;
  v_last date;
  v_week smallint[];
  v_check jsonb;
begin
  if p_period is null or p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'period_invalid' using errcode = '22023';
  end if;
  v_first := to_date(p_period || '-01', 'YYYY-MM-DD');
  v_last := (v_first + interval '1 month - 1 day')::date;

  v_week := private.business_open_days(v_b);

  with calendar as (
    select d::date as day, date_trunc('week', d)::date as week
      from generate_series(v_first, v_last, interval '1 day') d
  ),
  kept as (
    select c.day, c.week,
           exists (select 1 from public.diary_business_days j where j.business_id = v_b and j.day = c.day) as recorded,
           not private.opens_on(v_week, c.day) as closed
      from calendar c
  ),
  weeks as (
    select week, count(*) filter (where not recorded and not closed) as missing from kept group by week
  )
  select jsonb_build_object(
    'days', (select count(*) from kept),
    'recorded', (select count(*) from kept where recorded),
    'closed', (select count(*) from kept where closed and not recorded),
    'missing', (select count(*) from kept where not recorded and not closed),
    'worst_week_missing', (select coalesce(max(missing), 0) from weeks),
    'weeks_short', (select count(*) from weeks where missing > 1)
  ) into v_check
  from (select 1) one;

  v_check := v_check || jsonb_build_object('period', p_period, 'first_day', v_first, 'last_day', v_last);

  if v_today <= v_last then
    return v_check || jsonb_build_object('status', 'not_ended');
  end if;
  if (v_check ->> 'recorded')::integer = 0 or (v_check ->> 'worst_week_missing')::integer > 1 then
    return v_check || jsonb_build_object('status', 'not_kept');
  end if;

  return v_check || jsonb_build_object(
    'status', 'ok',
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
         and e.occurred_on between v_first and v_last), '[]'::jsonb),
    'quiet_days', coalesce((
      select jsonb_agg(j.day order by j.day)
        from public.diary_business_days j
       where j.business_id = v_b and j.no_activity
         and j.day between v_first and v_last), '[]'::jsonb),
    'summary', public.diary_month_statement(p_period, v_b)
  );
end $$;
