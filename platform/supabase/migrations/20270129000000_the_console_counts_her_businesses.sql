-- The console counts her businesses (feature 3, the console's part).
--
-- campaign_participants gains `businesses`: how many active businesses she
-- keeps in the diary, so the team sees who runs more than one. Null for a
-- woman who has not enrolled yet. Everything else is as 20261208 left it.
-- The sponsor view (impact_live) is untouched: what a sponsor sees is a
-- separate decision.

create or replace function public.campaign_participants(p_program_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id,
             'email', p.email,
             'starts_on', p.starts_on,
             'ends_on', private.participation_end(p.ends_on, p.program_id),
             'ended_early', p.ends_on is not null,
             'joined_herself', p.joined_herself,
             'enrolled', e.id is not null,
             'name', e.display_name,
             'city', e.city,
             'state', e.state,
             'businesses', case when e.id is null then null else (
               select count(*) from public.diary_businesses b
                where b.entrepreneur_id = e.id and b.archived_at is null) end,
             'days_recorded', case when e.id is null then 0 else (
               select count(*) from public.journal_days d
                where d.entrepreneur_id = e.id and d.day >= p.starts_on
                  and d.day <= coalesce(private.participation_end(p.ends_on, p.program_id), 'infinity'::date)) end
           ) order by p.email)
      from public.program_participants p
      left join auth.users u on lower(btrim(u.email)) = p.email
      left join public.entrepreneurs e on e.profile_id = u.id
     where p.program_id = p_program_id
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.campaign_participants(uuid) from public, anon;
grant execute on function public.campaign_participants(uuid) to authenticated, service_role;
