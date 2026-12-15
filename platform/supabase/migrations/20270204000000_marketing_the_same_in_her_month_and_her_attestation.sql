-- Marketing, the same in her month report as in her attestation.
--
-- Founder decision, 15 Dec 2026: marketing ("Divulgação") is a variable
-- expense by default, and a fixed one only when she spends about the same on
-- it month after month: in each of the last three complete months, within 10%
-- of the three months' average (private.marketing_is_steady, 20270203).
--
-- 20270203 judged it inside the attestation only. This moves the judgement into
-- one helper that both use, so the month report and the attestation never
-- disagree:
--   * private.marketing_is_fixed(business, month): the three complete months
--     up to that month (the month itself if it has ended, the three before it
--     while it runs), on the cash basis the month report uses.
--   * diary_month_statement gains 'marketing_fixed', for the month shown.
--   * diary_attestation asks the helper for the current month.
-- The helper reads every line of the business, statement lines included, as
-- the month report does: whether a cost comes every month is a fact about the
-- business, not about when she started the diary.

/**
 * Whether marketing is a fixed cost for this business in this month: steady
 * over the three complete months up to it. A month still running is judged
 * by the three before it.
 */
create function private.marketing_is_fixed(p_business_id uuid, p_month date)
returns boolean
language sql stable set search_path = ''
as $$
  with span as (
    select date_trunc('month', p_month)::date as m,
           case when private.sp_today() > (date_trunc('month', p_month) + interval '1 month - 1 day')::date then 0 else 1 end as skip
  ),
  months as (
    select (span.m - make_interval(months => g))::date as month
      from span, generate_series(span.skip, span.skip + 2) g
  ),
  spent as (
    select mo.month,
           (coalesce((select sum(e.amount_cents) from public.journal_entries e
                       where e.business_id = p_business_id and e.voided_at is null
                         and e.kind = 'expense' and e.category = 'marketing' and e.due_on is null
                         and date_trunc('month', e.occurred_on) = mo.month), 0)
          + coalesce((select sum(i.amount_cents) from public.journal_entries e
                       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
                       where e.business_id = p_business_id and e.voided_at is null
                         and e.kind = 'expense' and e.category = 'marketing' and e.due_on is not null
                         and date_trunc('month', i.due_on) = mo.month), 0))::bigint as cents
      from months mo
  )
  select private.marketing_is_steady(array_agg(s.cents)) from spent s
$$;

