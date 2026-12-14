-- A statement fills the days before her diary too (PLAN_DIARY_NEXT.md,
-- feature 2; founder, 14 Dec, option B).
--
-- 20270130 let a statement fill a day only from when the business joined the
-- diary, so a new woman's statement, almost all of it older than her diary,
-- could fill nothing. Now it may fill any day of its period up to 400 days
-- back, and those days show in her history, reports and spreadsheet.
--
-- What they do not do is count. A day from a statement before her diary
-- began (private.diary_start: the day she enrolled, or the first day she
-- wrote herself, if earlier) is history only:
--   * not for credit's sixty days (journal_days_kept);
--   * not for a reward, a milestone or the streak (day_kept_for_a_reward,
--     which every reward and payout path goes through);
--   * not in the sponsor's figures (impact_live_figures: days, money, mix)
--     nor in the console's participant list (campaign_participants).
-- Days from a statement after her diary began keep 20270130's rules (D7).

/** The first day of her diary: the day she enrolled, or the first day she wrote herself, if earlier. */
create function private.diary_start(p_entrepreneur_id uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select least((select (e.created_at at time zone 'America/Sao_Paulo')::date from public.entrepreneurs e where e.id = p_entrepreneur_id),
               (select min(d.day) from public.journal_days d where d.entrepreneur_id = p_entrepreneur_id and not d.from_statement))
$$;

/** A day that counts as part of her diary: anything she wrote, or a statement's day from her diary's first day on. */
create function private.day_in_her_diary(p_entrepreneur_id uuid, p_day date, p_from_statement boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not p_from_statement or p_day >= private.diary_start(p_entrepreneur_id)
$$;

/** The days of journal she has kept, in all: a statement's days before her diary do not count (credit's sixty days). */
create or replace function private.journal_days_kept(p_entrepreneur_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.journal_days d
   where d.entrepreneur_id = p_entrepreneur_id
     and private.day_in_her_diary(d.entrepreneur_id, d.day, d.from_statement)
$$;

/** As 20270130's, and a statement's day before her diary never counts for a reward. */
create or replace function private.day_kept_for_a_reward(p_entrepreneur_id uuid, p_day date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.journal_days j
     where j.entrepreneur_id = p_entrepreneur_id and j.day = p_day
       and (not j.from_statement
            or (j.day >= private.diary_start(p_entrepreneur_id)
                and exists (select 1
                              from public.entrepreneurs e
                              join auth.users u on u.id = e.profile_id
                              join public.program_participants p on p.email = lower(btrim(u.email))
                             where e.id = p_entrepreneur_id
                               and p.starts_on <= p_day
                               and (p.ends_on is null or p.ends_on >= p_day))))
  )
$$;

revoke execute on function private.diary_start(uuid) from public, anon, authenticated;
revoke execute on function private.day_in_her_diary(uuid, date, boolean) from public, anon, authenticated;

-- 20270130's business_record: a statement's day may now be any day of its
-- period up to 400 days back, not only from when the business joined.
CREATE OR REPLACE FUNCTION private.business_record(p_business_id uuid, p_message_id text, p_day date, p_entries jsonb, p_no_activity boolean, p_quiet_reason text, p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := private.sp_today();
  v_me uuid;
  v_sim boolean;
  v_import public.statement_imports%rowtype;
  v_line jsonb;
  v_n integer := 0;
  v_has_lines boolean;
begin
  if p_message_id is null or btrim(p_message_id) = '' then
    raise exception 'a journal line needs the message it came in' using errcode = '22023';
  end if;

  insert into public.whatsapp_inbound_events (message_id, outcome)
  values (p_message_id, case when p_import_id is null then 'journal' else 'statement' end)
  on conflict (message_id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate', 'message_id', p_message_id);
  end if;

  select b.entrepreneur_id, e.is_simulated
    into v_me, v_sim
    from public.diary_businesses b join public.entrepreneurs e on e.id = b.entrepreneur_id
   where b.id = p_business_id;
  if not found then
    raise exception 'no such business: %', p_business_id using errcode = 'P0002';
  end if;

  if p_import_id is null then
    if p_day is null or p_day not in (v_today, v_today - 1) then
      raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
    end if;
  else
    select * into v_import from public.statement_imports where id = p_import_id;
    if not found or v_import.business_id <> p_business_id then
      raise exception 'statement_not_found' using errcode = 'P0002';
    end if;
    if p_no_activity then
      raise exception 'a statement records lines, not a day without activity' using errcode = '22023';
    end if;
    if p_day is null or p_day > v_today or p_day < v_today - 400
       or p_day not between v_import.period_from and v_import.period_to then
      raise exception 'statement_day_out_of_range' using errcode = '22023';
    end if;
  end if;

  if jsonb_typeof(coalesce(p_entries, '[]'::jsonb)) <> 'array' then
    raise exception 'entries must be a list' using errcode = '22023';
  end if;
  v_has_lines := jsonb_array_length(coalesce(p_entries, '[]'::jsonb)) > 0;

  if p_no_activity and v_has_lines then
    raise exception 'a day with lines is not a day without activity' using errcode = '22023';
  end if;
  if not p_no_activity and not v_has_lines then
    raise exception 'nothing to record' using errcode = '22023';
  end if;
  if p_quiet_reason is not null and not p_no_activity then
    raise exception 'a reason for no activity needs no activity' using errcode = '22023';
  end if;

  if p_no_activity then
    if exists (select 1 from public.journal_entries
                where business_id = p_business_id and occurred_on = p_day and voided_at is null) then
      raise exception 'this day already has lines' using errcode = '22023';
    end if;
    -- Said twice, the later reason is the one she means. Her word makes the day hers.
    insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, quiet_reason, is_simulated)
    values (p_business_id, v_me, p_day, true, p_quiet_reason, coalesce(v_sim, false))
    on conflict (business_id, day) do update
      set no_activity = true, quiet_reason = coalesce(excluded.quiet_reason, public.diary_business_days.quiet_reason),
          from_statement = false;
  else
    for v_line in select * from jsonb_array_elements(p_entries) loop
      insert into public.journal_entries (
        entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, due_on, installments, category,
        sessions, message_id, is_simulated, statement_import_id
      ) values (
        v_me, p_business_id, p_day,
        v_line ->> 'kind',
        (v_line ->> 'amount_cents')::bigint,
        v_line ->> 'payment_method',
        (v_line ->> 'due_on')::date,
        coalesce((v_line ->> 'installments')::smallint, 1),
        v_line ->> 'category',
        (v_line ->> 'sessions')::smallint,
        p_message_id, v_sim, p_import_id
      );
      v_n := v_n + 1;
    end loop;
    -- A day she first said was quiet and then sold something was not quiet.
    -- A statement keeps a day as from_statement; a line she types makes it hers.
    insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, is_simulated, from_statement)
    values (p_business_id, v_me, p_day, false, coalesce(v_sim, false), p_import_id is not null)
    on conflict (business_id, day) do update
      set no_activity = false, quiet_reason = null,
          from_statement = public.diary_business_days.from_statement and excluded.from_statement;
    if p_import_id is not null then
      update public.statement_imports set lines_confirmed = lines_confirmed + v_n where id = p_import_id;
    end if;
  end if;

  return jsonb_build_object(
    'status', case when p_no_activity then 'no_activity' else 'recorded' end,
    'day', p_day,
    'lines', v_n
  );
end;
$function$;

-- 20270123's impact_live_figures, counting only days that are part of her diary.
CREATE OR REPLACE FUNCTION private.impact_live_figures(p_program_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_g public.programs%rowtype;
  v_sponsor text;
  v_today date := private.sp_today();
  v_from date;
  v_to date;
  v_out jsonb;
begin
  if p_program_id is null or not private.can_see_campaign(p_program_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_g from public.programs where id = p_program_id;
  select name into v_sponsor from public.sponsors where id = v_g.sponsor_id;
  v_from := greatest(coalesce(p_from, v_g.period_start), v_g.period_start);
  v_to := least(coalesce(p_to, v_today), coalesce(v_g.period_end, v_today), v_today);

  if v_from > v_to then
    return jsonb_build_object(
      'campaign', jsonb_build_object('id', v_g.id, 'name', v_g.name, 'sponsor_name', v_sponsor,
                                     'is_default', v_g.is_default, 'period_start', v_g.period_start,
                                     'period_end', v_g.period_end),
      'from', v_from, 'to', v_to, 'status', 'not_started', 'as_of', now());
  end if;

  with
  members as (select * from private.diary_members()),
  -- Who the campaign is about. A campaign: whoever was authorised in it and
  -- has signed up. EmpowerFI: whoever is EmpowerFI's on the last day.
  cohort as (
    select m.*
      from members m
     where case when v_g.is_default
                then private.program_on(m.id, v_to) = v_g.id
                else exists (select 1 from public.program_participants p
                              where p.program_id = v_g.id and p.email = private.email_of(m.id)
                                and p.starts_on <= v_to
                                and coalesce(private.participation_end(p.ends_on, p.program_id), 'infinity'::date) >= v_from)
           end
  ),
  days as (
    select d.entrepreneur_id, d.day, d.no_activity
      from public.journal_days d
      join members m on m.id = d.entrepreneur_id
     where d.day between v_from and v_to
       and private.program_on(d.entrepreneur_id, d.day) = v_g.id
       and private.day_in_her_diary(d.entrepreneur_id, d.day, d.from_statement)
  ),
  -- Everyone who recorded a day for this campaign, in or out of the cohort now.
  people as (
    select m.* from members m
     where m.id in (select id from cohort) or m.id in (select entrepreneur_id from days)
  ),
  started as (select distinct entrepreneur_id as id from days),
  kept as (select p.id, private.journal_days_kept(p.id) as n from people p),
  streaks as (
    select s.id, (select st.kept_days from private.journal_streak(s.id, v_to) st limit 1) as n from started s
  ),
  weeks as (
    select w::date as week_start
      from generate_series(date_trunc('week', v_from::timestamp), v_to::timestamp, interval '1 week') w
  ),
  goals as (
    select g.* from public.journal_goals g
     where g.entrepreneur_id in (select id from started)
       and g.week_start between date_trunc('week', v_from::timestamp)::date and v_to
  ),
  reminders as (
    select r.* from public.diary_reminders r
      join members m on m.id = r.entrepreneur_id
     where r.day between v_from and v_to and private.program_on(r.entrepreneur_id, r.day) = v_g.id
  ),
  checkins as (
    select c.* from public.diary_checkins c
      join members m on m.id = c.entrepreneur_id
     where c.day between v_from and v_to and private.program_on(c.entrepreneur_id, c.day) = v_g.id
  ),
  -- ---- business: only women who chose to be counted
  consenting as (select p.id from people p where private.has_consent(p.id, 'impact')),
  months as (
    select date_trunc('month', d.day)::date as month, d.entrepreneur_id, count(*) as recorded
      from days d where d.entrepreneur_id in (select id from consenting)
     group by 1, 2
  ),
  well as (select * from months where recorded >= 12),
  money as (
    select w.month, w.entrepreneur_id,
           coalesce(sum(j.amount_cents) filter (where j.kind = 'sale'), 0) as sales,
           coalesce(sum(j.amount_cents) filter (where j.kind = 'expense'), 0) as expenses
      from well w
      left join public.journal_entries j
        on j.entrepreneur_id = w.entrepreneur_id and j.voided_at is null
       and j.occurred_on >= w.month and j.occurred_on < (w.month + interval '1 month')::date
       and j.occurred_on between v_from and v_to
       and private.program_on(j.entrepreneur_id, j.occurred_on) = v_g.id
       and j.occurred_on >= private.diary_start(j.entrepreneur_id)
     group by 1, 2
  ),
  growth as (
    select cur.month, cur.entrepreneur_id, (cur.sales - prev.sales) * 10000.0 / prev.sales as bps
      from money cur join money prev
        on prev.entrepreneur_id = cur.entrepreneur_id and prev.month = (cur.month - interval '1 month')::date
     where prev.sales > 0
  ),
  mix as (
    select j.payment_method, sum(j.amount_cents) as cents, count(distinct j.entrepreneur_id) as women
      from public.journal_entries j
     where j.entrepreneur_id in (select id from consenting) and j.voided_at is null and j.kind = 'sale'
       and j.occurred_on between v_from and v_to
       and private.program_on(j.entrepreneur_id, j.occurred_on) = v_g.id
       and j.occurred_on >= private.diary_start(j.entrepreneur_id)
     group by 1
  )
  select jsonb_build_object(
    'campaign', jsonb_build_object('id', v_g.id, 'name', v_g.name, 'sponsor_name', v_sponsor,
                                   'is_default', v_g.is_default, 'period_start', v_g.period_start,
                                   'period_end', v_g.period_end),
    'from', v_from, 'to', v_to, 'status', 'live', 'as_of', now(),
    'min_group', 5,

    'participation', jsonb_build_object(
      'authorised', case when v_g.is_default then null else (
        select count(*) from public.program_participants p
         where p.program_id = v_g.id and p.starts_on <= v_to
           and coalesce(private.participation_end(p.ends_on, p.program_id), 'infinity'::date) >= v_from) end,
      'enrolled', (select count(*) from cohort),
      'started', (select count(*) from started),
      'active_7d', (select count(distinct entrepreneur_id) from days where day > v_to - 7),
      'days_recorded', (select count(*) from days),
      'quiet_days', (select count(*) from days where no_activity),
      -- An average or a median of fewer than five is one woman's habit: not shown.
      'days_per_week', (select case when (select count(*) from started) >= 5 then
                          round(count(*)::numeric / (select count(*) from started) / greatest((v_to - v_from + 1) / 7.0, 1), 1) end
                          from days),
      'median_streak', (select case when count(*) >= 5 then round(private.median(array_agg(n::numeric)), 1) end from streaks),
      'goals_set', (select count(*) from goals where status = 'set'),
      'goals_met', (select count(*) from goals where met_at is not null)
    ),

    'funnel', jsonb_build_array(
      jsonb_build_object('key', 'authorised', 'n', case when v_g.is_default then null else (
        select count(*) from public.program_participants p where p.program_id = v_g.id) end),
      jsonb_build_object('key', 'enrolled', 'n', (select count(*) from cohort)),
      jsonb_build_object('key', 'first_day', 'n', (select count(*) from started)),
      jsonb_build_object('key', 'kept_7', 'n', (select count(*) from kept where n >= 7)),
      jsonb_build_object('key', 'kept_30', 'n', (select count(*) from kept where n >= 30)),
      jsonb_build_object('key', 'kept_60', 'n', (select count(*) from kept where n >= 60))
    ),

    'weekly', (select coalesce(jsonb_agg(jsonb_build_object(
                 'week_start', w.week_start,
                 'days_recorded', (select count(*) from days d where d.day >= w.week_start and d.day < w.week_start + 7),
                 'women', (select count(distinct d.entrepreneur_id) from days d
                            where d.day >= w.week_start and d.day < w.week_start + 7)
               ) order by w.week_start), '[]'::jsonb) from weeks w),

    'reminders', jsonb_build_object(
      'sent', (select count(*) from reminders),
      'accepted', (select count(*) from reminders where outcome = 'accepted'),
      'opened', (select count(*) from reminders where opened_at is not null)
    ),

    'channels', jsonb_build_object(
      'form', (select count(*) from checkins where source = 'form'),
      'voice', (select count(*) from checkins where source = 'voice'),
      'text', (select count(*) from checkins where source = 'text'),
      'median_seconds', (select case when count(distinct entrepreneur_id) >= 5 then round(private.median(array_agg(seconds::numeric))) end
                           from checkins where seconds is not null)
    ),

    'business', jsonb_build_object(
      'consenting', (select count(*) from consenting),
      'of', (select count(*) from people),
      'well_recorded_days', 12,
      'months', (select coalesce(jsonb_agg(x order by x ->> 'month'), '[]'::jsonb) from (
        select case when count(*) >= 5 then jsonb_build_object(
                 'month', m.month, 'women', count(*), 'suppressed', false,
                 'median_sales_cents', round(private.median(array_agg(m.sales::numeric))),
                 'mean_sales_cents', round(avg(m.sales)),
                 'median_expenses_cents', round(private.median(array_agg(m.expenses::numeric))),
                 'total_sales_cents', sum(m.sales),
                 'positive_share_bps', round(count(*) filter (where m.sales > m.expenses) * 10000.0 / count(*)),
                 'median_growth_bps', (select case when count(*) >= 5 then round(private.median(array_agg(g.bps::numeric))) end
                                         from growth g where g.month = m.month),
                 'growth_women', (select count(*) from growth g where g.month = m.month))
               else jsonb_build_object('month', m.month, 'women', null, 'suppressed', true) end as x
          from money m group by m.month) months_out),
      'payment_mix', (select case when (select count(distinct j.entrepreneur_id) from public.journal_entries j
                                          where j.entrepreneur_id in (select id from consenting) and j.voided_at is null
                                            and j.kind = 'sale' and j.occurred_on between v_from and v_to
                                            and private.program_on(j.entrepreneur_id, j.occurred_on) = v_g.id) >= 5
                           then (select coalesce(jsonb_object_agg(x.payment_method, round(x.cents * 10000.0 / nullif(t.total, 0))), '{}'::jsonb)
                                   from mix x, (select sum(cents) as total from mix) t)
                      end)
    ),

    'segments', jsonb_build_object(
      'sector', private.impact_segment((select jsonb_agg(jsonb_build_object('key', coalesce(nullif(lower(btrim(p.sector)), ''), 'não informado'),
                                                                             'started', p.id in (select id from started)))
                                          from people p)),
      'state', private.impact_segment((select jsonb_agg(jsonb_build_object('key', coalesce(p.state, 'não informado'),
                                                                            'started', p.id in (select id from started)))
                                         from people p)),
      'formalization', private.impact_segment((select jsonb_agg(jsonb_build_object('key', coalesce(p.formalization, 'não informado'),
                                                                                    'started', p.id in (select id from started)))
                                                 from people p)),
      'finance_control', private.impact_segment((select jsonb_agg(jsonb_build_object('key', coalesce(p.finance_control, 'não informado'),
                                                                                      'started', p.id in (select id from started)))
                                                   from people p)),
      'age_range', private.impact_segment((select jsonb_agg(jsonb_build_object('key', coalesce(p.age_range, 'não informado'),
                                                                                'started', p.id in (select id from started)))
                                             from people p))
    )
  ) into v_out;
  return v_out;
end;
$function$;

-- 20270129's campaign_participants, counting only days that are part of her diary.
CREATE OR REPLACE FUNCTION public.campaign_participants(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_campaign_manager();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id,
             'email', p.email,
             'starts_on', p.starts_on,
             'ends_on', private.participation_end(p.ends_on, p.program_id),
             'ended_early', p.ends_on is not null,
             'joined_herself', p.joined_herself,
             'enrolled', e.id is not null,
             'name', e.display_name,
             'city', e.city,
             'state', e.state,
             'businesses', case when e.id is null then null else (
               select count(*) from public.diary_businesses b
                where b.entrepreneur_id = e.id and b.archived_at is null) end,
             'days_recorded', case when e.id is null then 0 else (
               select count(*) from public.journal_days d
                where d.entrepreneur_id = e.id and d.day >= p.starts_on
                  and private.day_in_her_diary(d.entrepreneur_id, d.day, d.from_statement)
                  and d.day <= coalesce(private.participation_end(p.ends_on, p.program_id), 'infinity'::date)) end
           ) order by p.email)
      from public.program_participants p
      left join auth.users u on lower(btrim(u.email)) = p.email
      left join public.entrepreneurs e on e.profile_id = u.id
     where p.program_id = p_program_id
  ), '[]'::jsonb);
end;
$function$;
