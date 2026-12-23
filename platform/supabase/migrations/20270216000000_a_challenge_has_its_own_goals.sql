-- A challenge has its own goals.
--
-- Founder's decisions, 23/12/2026 (PLAN_EVOLUTION.md, phase 0; first use:
-- the 30-day challenge of January 2027, D1 = 18/01/2027):
--
--   * Each campaign may have its own goals, set in the console. They change
--     from one challenge to the next, so none is written in code.
--   * Every goal is something she does in the web app and is read here, from
--     what the app saved: nothing is marked by hand.
--   * She completes the campaign when she meets every required goal by its
--     day. Points only show her progress; nothing is paid in part.
--   * "App installed" is having a login to the web app: signing up counts.
--   * In a run of days, a day her business does not open counts by itself,
--     as it does today (20270126).
--   * The goals lock on the campaign's first day.
--
-- A campaign with no goals keeps today's rule (days kept from its first day,
-- one missed open day a week). So every campaign running now is unchanged.
--
-- What the chain settles: campaign_progress.done still decides who completes,
-- and vault_cohort (the mirror vault) and campaign-attest read it, so the
-- vault pays exactly who completed the goals. The contract does not change.
--
-- The goal kinds (a closed list, no free SQL):
--
--   actions  every action listed, done by the goal's day. Actions:
--              signup     she has a login to the web app
--              pay_goal   her monthly pró-labore goal is set
--              open_days  she saved the days her business opens
--              reminder   she saved the time of her reminder
--              conexoes   her Conexões profile has what she offers and seeks
--   streak   N days in a row kept between the first day and the goal's day:
--            a day she recorded, or a day her business does not open. The
--            run needs at least one day she recorded. Starting again is
--            allowed while there is still time.
--
-- When each action was first done is new: diary_firsts keeps it, written by
-- the functions she already uses. What is already set is counted as done now.

-- ---------------------------------------------------------------------------
-- When she first did each thing
-- ---------------------------------------------------------------------------

create table public.diary_firsts (
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  kind            text not null check (kind in ('pay_goal', 'open_days', 'reminder', 'conexoes')),
  first_at        timestamptz not null default now(),
  primary key (entrepreneur_id, kind)
);
alter table public.diary_firsts enable row level security;
revoke all on public.diary_firsts from public, anon, authenticated;

/** She did this: the first time is kept, the later ones change nothing. */
create function private.diary_first(p_entrepreneur_id uuid, p_kind text)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.diary_firsts (entrepreneur_id, kind) values (p_entrepreneur_id, p_kind)
  on conflict do nothing
$$;

-- What is already set counts as done today.
insert into public.diary_firsts (entrepreneur_id, kind)
select distinct b.entrepreneur_id, 'pay_goal' from public.diary_businesses b
 where b.monthly_need_cents is not null
on conflict do nothing;
insert into public.diary_firsts (entrepreneur_id, kind)
select id, 'pay_goal' from public.entrepreneurs where monthly_need_cents is not null
on conflict do nothing;
-- Open days: only a week she changed from every day can be told apart.
insert into public.diary_firsts (entrepreneur_id, kind)
select distinct b.entrepreneur_id, 'open_days' from public.diary_businesses b
 where b.open_days is not null and b.open_days <> '{1,2,3,4,5,6,7}'::smallint[]
on conflict do nothing;
-- A reminder: only a time she changed from the 19:00 every row starts with.
insert into public.diary_firsts (entrepreneur_id, kind)
select entrepreneur_id, 'reminder' from public.diary_reminder_settings
 where enabled and remind_at <> '19:00'
on conflict do nothing;
insert into public.diary_firsts (entrepreneur_id, kind)
select distinct b.entrepreneur_id, 'conexoes'
  from public.match_profiles m join public.diary_businesses b on b.id = m.business_id
 where cardinality(m.offers) > 0 and cardinality(m.wants) > 0 and m.removed_at is null
on conflict do nothing;

