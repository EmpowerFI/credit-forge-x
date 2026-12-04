-- A sponsor's campaign counts its milestones from its first day.
--
-- Founder's decision, 04/12/2026. Until now a milestone in a sponsor's
-- campaign counted her streak from the day she joined it: a campaign that
-- starts on the 1st, with a live on the 8th for the 7-day milestone, would
-- reward a woman who began on the 5th on the 13th, after the live. Each
-- milestone now falls on a fixed day of the campaign, the same for everyone:
--
--   * the milestone of N days is read on the campaign's Nth day (period_start
--     + N - 1). She earns it if, from the campaign's first day to that day,
--     no week of the campaign (seven days counted from its first day) has
--     more than one open day she did not record -- the same one day of grace
--     a week as the streak. Days her business does not open are never missed.
--   * the days before she joined count like any other, so a woman who began
--     on the 5th misses the 7-day milestone, and the later ones too: each
--     milestone looks back to the campaign's first day.
--   * it is read when she records, on that day or any later one, so a grace
--     day taken on the milestone's last day still earns it on her next
--     record. "next" now says how many days are left to the milestone's day,
--     and leaves out the milestones she can no longer reach.
--
-- EmpowerFI's house campaign keeps the streak, unchanged. So does
-- "streak_days" in the diary. Rewards already earned are kept.
--
-- journal_progress is 20261208's, with only that changed.

/**
 * Whether, in a campaign window from p_start to p_end, she missed at most one
 * open day in each week counted from p_start. Only days before p_before
 * count as missed: today, not recorded yet, is still hers.
 */
create function private.campaign_window_kept(p_entrepreneur_id uuid, p_start date, p_end date, p_before date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (
    select 1
      from generate_series(p_start, p_end, interval '1 day') s(d),
           public.entrepreneurs e
     where e.id = p_entrepreneur_id
       and s.d::date < p_before
       and private.opens_on(coalesce(e.open_days, '{1,2,3,4,5,6,7}'), s.d::date)
       and not exists (select 1 from public.journal_days j
                        where j.entrepreneur_id = p_entrepreneur_id and j.day = s.d::date)
     group by (s.d::date - p_start) / 7
    having count(*) > 1)
$$;

/** The days she recorded in a campaign window. */
create function private.campaign_days_kept(p_entrepreneur_id uuid, p_start date, p_end date)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.journal_days
   where entrepreneur_id = p_entrepreneur_id and day between p_start and p_end
$$;

revoke execute on function private.campaign_window_kept(uuid, date, date, date), private.campaign_days_kept(uuid, date, date)
  from public, anon, authenticated;

create or replace function public.journal_progress(p_entrepreneur_id uuid, p_day date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_prog uuid;
  v_started date;
  v_kept integer;
  v_sim boolean;
  v_new jsonb;
  v_next jsonb;
  v_ids uuid[];
  v_codes text[];
  v_statuses text[];
  v_grant record;
  v_program public.programs%rowtype;
  v_sponsor text;
  v_streak integer;
  -- A sponsor's campaign: its first day, and the day the milestones are read on.
  v_start date;
  v_asof date := greatest(p_day, private.sp_today());
begin
  select * into v_program from public.programs where id = private.program_on(p_entrepreneur_id, p_day);
  if not v_program.is_default then
    select name into v_sponsor from public.sponsors where id = v_program.sponsor_id;
  end if;
  -- A campaign that offers no rewards: none to earn, none to aim at.
  if v_program.offers_rewards then
    select id into v_prog from public.reward_programme_versions
     where program_id = v_program.id order by version desc limit 1;
  end if;
  select s.started_on, s.kept_days into v_started, v_kept from private.journal_streak(p_entrepreneur_id, p_day) s;
  v_streak := v_kept;
  select e.is_simulated into v_sim from public.entrepreneurs e where e.id = p_entrepreneur_id;

  v_start := v_program.period_start;

  with earned as (
    insert into public.reward_grants (entrepreneur_id, program_id, code, programme_id, status, streak_started_on, kept_days, is_simulated)
    select p_entrepreneur_id, v_program.id, m.code, v_prog,
           case when m.kind = 'partner_benefit' then 'awaiting_consent' else 'granted' end,
           case when v_program.is_default then v_started else v_start end,
           case when v_program.is_default then v_kept
                else private.campaign_days_kept(p_entrepreneur_id, v_start, v_start + m.threshold_days - 1) end,
           coalesce(v_sim, false)
      from public.reward_milestones m
     where m.programme_id = v_prog
       and case when v_program.is_default
                then m.threshold_days <= v_kept and v_started is not null
                -- A sponsor's campaign: the milestone's day has come, and from the
                -- campaign's first day to it she missed at most one open day a week.
                else v_start + m.threshold_days - 1 <= v_asof
                     and private.campaign_window_kept(p_entrepreneur_id, v_start, v_start + m.threshold_days - 1,
                                                      v_start + m.threshold_days)
           end
    on conflict (entrepreneur_id, program_id, code) do nothing
    returning id, code, status
  )
  select coalesce(array_agg(id), '{}'), coalesce(array_agg(code), '{}'), coalesce(array_agg(status), '{}')
    into v_ids, v_codes, v_statuses
    from earned;

  for v_grant in
    select j.id, r.id as recipient_id
      from unnest(v_ids, v_codes, v_statuses) j (id, code, status)
      join public.reward_milestones m on m.programme_id = v_prog and m.code = j.code
      join public.passport_recipients r on r.code = m.recipient_code and r.active
     where j.status = 'awaiting_consent'
  loop
    begin
      perform private.share_propose(p_entrepreneur_id, v_grant.recipient_id, 'credit_offer',
                                    private.share_default_indicators(), 3, 30, v_grant.id, null);
    exception when sqlstate 'P0001' then
      null;  -- nothing_to_share: no month closed yet; staff propose it later.
    end;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
           'code', m.code, 'kind', m.kind, 'title', m.title, 'how_to_redeem', m.how_to_redeem,
           'redeem_url', m.redeem_url, 'sponsor_name', v_sponsor,
           'partner_name', m.partner_name, 'threshold_days', m.threshold_days, 'status', j.status)
           order by m.threshold_days), '[]'::jsonb)
    into v_new
    from unnest(v_codes, v_statuses) j (code, status)
    join public.reward_milestones m on m.programme_id = v_prog and m.code = j.code;

  select jsonb_build_object('code', m.code, 'title', m.title, 'kind', m.kind,
                            'threshold_days', m.threshold_days,
                            'days_left', case when v_program.is_default then m.threshold_days - v_kept
                                              else (v_start + m.threshold_days - 1) - v_asof end)
    into v_next
    from public.reward_milestones m
   where m.programme_id = v_prog
     and not exists (select 1 from public.reward_grants g
                      where g.entrepreneur_id = p_entrepreneur_id and g.program_id = v_program.id and g.code = m.code)
     -- A sponsor's campaign: only a milestone she can still reach, its day to come
     -- and no week of it already missed twice (today is still hers to record).
     and (v_program.is_default
          or (v_start + m.threshold_days - 1 > v_asof
              and private.campaign_window_kept(p_entrepreneur_id, v_start, v_start + m.threshold_days - 1,
                                               private.sp_today())))
   order by m.threshold_days
   limit 1;

  return jsonb_build_object(
    'streak_days', v_streak,
    'streak_started_on', v_started,
    'earned', v_new,
    'next', v_next
  );
end;
$$;
