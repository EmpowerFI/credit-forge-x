-- Diário Premium, phase 1 (PLAN_PREMIUM.md): the milestones of her campaign
-- that give Premium, so Desafios can show them as a reward to reach and Hoje
-- can offer what she has (her review of 20270206 in dev, 17/12/2026: "ficou
-- muito escondido").
--
-- public.diary_premium() gains 'milestones': for the campaign she is in today
-- (the house campaign included), the milestones of its latest version that
-- the console set to give Premium, each with whether she has earned it.

create or replace function public.diary_premium()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_today date := private.sp_today();
  v_program uuid := private.program_on(v_me, v_today);
begin
  return private.diary_premium(v_me, v_today)
         || jsonb_build_object(
              'offer', private.diary_premium_offer(),
              'milestones', coalesce((
                select jsonb_agg(jsonb_build_object(
                         'code', m.code, 'title', m.title, 'threshold_days', m.threshold_days, 'days', mc.days,
                         'earned', exists (select 1 from public.reward_grants rg
                                            where rg.entrepreneur_id = v_me and rg.program_id = v_program
                                              and rg.code = m.code and rg.status = 'granted'))
                       order by m.threshold_days)
                  from public.reward_programme_versions v
                  join public.reward_milestones m on m.programme_id = v.id
                  join public.diary_premium_milestone_comps mc on mc.program_id = v_program and mc.code = m.code
                 where v.program_id = v_program
                   and v.version = (select max(v2.version) from public.reward_programme_versions v2
                                     where v2.program_id = v_program)
              ), '[]'::jsonb));
end;
$$;
revoke execute on function public.diary_premium() from public, anon;
grant execute on function public.diary_premium() to authenticated;