/** As 20270128's, keeping the first time she saved her week. */
create or replace function public.diary_open_days_set(p_days integer[], p_business_id uuid default null)
returns smallint[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_days smallint[];
begin
  select array_agg(distinct d::smallint order by d::smallint) into v_days
    from unnest(coalesce(p_days, '{}')) d;
  if v_days is null or not (v_days <@ '{1,2,3,4,5,6,7}'::smallint[]) then
    raise exception 'open_days_invalid' using errcode = '22023';
  end if;
  update public.diary_businesses set open_days = v_days where id = v_b;
  perform private.diary_first(private.diary_me(), 'open_days');
  return v_days;
end $$;

/** As 20270128's, keeping the first time she set her pró-labore goal. */
create or replace function public.diary_monthly_need_set(p_cents bigint, p_business_id uuid default null)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
begin
  if p_cents is not null and p_cents not between 100 and 100000000 then
    raise exception 'monthly_need_out_of_range' using errcode = '22023';
  end if;
  update public.diary_businesses set monthly_need_cents = p_cents where id = v_b;
  if p_cents is not null then
    perform private.diary_first(private.diary_me(), 'pay_goal');
  end if;
  return p_cents;
end $$;

/** As 20261130's, keeping the first time she saved the time of her reminder. */
create or replace function public.diary_reminders_set(p_enabled boolean, p_remind_at time default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_s public.diary_reminder_settings%rowtype;
begin
  insert into public.diary_reminder_settings (entrepreneur_id, enabled, remind_at)
  values (v_me, coalesce(p_enabled, true), coalesce(p_remind_at, '19:00'))
  on conflict (entrepreneur_id) do update
    set enabled = coalesce(p_enabled, public.diary_reminder_settings.enabled),
        remind_at = coalesce(p_remind_at, public.diary_reminder_settings.remind_at),
        updated_at = now()
  returning * into v_s;
  if p_remind_at is not null and v_s.enabled then
    perform private.diary_first(v_me, 'reminder');
  end if;
  return jsonb_build_object('enabled', v_s.enabled, 'remind_at', to_char(v_s.remind_at, 'HH24:MI'));
end $$;

/** Her Conexões profile says what she offers and what she seeks. */
create function private.diary_first_conexoes()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if cardinality(new.offers) > 0 and cardinality(new.wants) > 0 and new.removed_at is null then
    perform private.diary_first(b.entrepreneur_id, 'conexoes')
       from public.diary_businesses b where b.id = new.business_id;
  end if;
  return null;
end $$;
create trigger her_conexoes_profile_is_filled
  after insert or update of offers, wants on public.match_profiles
  for each row execute function private.diary_first_conexoes();

/** The São Paulo day she first did it; signing up is her login's first day. Null when not yet. */
create function private.diary_first_on(p_entrepreneur_id uuid, p_kind text)
returns date
language sql stable security definer set search_path = ''
as $$
  select case p_kind
    when 'signup' then (select (u.created_at at time zone 'America/Sao_Paulo')::date
                          from public.entrepreneurs e join auth.users u on u.id = e.profile_id
                         where e.id = p_entrepreneur_id)
    else (select (f.first_at at time zone 'America/Sao_Paulo')::date
            from public.diary_firsts f where f.entrepreneur_id = p_entrepreneur_id and f.kind = p_kind)
  end
$$;

-- ---------------------------------------------------------------------------
-- A campaign's goals
-- ---------------------------------------------------------------------------

create table public.campaign_goals (
  program_id  uuid not null references public.programs (id) on delete cascade,
  position    smallint not null check (position between 1 and 20),
  code        text not null check (code ~ '^[a-z0-9_]{1,40}$'),
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  kind        text not null check (kind in ('actions', 'streak')),
  actions     text[] check (actions <@ '{signup,pay_goal,open_days,reminder,conexoes}'::text[]),
  streak_days integer check (streak_days between 2 and 365),
  -- The goal's day, counted from the campaign's first day (D1 = 1), inclusive.
  due_day     integer not null check (due_day between 1 and 366),
  points      integer not null default 0 check (points between 0 and 1000),
  required    boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (program_id, code),
  unique (program_id, position),
  check ((kind = 'actions' and cardinality(actions) >= 1 and streak_days is null)
      or (kind = 'streak' and actions is null and streak_days is not null and streak_days <= due_day))
);
alter table public.campaign_goals enable row level security;
revoke all on public.campaign_goals from public, anon, authenticated;

create function private.campaign_has_goals(p_program_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.campaign_goals where program_id = p_program_id)
$$;

/**
 * Where she stands on each goal of a campaign, as of p_day: the goal's day,
 * the day she met it (null if not), how far she is (actions done, or the
 * days of her current run) out of its target, and whether she can still meet
 * it -- today, not recorded yet, is still hers. For actions, the ones not
 * done yet (pending), so the diary can lead her to the next.
 */
create function private.campaign_goal_status(p_program_id uuid, p_entrepreneur_id uuid, p_day date)
returns table (code text, title text, kind text, points integer, required boolean, due_on date,
               met_on date, progress integer, target integer, reachable boolean, pending text[])
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_start date;
  v_open smallint[];
  r public.campaign_goals%rowtype;
  v_day date;
  v_kept boolean;
  v_recorded boolean;
  v_run integer;
  v_has_record boolean;
  v_today_pending boolean;
  v_dates date[];
begin
  select period_start into v_start from public.programs where id = p_program_id;
  select coalesce(e.open_days, '{1,2,3,4,5,6,7}') into v_open from public.entrepreneurs e where e.id = p_entrepreneur_id;
  v_open := coalesce(v_open, '{1,2,3,4,5,6,7}');
  for r in select * from public.campaign_goals g where g.program_id = p_program_id order by g.position loop
    code := r.code; title := r.title; kind := r.kind; points := r.points; required := r.required;
    due_on := v_start + r.due_day - 1;
    met_on := null;
    pending := null;
    if r.kind = 'actions' then
      select array_agg(private.diary_first_on(p_entrepreneur_id, a)) into v_dates from unnest(r.actions) a;
      target := cardinality(r.actions);
      progress := (select count(*)::integer from unnest(v_dates) d where d is not null and d <= p_day);
      pending := array(select a from unnest(r.actions) with ordinality t(a, n)
                        where v_dates[n] is null or v_dates[n] > p_day order by n);
      if progress = target then
        met_on := greatest(v_start, (select max(d) from unnest(v_dates) d));
        if met_on > due_on then
          met_on := null;
        end if;
      end if;
      reachable := met_on is not null or (p_entrepreneur_id is not null and p_day <= due_on);
    else
      target := r.streak_days;
      v_run := 0;
      v_has_record := false;
      v_today_pending := false;
      v_day := v_start;
      while v_day <= least(due_on, p_day) loop
        v_recorded := p_entrepreneur_id is not null and private.day_kept_for_a_reward(p_entrepreneur_id, v_day);
        v_kept := v_recorded or not private.opens_on(v_open, v_day);
        if v_kept then
          v_run := v_run + 1;
          v_has_record := v_has_record or v_recorded;
          if met_on is null and v_run >= r.streak_days and v_has_record then
            met_on := v_day;
          end if;
        elsif v_day = p_day then
          v_today_pending := true;
        else
          v_run := 0;
          v_has_record := false;
        end if;
        v_day := v_day + 1;
      end loop;
      progress := case when met_on is not null then r.streak_days else least(v_run, r.streak_days) end;
      reachable := met_on is not null
        or (p_day <= due_on
            and v_run + (due_on - p_day) + case when v_today_pending or p_day < v_start then 1 else 0 end
                >= r.streak_days);
    end if;
    return next;
  end loop;
end $$;

/** Every required goal met by its day, as of p_day. */
create function private.campaign_goals_met(p_program_id uuid, p_entrepreneur_id uuid, p_day date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (select 1 from private.campaign_goal_status(p_program_id, p_entrepreneur_id, p_day) s
                      where s.required and s.met_on is null)
$$;

/** She can still complete the campaign: by its goals, or else by today's rule. */
create function private.campaign_reachable(p_program_id uuid, p_entrepreneur_id uuid, p_until date, p_day date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when private.campaign_has_goals(p_program_id)
    then not exists (select 1 from private.campaign_goal_status(p_program_id, p_entrepreneur_id, p_day) s
                      where s.required and not s.reachable)
    else private.campaign_window_kept(p_entrepreneur_id,
                                      (select period_start from public.programs where id = p_program_id),
                                      p_until, p_day)
  end
$$;

/** As 20270130's: a campaign with goals is completed by meeting them. */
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
           private.day_kept_for_a_reward(x.eid, s.day::date) as recorded
      from people x
      cross join lateral generate_series(x.first_day, x.last_day, interval '1 day') s(day)
     where x.eid is not null
  )
  select x.id, x.email, x.eid, x.starts_on, x.last_day, x.left_early,
         (select count(*)::integer from days o where o.id = x.id),
         (select count(*)::integer from days o where o.id = x.id and (o.recorded or not o.opens) and o.day <= p_day),
         x.last_day < p_day,
         x.eid is not null and not x.left_early and x.last_day < p_day
           and case when private.campaign_has_goals(p_program_id)
                 then private.campaign_goals_met(p_program_id, x.eid, x.last_day)
                 else exists (select 1 from days o where o.id = x.id and o.opens)
                      and private.campaign_window_kept(x.eid, x.first_day, x.last_day, x.last_day + 1)
               end
    from people x
$$;

-- ---------------------------------------------------------------------------
-- The console sets them
-- ---------------------------------------------------------------------------

/** A campaign's goals, in order, and whether they are locked (its first day has come). */
create function public.campaign_goals(p_program_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  return jsonb_build_object(
    'locked', coalesce((select period_start <= private.sp_today() from public.programs where id = p_program_id), false),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', g.code, 'title', g.title, 'kind', g.kind, 'actions', g.actions,
               'streak_days', g.streak_days, 'due_day', g.due_day, 'points', g.points, 'required', g.required)
             order by g.position)
        from public.campaign_goals g where g.program_id = p_program_id), '[]'::jsonb));
