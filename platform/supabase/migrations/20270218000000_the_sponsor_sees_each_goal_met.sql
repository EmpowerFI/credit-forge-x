-- Desafios: the sponsor sees each goal met by its day, over who signed up and
-- who started, and who goes on after the campaign (PLAN_EVOLUTION.md, phase 0, item 7).
--
-- Decided 23/12/2026:
--   signed up (inscritas) -- in the campaign with an account in the diary, not left;
--   started (iniciantes)  -- of those, recorded at least one day from its first day;
--   continuity            -- recorded at least one day in days 1-7 after its last
--                            day, and in days 24-30; over who started and over
--                            who completed. Shown once each week is over.
-- campaign_on_track keeps every field it had (women = signed up, apt) and adds:
--   started; per goal and for completion, met (by its day) and met_started;
--   continuity.

/** As 20270216's, with met, started and continuity. */
create or replace function private.campaign_on_track(p_program_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with g as (
    select * from public.programs where id = p_program_id and not is_default
  ),
  women as (
    select distinct c.entrepreneur_id as eid, c.done
      from private.campaign_progress(p_program_id, p_day) c
     where c.entrepreneur_id is not null and not c.left_early
  ),
  started as (
    select w.eid, w.done
      from women w, g
     where exists (select 1 from generate_series(g.period_start, least(p_day, coalesce(g.period_end, p_day)), interval '1 day') d
                    where private.day_kept_for_a_reward(w.eid, d::date))
  ),
  status as (
    select w.eid, s.*
      from women w cross join lateral private.campaign_goal_status(p_program_id, w.eid, p_day) s
     where private.campaign_has_goals(p_program_id)
  ),
  -- Who has met every required goal so far: the campaign's completers once it is over.
  all_met as (
    select w.eid from women w
     where case when private.campaign_has_goals(p_program_id)
                then not exists (select 1 from status s where s.eid = w.eid and s.required and s.met_on is null)
                else w.done end
  ),
  goals as (
    select m.code, m.title, m.kind, m.threshold_days, g.period_start + m.threshold_days - 1 as on_day,
           (select count(*) from women w
             where private.campaign_window_kept(w.eid, g.period_start, g.period_start + m.threshold_days - 1,
                                                least(g.period_start + m.threshold_days, p_day)))::integer as apt,
           null::integer as met, null::integer as met_started,
           null::integer as points, null::boolean as required
      from g
      join lateral (select v.id from public.reward_programme_versions v
                     where v.program_id = g.id order by v.version desc limit 1) v on g.offers_rewards
      join public.reward_milestones m on m.programme_id = v.id
     where (g.period_end is null or g.period_start + m.threshold_days - 1 <= g.period_end)
       and not private.campaign_has_goals(p_program_id)
    union all
    select c.code, c.title, 'goal', c.due_day, g.period_start + c.due_day - 1,
           (select count(*) from status s
             where s.code = c.code and (s.met_on is not null or (s.due_on >= p_day and s.reachable)))::integer,
           (select count(*) from status s where s.code = c.code and s.met_on is not null)::integer,
           (select count(*) from status s where s.code = c.code and s.met_on is not null
                                            and s.eid in (select eid from started))::integer,
           c.points, c.required
      from g join public.campaign_goals c on c.program_id = g.id
    union all
    select 'campaign_completion', null, 'completion', g.period_end - g.period_start + 1, g.period_end,
           case when private.campaign_has_goals(p_program_id)
             then (select count(*) from women w
                    where not exists (select 1 from status s where s.eid = w.eid and s.required
                                        and s.met_on is null and not (s.due_on >= p_day and s.reachable)))
             else (select count(*) from women w
                    where private.campaign_window_kept(w.eid, g.period_start, g.period_end, least(g.period_end + 1, p_day)))
           end::integer,
           (select count(*) from all_met)::integer,
           (select count(*) from all_met where eid in (select eid from started))::integer,
           null, null
      from g where g.period_end is not null
  ),
  -- Who went on recording after the campaign: days 1-7 after it, and days 24-30.
  after as (
    select x.week, x.first_day, x.last_day, x.last_day < p_day as over,
           (select count(*) from started s
             where exists (select 1 from generate_series(x.first_day, x.last_day, interval '1 day') d
                            where private.day_kept_for_a_reward(s.eid, d::date)))::integer as of_started,
           (select count(*) from all_met a
             where exists (select 1 from generate_series(x.first_day, x.last_day, interval '1 day') d
                            where private.day_kept_for_a_reward(a.eid, d::date)))::integer as of_completed
      from g
      cross join lateral (values (7, g.period_end + 1, g.period_end + 7),
                                 (30, g.period_end + 24, g.period_end + 30)) x(week, first_day, last_day)
     where g.period_end is not null
  )
  select case when exists (select 1 from g) then jsonb_build_object(
    'women', (select count(*) from women),
    'started', (select count(*) from started),
    'completed', case when (select period_end from g) < p_day then (select count(*) from all_met) end,
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', x.code, 'title', x.title, 'kind', x.kind, 'threshold_days', x.threshold_days,
               'on', x.on_day, 'past', x.on_day < p_day, 'apt', x.apt,
               'met', x.met, 'met_started', x.met_started,
               'points', x.points, 'required', x.required,
               'reward_cents', case when x.kind = 'completion' then (select reward_cents from g) end)
             order by x.on_day, x.kind = 'completion')
        from goals x), '[]'::jsonb),
    'continuity', coalesce((
      select jsonb_agg(jsonb_build_object(
               'days', a.week, 'from', a.first_day, 'to', a.last_day, 'over', a.over,
               'of_started', case when a.over then a.of_started end,
               'of_completed', case when a.over then a.of_completed end)
             order by a.week)
        from after a), '[]'::jsonb))
  end
$$;
revoke execute on function private.campaign_on_track(uuid, date) from public, anon, authenticated;
