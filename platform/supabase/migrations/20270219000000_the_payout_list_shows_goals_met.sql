-- Desafios: the console's payout list shows, for a campaign with its own goals,
-- how many of its required goals each woman met (decided 24/12/2026), in place
-- of the days kept, which only the old rule reads. Who is paid does not change:
-- completed still reads campaign_progress.done.

/** As 20270115's, with goals_met and goals_total (null for a campaign with no goals). */
create or replace function public.campaign_rewards_due(p_program_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_g public.programs%rowtype;
  v_today date := private.sp_today();
begin
  perform private.require_campaign_manager();
  select * into v_g from public.programs where id = p_program_id and not is_simulated;
  if not found then
    raise exception 'no_such_campaign' using errcode = 'P0002';
  end if;
  return (
    with prog as (select * from private.campaign_progress(p_program_id, v_today))
    select jsonb_build_object(
      'seats', v_g.seats,
      'taken', (select count(*) from public.program_participants where program_id = p_program_id),
      'reward_cents', v_g.reward_cents,
      'reward_currency', v_g.reward_currency,
      'reward_brl_approx_cents', v_g.reward_brl_approx_cents,
      'without_handle', (select count(*) from prog x where x.done
                          and not exists (select 1 from private.contavc_handles h where h.entrepreneur_id = x.entrepreneur_id)),
      'completed', (select count(*) from prog where done),
      'paid', (select count(*) from public.program_reward_payments where program_id = p_program_id),
      'paid_cents', (select coalesce(sum(amount_cents), 0) from public.program_reward_payments where program_id = p_program_id),
      'to_pay_cents', coalesce(v_g.reward_cents, 0) * (select count(*) from prog
                                                         where done and not exists (select 1 from public.program_reward_payments r
                                                                                     where r.participant_id = prog.participant_id)),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'participant_id', x.participant_id, 'email', x.email,
                 'name', e.display_name, 'city', e.city, 'state', e.state,
                 'enrolled', x.entrepreneur_id is not null,
                 'starts_on', x.starts_on, 'ends_on', x.ends_on, 'left_early', x.left_early,
                 'open_days', x.open_days, 'kept', x.kept, 'ended', x.ended, 'completed', x.done,
                 'paid_at', r.paid_at, 'paid_cents', r.amount_cents, 'paid_note', r.note,
                 'contavc', h.handle,
                 'goals_met', gs.met, 'goals_total', gs.total
               ) order by x.done desc, r.paid_at nulls first, x.kept desc, x.email)
          from prog x
          left join public.entrepreneurs e on e.id = x.entrepreneur_id
          left join public.program_reward_payments r on r.participant_id = x.participant_id
          left join private.contavc_handles h on h.entrepreneur_id = x.entrepreneur_id
          left join lateral (
            select count(*) filter (where s.met_on is not null)::integer as met, count(*)::integer as total
              from private.campaign_goal_status(p_program_id, x.entrepreneur_id, v_today) s
             where s.required
          ) gs on private.campaign_has_goals(p_program_id) and x.entrepreneur_id is not null), '[]'::jsonb)
    ));
end $$;