end $$;

/**
 * Replaces a campaign's goals, before its first day only. An empty list
 * takes them away (back to today's rule). Each goal: title, kind, actions or
 * streak_days, due_day, points, required; the code is made from the order.
 */
create function public.campaign_goals_set(p_program_id uuid, p_goals jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_g public.programs%rowtype;
  v_n integer;
  x jsonb;
  i integer := 0;
begin
  perform private.require_campaign_manager();
  select * into v_g from public.programs where id = p_program_id and not is_simulated;
  if not found then
    raise exception 'no_such_campaign' using errcode = 'P0002';
  end if;
  if v_g.is_default then
    raise exception 'house_campaign_is_fixed' using errcode = '22023';
  end if;
  if v_g.period_start <= private.sp_today() then
    raise exception 'campaign_goals_locked' using errcode = '22023';
  end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) > 20 then
    raise exception 'campaign_goals_invalid' using errcode = '22023';
  end if;
  v_n := case when v_g.period_end is null then 366 else v_g.period_end - v_g.period_start + 1 end;
  delete from public.campaign_goals where program_id = p_program_id;
  for x in select value from jsonb_array_elements(p_goals) loop
    i := i + 1;
    if (x ->> 'due_day')::integer > v_n then
      raise exception 'goal_after_campaign' using errcode = '22023', detail = i::text;
    end if;
    begin
      insert into public.campaign_goals (program_id, position, code, title, kind, actions, streak_days,
                                         due_day, points, required)
      values (p_program_id, i, 'goal_' || i, btrim(x ->> 'title'), x ->> 'kind',
              case when x ->> 'kind' = 'actions'
                   then array(select distinct a from jsonb_array_elements_text(x -> 'actions') a order by a) end,
              case when x ->> 'kind' = 'streak' then (x ->> 'streak_days')::integer end,
              (x ->> 'due_day')::integer, coalesce((x ->> 'points')::integer, 0),
              coalesce((x ->> 'required')::boolean, true));
    exception when check_violation or not_null_violation or invalid_text_representation then
      raise exception 'campaign_goals_invalid' using errcode = '22023', detail = i::text;
    end;
  end loop;
  update public.programs set updated_at = now() where id = p_program_id;
  return public.campaign_goals(p_program_id);
