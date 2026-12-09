-- Her month as a spreadsheet.
--
-- Founder's request, 09/12/2026 (PLAN_DIARY_NEXT.md, feature 4): the woman
-- who registered a month can download it as a .csv that opens in Excel or
-- Google Sheets. The browser only formats the file. This function is the
-- gate, so the rule cannot be skipped by calling the database directly.
--
-- "Registered the month" (D1) is journal_month_status's rule: no calendar
-- week inside the month is missing more than one day. One difference, which
-- follows the founder's 06/12/2026 decision (20270126, a closed day counts as
-- kept): a day her business does not open counts as filled. Under
-- journal_month_status alone, a woman who closes two days a week could never
-- download a month.
--
-- Two more conditions:
--   * the month has ended. A month that is still running has not yet been
--     registered.
--   * she recorded at least one day in it. A month made only of closed days
--     holds nothing to download.
--
-- What the file holds:
--   * every line she wrote in the month, by the day it happened. A line in
--     instalments shows its whole amount, how many instalments and the first
--     due date.
--   * the days she marked as "no activity".
--   * the month's summary: diary_month_statement, the same figures as the
--     Reports screen. That summary counts money on the day it moves, so an
--     instalment can fall in another month. The file says so beside it.
-- Struck-through lines are left out, as everywhere else in the diary.

create function public.diary_month_export(p_period text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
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

  select e.open_days into v_week from public.entrepreneurs e where e.id = v_me;

  with calendar as (
    select d::date as day, date_trunc('week', d)::date as week
      from generate_series(v_first, v_last, interval '1 day') d
  ),
  kept as (
    select c.day, c.week,
           exists (select 1 from public.journal_days j where j.entrepreneur_id = v_me and j.day = c.day) as recorded,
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
               'sessions', e.sessions)
             order by e.occurred_on, e.recorded_at)
        from public.journal_entries e
       where e.entrepreneur_id = v_me and e.voided_at is null
         and e.occurred_on between v_first and v_last), '[]'::jsonb),
    'quiet_days', coalesce((
      select jsonb_agg(j.day order by j.day)
        from public.journal_days j
       where j.entrepreneur_id = v_me and j.no_activity
         and j.day between v_first and v_last), '[]'::jsonb),
    'summary', public.diary_month_statement(p_period)
  );
end $$;

revoke execute on function public.diary_month_export(text) from public, anon;
grant execute on function public.diary_month_export(text) to authenticated;
