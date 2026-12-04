-- The campaign's reward counts from its first day, and who is on track.
--
-- Founder's decision, 04/12/2026, the day milestones began to count from a
-- campaign's first day (20270124): the rule is the same for every reward,
-- in money or not. The reward for completing a campaign is distributed when
-- the campaign ends (the vault's rule on Solana), so it is read over the
-- whole campaign, the same for everyone:
--
--   * WHO COMPLETES (private.campaign_progress). From the campaign's first
--     day to its last, no week of the campaign (seven days counted from its
--     first day) has more than one open day she did not record -- the
--     milestones' one day of grace a week. Until now it counted from the day
--     her participation started, with no grace. Days before she joined count
--     like any other; she still must not have left. The vault mirror's cohort
--     (vault_cohort) reads it, so the chain follows the same rule.
--   * THE DIARY says whether she can still receive it (on_track), and the
--     open campaigns say whether joining now still can.
--   * ON TRACK (impact_live, 'on_track'). For each milestone of the campaign,
--     and for completing it, how many of its women can still earn it -- or,
--     once its day is past, earned it. EmpowerFI's house campaign has none.
--
-- campaign_progress keeps its columns: open_days and kept now count the
-- whole campaign; starts_on is still the day she joined.

/**
 * Everyone in a campaign made in the dashboard, as of p_day: her window (the
 * campaign's first day to its last, or to the day she left), the days she
 * opens in it, how many she has recorded, and whether she has completed it:
 * the window over, she did not leave, and no week of the campaign with more
 * than one open day unrecorded.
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
  owed as (
    select x.id, s.day::date as day,
           exists (select 1 from public.journal_days d where d.entrepreneur_id = x.eid and d.day = s.day::date) as recorded
      from people x
      cross join lateral generate_series(x.first_day, x.last_day, interval '1 day') s(day)
     where x.eid is not null and private.opens_on(x.week, s.day::date)
  )
  select x.id, x.email, x.eid, x.starts_on, x.last_day, x.left_early,
         (select count(*)::integer from owed o where o.id = x.id),
         (select count(*)::integer from owed o where o.id = x.id and o.recorded and o.day <= p_day),
         x.last_day < p_day,
         x.eid is not null and not x.left_early and x.last_day < p_day
           and exists (select 1 from owed o where o.id = x.id)
           and private.campaign_window_kept(x.eid, x.first_day, x.last_day, x.last_day + 1)
    from people x
$$;
revoke execute on function private.campaign_progress(uuid, date) from public, anon, authenticated;

-- ------------------------------------------------------------------ the diary

/** As 20270115's, with the campaign's first day and whether she can still receive it. */
create or replace function public.diary_campaign_reward()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_today date := private.sp_today();
  v_program uuid := private.program_on(v_me, v_today);
  v_g public.programs%rowtype;
begin
  select * into v_g from public.programs where id = v_program and not is_default and not is_simulated;
  if not found or v_g.reward_cents is null then
    return null;
  end if;
  return (
    select jsonb_build_object(
             'campaign', v_g.name, 'reward_cents', v_g.reward_cents,
             'reward_currency', v_g.reward_currency, 'reward_brl_approx_cents', v_g.reward_brl_approx_cents,
             'from', v_g.period_start, 'until', c.ends_on,
             'open_days', c.open_days, 'kept', c.kept, 'completed', c.done,
             -- Today, not recorded yet, is still hers.
             'on_track', c.done or (not c.ended and not c.left_early
                                    and private.campaign_window_kept(v_me, v_g.period_start, c.ends_on, v_today)),
             'paid_at', (select r.paid_at from public.program_reward_payments r where r.participant_id = c.participant_id))
      from private.campaign_progress(v_program, v_today) c
     where c.entrepreneur_id = v_me
     limit 1);
end $$;

/** As 20270115's, with the first day, and whether joining today can still earn the reward. */
create or replace function public.diary_campaigns()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_email text := private.my_email();
  v_today date := private.sp_today();
begin
  if private.program_on(v_me, v_today) <> private.house_program() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', g.id, 'name', g.name, 'description', g.description, 'sponsor_name', s.name,
             'period_start', g.period_start, 'period_end', g.period_end, 'logo_path', g.logo_path, 'link_url', g.link_url,
             'offers_rewards', g.offers_rewards, 'reward_cents', g.reward_cents,
             'reward_currency', g.reward_currency, 'reward_brl_approx_cents', g.reward_brl_approx_cents,
             'reward_reachable', private.campaign_window_kept(v_me, g.period_start, g.period_end, v_today),
             'blocked_by', private.overlapping_campaign(v_email, v_today, g.period_end, null)
           ) order by g.period_end, g.name)
      from public.programs g join public.sponsors s on s.id = g.sponsor_id
     where g.enrolment = 'open' and not g.is_default and not g.is_simulated
       and v_today between g.period_start and g.period_end
       and not exists (select 1 from public.program_participants p where p.program_id = g.id and p.email = v_email)
       and (g.seats is null or (select count(*) from public.program_participants p where p.program_id = g.id) < g.seats)
  ), '[]'::jsonb);