end $$;

-- ---------------------------------------------------------------------------
-- The diary shows them
-- ---------------------------------------------------------------------------

/** As 20270125's, with the campaign's goals and her points when it has goals. */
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
             'on_track', c.done or (not c.ended and not c.left_early
                                    and private.campaign_reachable(v_program, v_me, c.ends_on, v_today)),
             'paid_at', (select r.paid_at from public.program_reward_payments r where r.participant_id = c.participant_id),
             'goals', case when private.campaign_has_goals(v_program) then (
               select jsonb_agg(jsonb_build_object(
                        'code', s.code, 'title', s.title, 'kind', s.kind, 'points', s.points,
                        'required', s.required, 'due_on', s.due_on, 'met', s.met_on is not null,
                        'progress', s.progress, 'target', s.target, 'reachable', s.reachable,
                        'pending', s.pending))
                 from private.campaign_goal_status(v_program, v_me, v_today) s) end)
      from private.campaign_progress(v_program, v_today) c
     where c.entrepreneur_id = v_me
     limit 1);
end $$;

/** As 20270125's: whether joining today can still earn the reward reads the goals too. */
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
             'reward_reachable', private.campaign_reachable(g.id, v_me, g.period_end, v_today),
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

-- ---------------------------------------------------------------------------
-- The sponsor sees, for each goal, how many met it or still can
-- ---------------------------------------------------------------------------

