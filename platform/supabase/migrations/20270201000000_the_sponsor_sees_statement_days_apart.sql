-- The sponsor sees the days confirmed from a bank statement apart from the
-- days written on the day (PLAN_DIARY_NEXT.md, feature 2, D7's third guard).
--
-- impact_live keeps every figure it had. Two are added, counted with the same
-- rule as days_recorded (a member's day, inside the period, while she was in
-- this campaign):
--   * participation.days_from_statement: how many of days_recorded came from
--     a statement;
--   * weekly[].from_statement: the same, week by week.
-- Days written on the day are days_recorded minus these. A statement never
-- fills a "no activity" day, so quiet_days are all written on the day.
--
-- Everything else is 20270125's impact_live as it was.

create or replace function public.impact_live(p_program_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_out jsonb := private.impact_live_figures(p_program_id, p_from, p_to);
  v_on jsonb;
  v_steps jsonb := '[]'::jsonb;
  v_from date;
  v_to date;
begin
  if v_out ->> 'status' = 'live' then
    v_from := (v_out ->> 'from')::date;
    v_to := (v_out ->> 'to')::date;
    with statement_days as (
      select d.day
        from public.journal_days d
        join private.diary_members() m on m.id = d.entrepreneur_id
       where d.from_statement
         and d.day between v_from and v_to
         and private.program_on(d.entrepreneur_id, d.day) = p_program_id
    )
    select jsonb_set(
             jsonb_set(v_out, '{participation,days_from_statement}', to_jsonb((select count(*) from statement_days))),
             '{weekly}',
             coalesce((select jsonb_agg(w || jsonb_build_object('from_statement',
                                 (select count(*) from statement_days s
                                   where s.day >= (w ->> 'week_start')::date and s.day < (w ->> 'week_start')::date + 7))
                               order by w ->> 'week_start')
                         from jsonb_array_elements(v_out -> 'weekly') w), '[]'::jsonb))
      into v_out;
  end if;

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
