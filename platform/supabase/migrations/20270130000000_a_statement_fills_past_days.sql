-- A bank statement fills past days (PLAN_DIARY_NEXT.md, feature 2).
--
-- She uploads her bank's statement (OFX, read in her browser: the file never
-- reaches the server). The diary suggests each movement; she confirms which
-- are her business's, and only those become lines. Personal movements are
-- never sent.
--
-- What changes:
--
--   * A PAST DAY CAN BE WRITTEN, ONLY FROM A STATEMENT. "A day is written on
--     the day or the day after" (20261112) stays the rule for everything she
--     types. A line from a statement carries its import, and may fall on any
--     day of that import's period, from the day the business joined the diary
--     to today. The floor keeps a statement from making a credit history
--     older than her diary (no credit before sixty days, 20261123).
--   * EACH DAY KNOWS ITS ORIGIN. A business day, and her day, is
--     from_statement while only statement lines kept it. Anything she writes
--     herself on that day makes it hers.
--   * D7: A STATEMENT DAY COUNTS FOR A REWARD only once she was in a campaign
--     that day. Everywhere a reward is decided (the campaign's days, a
--     milestone's days, the streak), a statement day before she joined does
--     not count. That covers what a vault campaign pays on, too. Her
--     history, reports and spreadsheet show every day.
--   * statement_imports records each import: its business, format, bank,
--     period and how many movements were suggested and confirmed. No
--     description, no file, no third party's name is kept.

-- ---------------------------------------------------------------------------
-- An import, and where a line or a day came from
-- ---------------------------------------------------------------------------

create table public.statement_imports (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null,
  entrepreneur_id  uuid not null,
  format           text not null check (format in ('ofx', 'csv', 'pdf')),
  bank             text check (bank is null or char_length(bank) between 1 and 60),
  period_from      date not null,
  period_to        date not null,
  lines_suggested  integer not null check (lines_suggested between 0 and 5000),
  lines_confirmed  integer not null default 0 check (lines_confirmed >= 0),
  created_at       timestamptz not null default now(),
  constraint a_statement_period_is_ordered check (period_from <= period_to),
  foreign key (business_id, entrepreneur_id) references public.diary_businesses (id, entrepreneur_id) on delete cascade
);
create index statement_imports_of on public.statement_imports (entrepreneur_id, created_at desc);
alter table public.statement_imports enable row level security;
revoke all on table public.statement_imports from anon, authenticated;
grant all on table public.statement_imports to service_role;

alter table public.journal_entries
  add column statement_import_id uuid references public.statement_imports (id) on delete set null;
alter table public.diary_business_days add column from_statement boolean not null default false;
alter table public.journal_days add column from_statement boolean not null default false;

-- ---------------------------------------------------------------------------
-- Her day, from her businesses' days: from a statement only when every one of
-- them was. As 20270128's otherwise.
-- ---------------------------------------------------------------------------

create or replace function private.her_day_from_her_businesses(p_entrepreneur_id uuid, p_day date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
  v_quiet boolean;
  v_reason text;
  v_first timestamptz;
  v_sim boolean;
  v_statement boolean;
begin
  select count(*), bool_and(no_activity),
         case when bool_and(no_activity) then
           case when bool_and(quiet_reason = 'closed') then 'closed'
                when bool_or(quiet_reason = 'prepaid') then 'prepaid'
                when bool_or(quiet_reason = 'no_sales') then 'no_sales' end end,
         min(first_recorded_at), bool_or(is_simulated), bool_and(from_statement)
    into v_n, v_quiet, v_reason, v_first, v_sim, v_statement
    from public.diary_business_days where entrepreneur_id = p_entrepreneur_id and day = p_day;
  if v_n = 0 then
    delete from public.journal_days where entrepreneur_id = p_entrepreneur_id and day = p_day;
    return;
  end if;
  insert into public.journal_days (entrepreneur_id, day, no_activity, quiet_reason, first_recorded_at, is_simulated, from_statement)
  values (p_entrepreneur_id, p_day, v_quiet, v_reason, v_first, v_sim, v_statement)
  on conflict (entrepreneur_id, day) do update
    set no_activity = excluded.no_activity, quiet_reason = excluded.quiet_reason,
        from_statement = excluded.from_statement
  where (public.journal_days.no_activity, public.journal_days.quiet_reason, public.journal_days.from_statement)
        is distinct from (excluded.no_activity, excluded.quiet_reason, excluded.from_statement);
end $$;

-- A day written straight into journal_days is her first business's day, with its origin.
create or replace function private.her_day_is_her_first_business_day()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid;
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if tg_op = 'DELETE' then
    delete from public.diary_business_days where entrepreneur_id = old.entrepreneur_id and day = old.day;
    return null;
  end if;
  v_b := private.first_business(new.entrepreneur_id);
  insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, quiet_reason, first_recorded_at,
                                          is_simulated, from_statement)
  values (v_b, new.entrepreneur_id, new.day, new.no_activity, new.quiet_reason, new.first_recorded_at,
          coalesce(new.is_simulated, false), new.from_statement)
  on conflict (business_id, day) do update
    set no_activity = excluded.no_activity, quiet_reason = excluded.quiet_reason, from_statement = excluded.from_statement;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Writing a day: on the day, or a past one from a statement
-- ---------------------------------------------------------------------------

/**
 * 20270128's business_record, with the import a line came from. Without one,
 * every rule is as it was: today or yesterday. With one, the day may be any
 * day of the import's period, from the day the business joined the diary to
 * today; the import must be this business's; and only lines are recorded, not
 * a day without activity (a statement says what moved, not that nothing did).
 */
create function private.business_record(
  p_business_id uuid,
  p_message_id text,
  p_day date,
  p_entries jsonb,
  p_no_activity boolean,
  p_quiet_reason text,
  p_import_id uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_me uuid;
  v_sim boolean;
  v_since date;
  v_import public.statement_imports%rowtype;
  v_line jsonb;
  v_n integer := 0;
  v_has_lines boolean;
begin
  if p_message_id is null or btrim(p_message_id) = '' then
    raise exception 'a journal line needs the message it came in' using errcode = '22023';
  end if;

  insert into public.whatsapp_inbound_events (message_id, outcome)
  values (p_message_id, case when p_import_id is null then 'journal' else 'statement' end)
  on conflict (message_id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate', 'message_id', p_message_id);
  end if;

  select b.entrepreneur_id, e.is_simulated, (b.created_at at time zone 'America/Sao_Paulo')::date
    into v_me, v_sim, v_since
    from public.diary_businesses b join public.entrepreneurs e on e.id = b.entrepreneur_id
   where b.id = p_business_id;
  if not found then
    raise exception 'no such business: %', p_business_id using errcode = 'P0002';
  end if;

  if p_import_id is null then
    if p_day is null or p_day not in (v_today, v_today - 1) then
      raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
    end if;
  else
    select * into v_import from public.statement_imports where id = p_import_id;
    if not found or v_import.business_id <> p_business_id then
      raise exception 'statement_not_found' using errcode = 'P0002';
    end if;
    if p_no_activity then
      raise exception 'a statement records lines, not a day without activity' using errcode = '22023';
    end if;
    if p_day is null or p_day > v_today or p_day < v_since
       or p_day not between v_import.period_from and v_import.period_to then
      raise exception 'statement_day_out_of_range' using errcode = '22023';
    end if;
  end if;

  if jsonb_typeof(coalesce(p_entries, '[]'::jsonb)) <> 'array' then
    raise exception 'entries must be a list' using errcode = '22023';
  end if;
  v_has_lines := jsonb_array_length(coalesce(p_entries, '[]'::jsonb)) > 0;

  if p_no_activity and v_has_lines then
    raise exception 'a day with lines is not a day without activity' using errcode = '22023';
  end if;
  if not p_no_activity and not v_has_lines then
    raise exception 'nothing to record' using errcode = '22023';
  end if;
  if p_quiet_reason is not null and not p_no_activity then
    raise exception 'a reason for no activity needs no activity' using errcode = '22023';
  end if;

  if p_no_activity then
    if exists (select 1 from public.journal_entries
                where business_id = p_business_id and occurred_on = p_day and voided_at is null) then
      raise exception 'this day already has lines' using errcode = '22023';
    end if;
    -- Said twice, the later reason is the one she means. Her word makes the day hers.
    insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, quiet_reason, is_simulated)
    values (p_business_id, v_me, p_day, true, p_quiet_reason, coalesce(v_sim, false))
    on conflict (business_id, day) do update
      set no_activity = true, quiet_reason = coalesce(excluded.quiet_reason, public.diary_business_days.quiet_reason),
          from_statement = false;
  else
    for v_line in select * from jsonb_array_elements(p_entries) loop
      insert into public.journal_entries (
        entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, due_on, installments, category,
        sessions, message_id, is_simulated, statement_import_id
      ) values (
        v_me, p_business_id, p_day,
        v_line ->> 'kind',
        (v_line ->> 'amount_cents')::bigint,
        v_line ->> 'payment_method',
        (v_line ->> 'due_on')::date,
        coalesce((v_line ->> 'installments')::smallint, 1),
        v_line ->> 'category',
        (v_line ->> 'sessions')::smallint,
        p_message_id, v_sim, p_import_id
      );
      v_n := v_n + 1;
    end loop;
    -- A day she first said was quiet and then sold something was not quiet.
    -- A statement keeps a day as from_statement; a line she types makes it hers.
    insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, is_simulated, from_statement)
    values (p_business_id, v_me, p_day, false, coalesce(v_sim, false), p_import_id is not null)
    on conflict (business_id, day) do update
      set no_activity = false, quiet_reason = null,
          from_statement = public.diary_business_days.from_statement and excluded.from_statement;
    if p_import_id is not null then
      update public.statement_imports set lines_confirmed = lines_confirmed + v_n where id = p_import_id;
    end if;
  end if;

  return jsonb_build_object(
    'status', case when p_no_activity then 'no_activity' else 'recorded' end,
    'day', p_day,
    'lines', v_n
  );
end;
$$;

-- The six-argument form every caller already uses: a day she writes herself.
create or replace function private.business_record(
  p_business_id uuid,
  p_message_id text,
  p_day date,
  p_entries jsonb,
  p_no_activity boolean default false,
  p_quiet_reason text default null
)
returns jsonb
language sql security definer set search_path = ''
as $$
  select private.business_record(p_business_id, p_message_id, p_day, p_entries, p_no_activity, p_quiet_reason, null::uuid)
$$;

-- ---------------------------------------------------------------------------
-- The diary's calls
-- ---------------------------------------------------------------------------

/**
 * Opens an import for one of her businesses: what she uploaded, not its
 * content. Returns its id and the first day a line may fall on (the business
 * joined the diary that day), so the browser can say which movements are too
 * old before she confirms them.
 */
create function public.diary_statement_start(
  p_business_id uuid,
  p_format text,
  p_bank text,
  p_period_from date,
  p_period_to date,
  p_lines_suggested integer
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id, true);
  v_since date;
  v_id uuid;
begin
  if p_period_from is null or p_period_to is null or p_period_from > p_period_to
     or p_period_to > private.sp_today() + 1 then
    raise exception 'statement_period_invalid' using errcode = '22023';
  end if;
  select (created_at at time zone 'America/Sao_Paulo')::date into v_since from public.diary_businesses where id = v_b;
  insert into public.statement_imports (business_id, entrepreneur_id, format, bank, period_from, period_to, lines_suggested)
  values (v_b, v_me, p_format, nullif(btrim(left(p_bank, 60)), ''), p_period_from, p_period_to, coalesce(p_lines_suggested, 0))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'since', v_since, 'today', private.sp_today());