end;
$$;

-- ------------------------------------------------------------------ on track

/**
 * A sponsor's campaign, as of p_day: its women (with a diary, who have not
 * left) and, for each milestone and for completing it, the day it falls on
 * and how many can still earn it -- or, its day past, earned it. Null for
 * EmpowerFI's house campaign.
 */
create function private.campaign_on_track(p_program_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with g as (
    select * from public.programs where id = p_program_id and not is_default
  ),
  women as (
    select distinct c.entrepreneur_id as eid
      from private.campaign_progress(p_program_id, p_day) c
     where c.entrepreneur_id is not null and not c.left_early
  ),
  goals as (
    select m.code, m.title, m.kind, m.threshold_days, g.period_start + m.threshold_days - 1 as on_day
      from g
      join lateral (select v.id from public.reward_programme_versions v
                     where v.program_id = g.id order by v.version desc limit 1) v on g.offers_rewards
      join public.reward_milestones m on m.programme_id = v.id
     where g.period_end is null or g.period_start + m.threshold_days - 1 <= g.period_end
    union all
    select 'campaign_completion', null, 'completion', g.period_end - g.period_start + 1, g.period_end
      from g where g.period_end is not null
  )
  select case when exists (select 1 from g) then jsonb_build_object(
    'women', (select count(*) from women),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', x.code, 'title', x.title, 'kind', x.kind, 'threshold_days', x.threshold_days,
               'on', x.on_day, 'past', x.on_day < p_day, 'apt', x.apt,
               'reward_cents', case when x.kind = 'completion' then (select reward_cents from g) end)
             order by x.on_day, x.kind = 'completion')
        from (select o.*,
                     (select count(*) from women w
                       where private.campaign_window_kept(w.eid, (select period_start from g), o.on_day,
                                                          least(o.on_day + 1, p_day)))::integer as apt
                from goals o) x), '[]'::jsonb))
  end
$$;
revoke execute on function private.campaign_on_track(uuid, date) from public, anon, authenticated;

/** As 20270123's, with who is on track for each of the campaign's rewards. */
create or replace function public.impact_live(p_program_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_out jsonb := private.impact_live_figures(p_program_id, p_from, p_to);
  v_on jsonb;
  v_steps jsonb := '[]'::jsonb;
begin
  if (v_out #>> '{campaign,is_default}')::boolean then
    return v_out;
  end if;
  v_on := private.campaign_onboarding_of(p_program_id);
  if v_on ->> 'interested' is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('key', 'whatsapp_interested', 'n', (v_on ->> 'interested')::integer));
  end if;
  if v_on ->> 'onboarded' is not null then
    v_steps := v_steps || jsonb_build_array(jsonb_build_object('key', 'whatsapp_onboarded', 'n', (v_on ->> 'onboarded')::integer));
  end if;
  v_out := v_out || jsonb_build_object('onboarding', v_on,
                                       'on_track', private.campaign_on_track(p_program_id, private.sp_today()));
  if v_out ? 'funnel' then
    v_out := jsonb_set(v_out, '{funnel}', v_steps || (v_out -> 'funnel'));
  end if;
  return v_out;
end;
$$;
revoke execute on function public.impact_live(uuid, date, date) from public, anon;
grant execute on function public.impact_live(uuid, date, date) to authenticated, service_role;