-- As 20270128's, with 'marketing_fixed'.
create or replace function public.diary_month_statement(p_period text default null, p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_first date;
  v_last date;
  v_to date;
  v_first_kept date;
begin
  if p_period is null then
    v_first := date_trunc('month', v_today)::date;
  elsif p_period ~ '^\d{4}-(0[1-9]|1[0-2])$' then
    v_first := to_date(p_period || '-01', 'YYYY-MM-DD');
  else
    raise exception 'period_invalid' using errcode = '22023';
  end if;
  if v_first > v_today then
    raise exception 'period_in_the_future' using errcode = '22023';
  end if;
  v_last := (v_first + interval '1 month - 1 day')::date;
  v_to := least(v_last, v_today);

  select min(d.day) into v_first_kept from public.diary_business_days d where d.business_id = v_b;

  return (
    with lines as (
      select e.kind, e.category, e.payment_method, e.amount_cents
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is null and e.occurred_on between v_first and v_to
      union all
      select e.kind, e.category, e.payment_method, i.amount_cents
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is not null and e.due_on <= v_to
         and i.due_on between v_first and v_to
    ),
    later as (
      select coalesce(sum(i.amount_cents) filter (where e.kind = 'sale'), 0) as receivable,
             coalesce(sum(i.amount_cents) filter (where e.kind = 'expense'), 0) as payable
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is not null and e.occurred_on <= v_to and i.due_on > v_to
    ),
    s as (
      select coalesce(sum(amount_cents) filter (where kind = 'sale'), 0) as sales,
             coalesce(sum(amount_cents) filter (where kind = 'expense' and category is distinct from 'withdrawal'), 0) as expenses,
             coalesce(sum(amount_cents) filter (where kind = 'expense' and category = 'withdrawal'), 0) as taken_home
        from lines
    ),
    pay as (select private.business_need(v_b) as cents),
    on_terms as (
      select e.kind,
             count(distinct e.id) as lines,
             sum(i.amount_cents) as total,
             coalesce(sum(i.amount_cents) filter (where i.due_on between v_first and v_to), 0) as in_month,
             coalesce(sum(i.amount_cents) filter (where i.due_on > v_to), 0) as after
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null and e.due_on is not null
         and e.occurred_on between v_first and v_to
         and (e.kind = 'sale' or e.category is distinct from 'withdrawal')
       group by e.kind
    )
    select jsonb_build_object(
      'period', to_char(v_first, 'YYYY-MM'),
      'first_day', v_first,
      'last_day', v_last,
      'to', v_to,
      'complete', v_today > v_last,
      'days_kept', (select count(*) from public.diary_business_days d
                     where d.business_id = v_b and d.day between v_first and v_to),
      'sales_cents', s.sales,
      'sales_by_method', coalesce((
        select jsonb_object_agg(m.payment_method, m.cents)
          from (select payment_method, sum(amount_cents) as cents from lines
                 where kind = 'sale' group by payment_method) m), '{}'::jsonb),
      'expenses_by_category', coalesce((
        select jsonb_agg(jsonb_build_object('category', c.category, 'group', private.journal_group(c.category), 'cents', c.cents)
                         order by c.cents desc)
          from (select category, sum(amount_cents) as cents from lines
                 where kind = 'expense' and category is distinct from 'withdrawal'
                 group by category) c), '[]'::jsonb),
      'marketing_fixed', private.marketing_is_fixed(v_b, v_first),
      'expenses_cents', s.expenses,
      'result_cents', s.sales - s.expenses,
      'salary_cents', pay.cents,
      'profit_cents', case when pay.cents is null then null else s.sales - s.expenses - pay.cents end,
      'taken_home_cents', s.taken_home,
      'sold_on_terms', (select jsonb_build_object('lines', t.lines, 'total_cents', t.total, 'in_month_cents', t.in_month, 'later_cents', t.after)
                          from on_terms t where t.kind = 'sale'),
      'bought_on_terms', (select jsonb_build_object('lines', t.lines, 'total_cents', t.total, 'in_month_cents', t.in_month, 'later_cents', t.after)
                            from on_terms t where t.kind = 'expense'),
      'receivable_cents', later.receivable,
      'payable_cents', later.payable,
      'months', coalesce((
        select jsonb_agg(to_char(m, 'YYYY-MM') order by m desc)
          from generate_series(date_trunc('month', coalesce(v_first_kept, v_today)),
                               date_trunc('month', v_today), interval '1 month') m), '[]'::jsonb)
    )
    from s, later, pay
  );
end $$;

-- As 20270203's, asking private.marketing_is_fixed.
create or replace function public.diary_attestation(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_since date;
  v_kept integer;
  v_issue integer;
  v_complete integer;
  v_issued_on date;
  v_completed_on date;
begin
  select a.issue, a.complete into v_issue, v_complete from private.attestation_days() a;
  v_since := private.diary_start(v_me);
  v_kept := private.journal_days_kept(v_me);

  -- The day her sixtieth (and ninetieth) day of diary fell on.
  select max(d.day) filter (where d.n = v_issue), max(d.day) filter (where d.n = v_complete)
    into v_issued_on, v_completed_on
    from (select j.day, row_number() over (order by j.day) as n
            from public.journal_days j
           where j.entrepreneur_id = v_me
             and private.day_in_her_diary(j.entrepreneur_id, j.day, j.from_statement)) d;

  return (
    with lines as (
      select date_trunc('month', e.occurred_on)::date as month, e.id, e.kind, e.category, e.payment_method, e.amount_cents
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is null and e.occurred_on between v_since and v_today
      union all
      select date_trunc('month', i.due_on)::date, e.id, e.kind, e.category, e.payment_method, i.amount_cents
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is not null and e.occurred_on >= v_since
         and i.due_on between v_since and v_today
    ),
    months as (
      select m::date as month from generate_series(date_trunc('month', v_since), date_trunc('month', v_today), interval '1 month') m
    ),
    by_month as (
      select mo.month,
             coalesce(sum(l.amount_cents) filter (where l.kind = 'sale'), 0) as sales,
             coalesce(sum(l.amount_cents) filter (where l.kind = 'expense' and l.category is distinct from 'withdrawal'), 0) as expenses
        from months mo left join lines l on l.month = mo.month
       group by mo.month
    ),
    -- How her clients pay most often: the sales she wrote down in the period, by line.
    sold as (
      select e.payment_method, count(*) as lines, sum(e.amount_cents) as cents
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null and e.kind = 'sale'
         and e.occurred_on between v_since and v_today
       group by e.payment_method
    ),
    spent as (
      select case when l.category = 'marketing'
                   and private.marketing_is_fixed(v_b, v_today)
                  then 'fixed' else private.expense_nature(l.category) end as nature,
             l.category, sum(l.amount_cents) as cents
        from lines l
       where l.kind = 'expense' and private.expense_nature(l.category) is not null
       group by l.category
    )
    select jsonb_build_object(
      'status', case when v_kept >= v_complete then 'complete' when v_kept >= v_issue then 'issued' else 'building' end,
      'days_kept', v_kept,
      'issue_days', v_issue,
      'complete_days', v_complete,
      'since', v_since,
      'to', v_today,
      'issued_on', v_issued_on,
      'completed_on', v_completed_on,
      'business', (select jsonb_build_object('name', b.name, 'sector', b.sector, 'city', b.city, 'state', b.state)
                     from public.diary_businesses b where b.id = v_b),
      'months', (select jsonb_agg(jsonb_build_object(
                   'period', to_char(bm.month, 'YYYY-MM'),
                   'complete', v_today > (bm.month + interval '1 month - 1 day')::date,
                   'days_kept', (select count(*) from public.diary_business_days d
                                  where d.business_id = v_b and d.day >= v_since
                                    and date_trunc('month', d.day) = bm.month),
                   'sales_cents', bm.sales,
                   'expenses_cents', bm.expenses,
                   'result_cents', bm.sales - bm.expenses) order by bm.month)
                   from by_month bm),
      'payment', (select jsonb_build_object('method', s.payment_method, 'lines', s.lines, 'cents', s.cents,
                                            'total_lines', (select sum(x.lines) from sold x))
                    from sold s order by s.lines desc, s.cents desc limit 1),
      'biggest_fixed', (select jsonb_build_object('category', s.category, 'cents', s.cents)
                          from spent s where s.nature = 'fixed' order by s.cents desc limit 1),
      'biggest_variable', (select jsonb_build_object('category', s.category, 'cents', s.cents)
                             from spent s where s.nature = 'variable' order by s.cents desc limit 1)
    )
  );
end $$;

revoke execute on function private.marketing_is_fixed(uuid, date) from public, anon, authenticated;