end $$;

/**
 * Records one day's confirmed movements from an import: the same lines and
 * rules as diary_record, on the movements' own day. Retrying a request
 * records nothing twice.
 */
create function public.diary_statement_record(
  p_import_id uuid,
  p_request_id uuid,
  p_day date,
  p_entries jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid;
  v_recorded jsonb;
begin
  if p_request_id is null then
    raise exception 'a record needs a request id' using errcode = '22023';
  end if;
  select business_id into v_b from public.statement_imports where id = p_import_id and entrepreneur_id = v_me;
  if not found then
    raise exception 'statement_not_found' using errcode = 'P0002';
  end if;
  perform private.diary_business(v_b, true);
  v_recorded := private.business_record(v_b, 'statement:' || p_request_id::text, p_day,
                                        coalesce(p_entries, '[]'::jsonb), false, null, p_import_id);
  return jsonb_build_object('recorded', v_recorded, 'summary', private.business_day_summary(v_b, p_day));
end $$;

-- ---------------------------------------------------------------------------
-- D7: where a reward is decided, a statement day counts once she was in a
-- campaign that day
-- ---------------------------------------------------------------------------

/** She kept this day for a reward: recorded by her, or from a statement while she was in a campaign. */
create function private.day_kept_for_a_reward(p_entrepreneur_id uuid, p_day date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.journal_days j
     where j.entrepreneur_id = p_entrepreneur_id and j.day = p_day
       and (not j.from_statement
            or exists (select 1
                         from public.entrepreneurs e
                         join auth.users u on u.id = e.profile_id
                         join public.program_participants p on p.email = lower(btrim(u.email))
                        where e.id = p_entrepreneur_id
                          and p.starts_on <= p_day
                          and (p.ends_on is null or p.ends_on >= p_day)))
  )
$$;

/** As 20270126's, with a day kept for a reward (D7) in place of any recorded day. */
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
           and exists (select 1 from days o where o.id = x.id and o.opens)
           and private.campaign_window_kept(x.eid, x.first_day, x.last_day, x.last_day + 1)
    from people x
$$;

/** As 20270126's, with a day kept for a reward (D7). */
create or replace function private.campaign_days_kept(p_entrepreneur_id uuid, p_start date, p_end date)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
    from generate_series(p_start, least(p_end, private.sp_today()), interval '1 day') s(d),
         public.entrepreneurs e
   where e.id = p_entrepreneur_id
     and (not private.opens_on(coalesce(e.open_days, '{1,2,3,4,5,6,7}'), s.d::date)
          or private.day_kept_for_a_reward(p_entrepreneur_id, s.d::date))
$$;

/** As 20270126's, with a day kept for a reward (D7) in place of any recorded day. */
create or replace function private.journal_streak(p_entrepreneur_id uuid, p_as_of date)
returns table (started_on date, kept_days integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_first date;
  v_day date;
  v_week date := null;
  v_missed integer := 0;
  v_open smallint[];
  -- Closed days walked through, counted once a day she recorded comes before them.
  v_closed integer := 0;
begin
  started_on := null;
  kept_days := 0;
  select min(day) into v_first from public.journal_days where entrepreneur_id = p_entrepreneur_id;
  if v_first is null or v_first > p_as_of then
    return next;
    return;
  end if;
  select open_days into v_open from public.entrepreneurs where id = p_entrepreneur_id;
  v_open := coalesce(v_open, '{1,2,3,4,5,6,7}');

  v_day := p_as_of;
  while v_day >= v_first loop
    if v_week is distinct from date_trunc('week', v_day)::date then
      v_week := date_trunc('week', v_day)::date;
      v_missed := 0;
    end if;
    if private.day_kept_for_a_reward(p_entrepreneur_id, v_day) then
      kept_days := kept_days + 1 + v_closed;
      v_closed := 0;
      started_on := v_day;
    elsif private.opens_on(v_open, v_day) then
      v_missed := v_missed + 1;
      exit when v_missed >= 2;
    else
      -- A closed day she did not record: kept, as the rule asks nothing of it.
      v_closed := v_closed + 1;
    end if;
    v_day := v_day - 1;
  end loop;
  return next;
end;
$$;

/** As 20270124's: who completes, and who is on track, read days kept for a reward (D7). */
create or replace function private.campaign_window_kept(p_entrepreneur_id uuid, p_start date, p_end date, p_before date)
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
       and not private.day_kept_for_a_reward(p_entrepreneur_id, s.d::date)
     group by (s.d::date - p_start) / 7
    having count(*) > 1)
$$;

/** As 20261222's, counting days kept for a reward (D7): what a vault campaign pays on. */
create or replace function private.campaign_cohort(p_program_id uuid, p_day date)
returns table (entrepreneur_id uuid, kept integer)
language sql stable security definer set search_path = ''
as $$
  select m.id,
         (select count(*)::integer from public.journal_days d
           where d.entrepreneur_id = m.id
             and d.day between g.period_start and least(p_day, coalesce(g.period_end, p_day))
             and private.program_on(m.id, d.day) = g.id
             and private.day_kept_for_a_reward(m.id, d.day))
    from private.diary_members() m
    join public.programs g on g.id = p_program_id
   where exists (select 1 from public.program_participants p
                  where p.program_id = g.id and p.email = private.email_of(m.id)
                    and p.starts_on <= p_day
                    and coalesce(private.participation_end(p.ends_on, p.program_id), 'infinity'::date) >= g.period_start)
$$;

/** As 20270109's, counting days kept for a reward (D7) in the open vault's branch. */
create or replace function private.vault_cohort(p_program_id uuid, p_day date)
returns table (entrepreneur_id uuid, kept integer, open_days integer, done boolean)
language sql stable security definer set search_path = ''
as $$
  select m.id,
         (select count(*)::integer from public.journal_days d
           where d.entrepreneur_id = m.id
             and d.day between g.period_start and least(p_day, coalesce(g.period_end, p_day))
             and private.day_kept_for_a_reward(m.id, d.day)),
         (select count(*)::integer from generate_series(g.period_start, coalesce(g.period_end, p_day), interval '1 day') s(day)
           where private.opens_on(e.open_days, s.day::date)),
         not exists (
           select 1 from generate_series(g.period_start, coalesce(g.period_end, p_day), interval '1 day') s(day)
            where private.opens_on(e.open_days, s.day::date)
              and (s.day::date > p_day
                   or not private.day_kept_for_a_reward(m.id, s.day::date)))
    from private.diary_members() m
    join public.entrepreneurs e on e.id = m.id
    join public.programs g on g.id = p_program_id
   where private.shares_impact(m.id)
     and not exists (select 1 from public.campaign_vaults v where v.program_id = p_program_id and v.mirror)
  union all
  select c.entrepreneur_id, c.kept, c.open_days, c.done
    from private.campaign_progress(p_program_id, p_day) c
   where exists (select 1 from public.campaign_vaults v where v.program_id = p_program_id and v.mirror)
     and c.entrepreneur_id is not null
     and not c.left_early
     and c.starts_on <= p_day
     and private.shares_impact(c.entrepreneur_id)
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke execute on function
  private.business_record(uuid, text, date, jsonb, boolean, text, uuid),
  private.business_record(uuid, text, date, jsonb, boolean, text),
  private.her_day_from_her_businesses(uuid, date),
  private.her_day_is_her_first_business_day(),
  private.day_kept_for_a_reward(uuid, date),
  private.campaign_progress(uuid, date),
  private.campaign_days_kept(uuid, date, date),
  private.journal_streak(uuid, date),
  private.campaign_window_kept(uuid, date, date, date),
  private.campaign_cohort(uuid, date),
  private.vault_cohort(uuid, date)
from public, anon, authenticated;

revoke execute on function
  public.diary_statement_start(uuid, text, text, date, date, integer),
  public.diary_statement_record(uuid, uuid, date, jsonb)
from public, anon;

grant execute on function
  public.diary_statement_start(uuid, text, text, date, date, integer),
  public.diary_statement_record(uuid, uuid, date, jsonb)
to authenticated;
