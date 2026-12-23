-- Desafios: the notices on her phone about her campaign's goals (PLAN_EVOLUTION.md, phase 0, item 6).
--
-- Decided 23/12/2026:
--   goal_soon     -- a goal of things to do in the web app, not done yet,
--                    2 days before its day (or 1, if the first was missed);
--   goal_last     -- the same, on its day;
--   streak_broken -- the morning after her run of days broke, only while
--                    she can still meet the goal by its day.
-- At most one goal notice a day, the most pressing: a last day first, then a
-- broken run, then a goal two days off; required goals before optional ones.
-- From 9h in her time zone, like the MEI and Premium notices. The goal's
-- title, as the console wrote it, and nothing of hers. No switch of its own:
-- they are about the campaign she joined, and turning the diary's
-- notifications off on her phone stops them too.
-- Sent by diary-push in its fifteen-minute run, after the Premium notices.

create table public.diary_goal_alerts (
  id              uuid primary key default gen_random_uuid(),
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  program_id      uuid not null references public.programs (id) on delete cascade,
  code            text not null,
  kind            text not null check (kind in ('goal_soon', 'goal_last', 'streak_broken')),
  -- The goal's day for goal_soon/goal_last; the day the run broke for streak_broken.
  on_day          date not null,
  -- Her day when it was claimed: one goal notice a day.
  sent_on         date not null,
  claimed_at      timestamptz not null default now(),
  finished_at     timestamptz,
  outcome         text check (outcome in ('accepted', 'failed')),
  is_simulated    boolean not null default false,
  constraint one_goal_notice_per_occasion unique (entrepreneur_id, program_id, code, kind, on_day),
  constraint one_goal_notice_a_day unique (entrepreneur_id, sent_on)
);
alter table public.diary_goal_alerts enable row level security;
revoke all on public.diary_goal_alerts from public, anon, authenticated;

/**
 * The goal notices due now, claimed so none is sent twice. p_now is for
 * tests; the sender leaves it out.
 */
create function public.diary_goal_alert_claim(p_limit integer default 500, p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_claimed jsonb;
begin
  with women as (
    select e.id, e.is_simulated, w.today, private.program_on(e.id, w.today) as program_id
      from public.entrepreneurs e
      left join public.diary_reminder_settings s on s.entrepreneur_id = e.id
      cross join lateral (select (p_now at time zone coalesce(s.time_zone, 'America/Sao_Paulo'))::date as today) w
     where (p_now at time zone coalesce(s.time_zone, 'America/Sao_Paulo'))::time >= time '09:00'
       and exists (select 1 from public.push_subscriptions p where p.entrepreneur_id = e.id and p.disabled_at is null)
       and not exists (select 1 from public.diary_goal_alerts a where a.entrepreneur_id = e.id and a.sent_on = w.today)
  ),
  in_a_campaign as (
    select w.*
      from women w
      join public.programs g on g.id = w.program_id
     where not g.is_default and g.period_start <= w.today and private.campaign_has_goals(g.id)
  ),
  now_ as (
    select w.id, w.is_simulated, w.today, w.program_id, s.*
      from in_a_campaign w
      cross join lateral private.campaign_goal_status(w.program_id, w.id, w.today) s
  ),
  chosen as (
    -- Things to do in the web app: two days before the goal's day, and on it.
    select n.id, n.is_simulated, n.today, n.program_id, n.code, n.title, n.required, n.due_on,
           case when n.due_on = n.today then 'goal_last' else 'goal_soon' end as kind,
           n.due_on as on_day, n.pending[1] as action
      from now_ n
     where n.kind = 'actions' and n.met_on is null and n.due_on - n.today between 0 and 2
       and cardinality(n.pending) > 0
    union all
    -- A run that broke yesterday, while there is still time to make it again.
    select n.id, n.is_simulated, n.today, n.program_id, n.code, n.title, n.required, n.due_on,
           'streak_broken', n.today - 1, null
      from now_ n
      join private.campaign_goal_status(n.program_id, n.id, n.today - 1) y on y.code = n.code
     where n.kind = 'streak' and n.met_on is null and n.reachable
       and y.progress >= 1 and n.progress <= 1
  ),
  one_a_day as (
    select distinct on (c.id) c.*
      from chosen c
     where not exists (select 1 from public.diary_goal_alerts a
                        where a.entrepreneur_id = c.id and a.program_id = c.program_id
                          and a.code = c.code and a.kind = c.kind and a.on_day = c.on_day)
     order by c.id,
              case c.kind when 'goal_last' then 0 when 'streak_broken' then 1 else 2 end,
              not c.required, c.due_on, c.code
  ),
  limited as (
    select * from one_a_day order by id limit greatest(p_limit, 0)
  ),
  claimed as (
    insert into public.diary_goal_alerts (entrepreneur_id, program_id, code, kind, on_day, sent_on, is_simulated)
    select id, program_id, code, kind, on_day, today, is_simulated from limited
    on conflict do nothing
    returning id, entrepreneur_id, program_id, code, kind, on_day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'alert_id', c.id, 'kind', c.kind, 'title', l.title, 'due_on', l.due_on, 'action', l.action,
           'subscriptions', (select coalesce(jsonb_agg(jsonb_build_object(
                                      'id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]'::jsonb)
                               from public.push_subscriptions p
                              where p.entrepreneur_id = c.entrepreneur_id and p.disabled_at is null)
         )), '[]'::jsonb)
    into v_claimed
    from claimed c
    join limited l on l.id = c.entrepreneur_id and l.code = c.code and l.kind = c.kind;
  return v_claimed;
end;
$$;

/** What the push services answered for a notice: as diary_premium_alert_finished. */
create function public.diary_goal_alert_finished(p_alert_id uuid, p_results jsonb)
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
  update public.diary_goal_alerts
     set finished_at = now(), outcome = case when v_any then 'accepted' else 'failed' end
   where id = p_alert_id;
end;
$$;

revoke execute on function public.diary_goal_alert_claim(integer, timestamptz), public.diary_goal_alert_finished(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.diary_goal_alert_claim(integer, timestamptz), public.diary_goal_alert_finished(uuid, jsonb)
  to service_role;