/** As 20270125's; a campaign with goals lists its goals in place of milestones. */
create or replace function private.campaign_on_track(p_program_id uuid, p_day date)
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
  status as (
    select w.eid, s.*
      from women w cross join lateral private.campaign_goal_status(p_program_id, w.eid, p_day) s
     where private.campaign_has_goals(p_program_id)
  ),
  goals as (
    select m.code, m.title, m.kind, m.threshold_days, g.period_start + m.threshold_days - 1 as on_day,
           (select count(*) from women w
             where private.campaign_window_kept(w.eid, g.period_start, g.period_start + m.threshold_days - 1,
                                                least(g.period_start + m.threshold_days, p_day)))::integer as apt,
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
           null, null
      from g where g.period_end is not null
  )
  select case when exists (select 1 from g) then jsonb_build_object(
    'women', (select count(*) from women),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', x.code, 'title', x.title, 'kind', x.kind, 'threshold_days', x.threshold_days,
               'on', x.on_day, 'past', x.on_day < p_day, 'apt', x.apt,
               'points', x.points, 'required', x.required,
               'reward_cents', case when x.kind = 'completion' then (select reward_cents from g) end)
             order by x.on_day, x.kind = 'completion')
        from goals x), '[]'::jsonb))
  end
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke execute on function
  private.diary_first(uuid, text),
  private.diary_first_conexoes(),
  private.diary_first_on(uuid, text),
  private.campaign_has_goals(uuid),
  private.campaign_goal_status(uuid, uuid, date),
  private.campaign_goals_met(uuid, uuid, date),
  private.campaign_reachable(uuid, uuid, date, date),
  private.campaign_progress(uuid, date),
  private.campaign_on_track(uuid, date)
  from public, anon, authenticated;

revoke execute on function public.campaign_goals(uuid), public.campaign_goals_set(uuid, jsonb) from public, anon;
grant execute on function public.campaign_goals(uuid), public.campaign_goals_set(uuid, jsonb) to authenticated, service_role;
