-- WhatsApp onboarding at the top of a campaign's funnel.
--
-- Founder's request, 04/12/2026: before the diary, a campaign gathers women
-- in a WhatsApp onboarding. Two totals tell how many showed interest (the
-- initial onboarding) and how many went on to start the challenge (the final
-- one). EmpowerFI types them in the console; the diary does not count them
-- (the WhatsApp channel left the diary on 05/11/2026).
--
--   * programs gains the two totals and when and by whom they were typed.
--     Totals, never names: nothing about any woman is written down.
--   * campaign_onboarding / campaign_onboarding_set: the console reads and
--     types them, as a campaign manager (require_campaign_manager).
--   * impact_live keeps every figure it had and adds them: 'onboarding' with
--     the two totals, and two first steps in the funnel, so the sponsor and
--     the console read the same funnel. They show before the campaign starts
--     too, since the onboarding comes first.
--
-- impact_live is 20261212's, kept whole: it becomes
-- private.impact_live_figures, and the new public.impact_live adds the
-- onboarding to what it returns.

alter table public.programs
  add column whatsapp_interested integer check (whatsapp_interested between 0 and 1000000),
  add column whatsapp_onboarded integer check (whatsapp_onboarded between 0 and 1000000),
  add column whatsapp_counted_at timestamptz,
  add column whatsapp_counted_by uuid references auth.users (id) on delete set null,
  add constraint whatsapp_onboarded_were_interested
    check (whatsapp_onboarded is null or whatsapp_interested is null or whatsapp_onboarded <= whatsapp_interested);

-- 20261212's, under another name: it still checks who may see the campaign.
alter function public.impact_live(uuid, date, date) rename to impact_live_figures;
alter function public.impact_live_figures(uuid, date, date) set schema private;
revoke execute on function private.impact_live_figures(uuid, date, date) from public, anon, authenticated;

/** The onboarding totals of a campaign, as impact_live and the console show them. */
create function private.campaign_onboarding_of(p_program_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('interested', g.whatsapp_interested,
                            'onboarded', g.whatsapp_onboarded,
                            'counted_at', g.whatsapp_counted_at)
    from public.programs g
   where g.id = p_program_id
$$;
revoke execute on function private.campaign_onboarding_of(uuid) from public, anon, authenticated;

create function public.impact_live(p_program_id uuid, p_from date default null, p_to date default null)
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
  v_out := v_out || jsonb_build_object('onboarding', v_on);
  if v_out ? 'funnel' then
    v_out := jsonb_set(v_out, '{funnel}', v_steps || (v_out -> 'funnel'));
  end if;
  return v_out;
end;
$$;
revoke execute on function public.impact_live(uuid, date, date) from public, anon;
grant execute on function public.impact_live(uuid, date, date) to authenticated, service_role;

-- ------------------------------------------------------------------ for empowerfi-dashboard

/** The console: a campaign's onboarding totals. */
create function public.campaign_onboarding(p_program_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  if not exists (select 1 from public.programs where id = p_program_id) then
    raise exception 'campaign_not_found' using errcode = 'P0002';
  end if;
  return private.campaign_onboarding_of(p_program_id);
end;
$$;

/**
 * The console: types a campaign's onboarding totals. Null clears one. The
 * final cannot pass the initial: whoever finished it had shown interest.
 */
create function public.campaign_onboarding_set(p_program_id uuid, p_interested integer, p_onboarded integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  if not exists (select 1 from public.programs where id = p_program_id) then
    raise exception 'campaign_not_found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.programs where id = p_program_id and is_default) then
    raise exception 'house_campaign_is_fixed' using errcode = '22023';
  end if;
  if p_interested < 0 or p_onboarded < 0 or p_interested > 1000000 or p_onboarded > 1000000 then
    raise exception 'onboarding_count_invalid' using errcode = '22023';
  end if;
  if p_onboarded > p_interested then
    raise exception 'onboarded_over_interested' using errcode = '22023';
  end if;
  update public.programs
     set whatsapp_interested = p_interested,
         whatsapp_onboarded = p_onboarded,
         whatsapp_counted_at = now(),
         whatsapp_counted_by = auth.uid()
   where id = p_program_id;
  return private.campaign_onboarding_of(p_program_id);
end;
$$;

revoke execute on function public.campaign_onboarding(uuid), public.campaign_onboarding_set(uuid, integer, integer)
  from public, anon;
grant execute on function public.campaign_onboarding(uuid), public.campaign_onboarding_set(uuid, integer, integer)
  to authenticated;
