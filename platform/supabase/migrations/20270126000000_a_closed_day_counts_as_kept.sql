-- A closed day counts as kept.
--
-- Founder's report, 06/12/2026: the days her business does not open are not
-- counted in the challenge, though the rule does not ask her to record them.
-- They should count as recorded days too. Until now a closed day was only
-- never missed (20261218); it now also counts as kept:
--
--   * THE CHALLENGE (private.campaign_progress): "X of Y days" counts every
--     day of the campaign. A closed day counts once it has come, and so does
--     a day she recorded. Who completes does not change: it was already read
--     only on the days she opens.
--   * A MILESTONE'S DAYS (private.campaign_days_kept, what a grant keeps)
--     count closed days the same way.
--   * THE STREAK (private.journal_streak, "dias seguidos", and the house
--     campaign's milestones) counts a closed day inside it. A streak with no
--     recorded day in it is still none.
--
-- What the chain settles does not change. The attestation counts who is
-- `done`, and that rule is the same. The credit history and the impact
-- figures keep counting the days she really recorded (journal_days_kept,
-- days_recorded): a closed day carries no sales.

/**
 * As 20270125's, with every day of the campaign in open_days (the name is
 * kept for its readers). kept counts the days that have come and that she
 * recorded or her business did not open.
 */
create or replace function private.campaign_progress(p_program_id uuid, p_day date)
returns table (participant_id uuid, email text, entrepreneur_id uuid, starts_on date, ends_on date,
               left_early boolean, open_days integer, kept integer, ended boolean, done boolean)
language sql stable security definer set search_path = ''
as $$
  with people as (
    select p.id, p.email, p.starts_on, p.ends_on is not null as left_early, g.period_start as first_day,
           coalesce(private.participation_end(p.ends_on, p.program_id), p_day) as last_day,
           e.id as eid, coalesce(e.open_days, '{1,2,3,4,5,6,7}') as week
      from public.program_participants p
      join public.programs g on g.id = p.program_id
      left join auth.users u on lower(btrim(u.email)) = p.email
      left join public.entrepreneurs e on e.profile_id = u.id
     where p.program_id = p_program_id
  ),
  days as (
    select x.id, s.day::date as day, private.opens_on(x.week, s.day::date) as opens,
           exists (select 1 from public.journal_days d where d.entrepreneur_id = x.eid and d.day = s.day::date) as recorded
      from people x
      cross join lateral generate_series(x.first_day, x.last_day, interval '1 day') s(day)
     where x.eid is not null
  )
  select x.id, x.email, x.eid, x.starts_on, x.last_day, x.left_early,
         (select count(*)::integer from days o where o.id = x.id),
         (select count(*)::integer from days o where o.id = x.id and (o.recorded or not o.opens) and o.day <= p_day),
         x.last_day < p_day,
         x.eid is not null and not x.left_early and x.last_day < p_day
           and exists (select 1 from days o where o.id = x.id and o.opens)
           and private.campaign_window_kept(x.eid, x.first_day, x.last_day, x.last_day + 1)
    from people x
$$;
revoke execute on function private.campaign_progress(uuid, date) from public, anon, authenticated;

/** The days she kept in a campaign window: recorded, or her business closed. Only days that have come. */
create or replace function private.campaign_days_kept(p_entrepreneur_id uuid, p_start date, p_end date)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
    from generate_series(p_start, least(p_end, private.sp_today()), interval '1 day') s(d),
         public.entrepreneurs e
   where e.id = p_entrepreneur_id
     and (not private.opens_on(coalesce(e.open_days, '{1,2,3,4,5,6,7}'), s.d::date)
          or exists (select 1 from public.journal_days j
                      where j.entrepreneur_id = p_entrepreneur_id and j.day = s.d::date))
$$;
revoke execute on function private.campaign_days_kept(uuid, date, date) from public, anon, authenticated;

/**
 * As 20261218's, with a closed day she did not record counted as kept, not
 * just skipped -- inside the streak: from its first recorded day on.
 */
create or replace function private.journal_streak(p_entrepreneur_id uuid, p_as_of date)
returns table (started_on date, kept_days integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_first date;
  v_day date;
  v_week date := null;
  v_missed integer := 0;
  v_open smallint[];
  -- Closed days walked through, counted once a day she recorded comes before them.
  v_closed integer := 0;
begin
  started_on := null;
  kept_days := 0;
  select min(day) into v_first from public.journal_days where entrepreneur_id = p_entrepreneur_id;
  if v_first is null or v_first > p_as_of then
    return next;
    return;
  end if;
  select open_days into v_open from public.entrepreneurs where id = p_entrepreneur_id;
  v_open := coalesce(v_open, '{1,2,3,4,5,6,7}');

  v_day := p_as_of;
  while v_day >= v_first loop
    if v_week is distinct from date_trunc('week', v_day)::date then
      v_week := date_trunc('week', v_day)::date;
      v_missed := 0;
    end if;
    if exists (select 1 from public.journal_days where entrepreneur_id = p_entrepreneur_id and day = v_day) then
      kept_days := kept_days + 1 + v_closed;
      v_closed := 0;
      started_on := v_day;
    elsif private.opens_on(v_open, v_day) then
      v_missed := v_missed + 1;
      exit when v_missed >= 2;
    else
      -- A closed day she did not record: kept, as the rule asks nothing of it.
      v_closed := v_closed + 1;
    end if;
    v_day := v_day - 1;
  end loop;
  return next;
end;
$$;
