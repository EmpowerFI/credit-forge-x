-- More than one business.
--
-- Founder's request, 09/12/2026 (PLAN_DIARY_NEXT.md, feature 3): a woman with
-- more than one business records each one apart, so their money never mixes.
--
-- The shape, and why it is this one:
--
--   * public.diary_businesses: her businesses. Every woman has exactly one
--     "first" business, made for her when she enrols, and backfilled here for
--     everyone already enrolled. The name is diary_* because public.businesses
--     is the mobile app's marketplace listings, in this same database.
--
--   * journal_entries and private.journal_sessions gain business_id. A line
--     written without one (the WhatsApp channel, older browsers, fixtures,
--     the demo seed) goes to her first business. A composite foreign key
--     keeps a line inside the businesses of the woman it belongs to.
--
--   * public.diary_business_days: each business's days. public.journal_days
--     stays what it was, HER day, and is derived from it: a day is hers when
--     any of her businesses recorded it (D3), quiet only when every business
--     that recorded it was quiet. So the campaign, its rewards, the streak,
--     the reminders, the impact figures and the credit history, which all
--     read journal_days, need no change, and a woman with one business sees
--     exactly what she saw before. A day written straight into journal_days
--     (fixtures, the demo seed) is mirrored into her first business.
--
--   * Each business has its own profile: name, sector, city, how long it has
--     run, its CNPJ, the days it opens and the pay she wants from it. Her
--     first business's profile is mirrored onto public.entrepreneurs, where
--     every existing reader (credit, impact, the app) finds it. Her open days
--     there are the days ANY of her active businesses opens: the engagement
--     is hers, so the campaign asks her to record on a day one of them
--     opens, and a day none opens counts as closed.
--
--   * Each salary belongs to its business (D4). The credit path (journal_dre,
--     snapshot_counts, journal_cash and through them the month's checkin)
--     reads her first business only (D5). The sponsor's impact figures read
--     every business she has.
--
--   * Each diary function she calls gains an optional p_business_id. Without
--     it, it reads her first business, so a client that does not send one
--     keeps working through the release.
--
-- An archived business keeps its history and reports and takes no new lines.
-- Nothing deletes a business but deleting her account.

-- ---------------------------------------------------------------------------
-- Her businesses
-- ---------------------------------------------------------------------------

create table public.diary_businesses (
  id                 uuid primary key default gen_random_uuid(),
  entrepreneur_id    uuid not null references public.entrepreneurs(id) on delete cascade,
  -- The first business may have no name: the diary shows her sector, or "My business".
  name               text check (name is null or char_length(btrim(name)) between 1 and 60),
  sector             text,
  city               text check (city is null or char_length(city) <= 80),
  state              text check (state is null or state ~ '^[A-Z]{2}$'),
  months_operating   smallint check (months_operating is null or months_operating >= 0),
  formalization      text check (formalization in ('mei', 'cnpj', 'none')),
  open_days          smallint[] check (open_days is null or (cardinality(open_days) > 0 and open_days <@ '{1,2,3,4,5,6,7}'::smallint[])),
  monthly_need_cents bigint,
  is_first           boolean not null default false,
  is_simulated       boolean not null default false,
  created_at         timestamptz not null default now(),
  archived_at        timestamptz,
  unique (id, entrepreneur_id),
  check (not (is_first and archived_at is not null)),
  check (is_first or name is not null)
);
create unique index diary_businesses_one_first on public.diary_businesses (entrepreneur_id) where is_first;
create index diary_businesses_of on public.diary_businesses (entrepreneur_id);
alter table public.diary_businesses enable row level security;
revoke all on table public.diary_businesses from anon, authenticated;
grant all on table public.diary_businesses to service_role;

insert into public.diary_businesses
  (entrepreneur_id, name, sector, city, state, months_operating, formalization, open_days,
   monthly_need_cents, is_first, is_simulated, created_at)
select e.id, nullif(btrim(left(e.business_name, 60)), ''), e.business_sector, left(e.city, 80),
       case when e.state ~ '^[A-Z]{2}$' then e.state end, e.months_operating, e.formalization,
       nullif(e.open_days, '{}'), e.monthly_need_cents, true, coalesce(e.is_simulated, false), e.created_at
  from public.entrepreneurs e;

create function private.a_first_business_for_her()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.diary_businesses
    (entrepreneur_id, name, sector, city, state, months_operating, formalization, open_days,
     monthly_need_cents, is_first, is_simulated)
  values (new.id, nullif(btrim(left(new.business_name, 60)), ''), new.business_sector, left(new.city, 80),
          case when new.state ~ '^[A-Z]{2}$' then new.state end, new.months_operating, new.formalization,
          nullif(new.open_days, '{}'), new.monthly_need_cents, true, coalesce(new.is_simulated, false));
  return null;
end $$;

create trigger an_entrepreneur_has_a_first_business
after insert on public.entrepreneurs
for each row execute function private.a_first_business_for_her();

create function private.first_business(p_entrepreneur_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select b.id from public.diary_businesses b where b.entrepreneur_id = p_entrepreneur_id and b.is_first
$$;

-- The days a business opens.
create function private.business_open_days(p_business_id uuid)
returns smallint[]
language sql stable security definer set search_path = ''
as $$
  select b.open_days from public.diary_businesses b where b.id = p_business_id
$$;

-- The pay she wants from a business each month (D4).
create function private.business_need(p_business_id uuid)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select b.monthly_need_cents from public.diary_businesses b where b.id = p_business_id
$$;

-- Her open days: every day one of her active businesses opens. A business
-- that has not said its days opens every day, as a woman who had not did.
create function private.her_open_days(p_entrepreneur_id uuid)
returns smallint[]
language sql stable security definer set search_path = ''
as $$
  select case when bool_or(b.open_days is null) then null
              else (select array_agg(distinct d order by d)
                      from public.diary_businesses x, unnest(x.open_days) d
                     where x.entrepreneur_id = p_entrepreneur_id and x.archived_at is null) end
    from public.diary_businesses b
   where b.entrepreneur_id = p_entrepreneur_id and b.archived_at is null
$$;

-- Her record follows her businesses: the first one's profile, and the days
-- any of them opens. Written only from here and from her enrolment.
create function private.her_record_follows_her_businesses()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.is_first then
    update public.entrepreneurs e
       set business_name = coalesce(new.name, e.business_name), business_sector = new.sector,
           city = new.city, state = new.state, months_operating = new.months_operating,
           formalization = new.formalization, monthly_need_cents = new.monthly_need_cents
     where e.id = new.entrepreneur_id
       and (e.business_name, e.business_sector, e.city, e.state, e.months_operating, e.formalization, e.monthly_need_cents)
           is distinct from
           (coalesce(new.name, e.business_name), new.sector, new.city, new.state, new.months_operating, new.formalization, new.monthly_need_cents);
  end if;
  update public.entrepreneurs e set open_days = private.her_open_days(new.entrepreneur_id)
   where e.id = new.entrepreneur_id and e.open_days is distinct from private.her_open_days(new.entrepreneur_id);
  return null;
end $$;

create trigger her_record_follows_her_businesses
after insert or update on public.diary_businesses
for each row execute function private.her_record_follows_her_businesses();

-- A write straight onto her record (the app, a fixture, the demo seed) is her
-- first business's. Not the write above, made from a business.
create function private.her_record_is_her_first_business()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  update public.diary_businesses b
     set name = coalesce(nullif(btrim(left(new.business_name, 60)), ''), b.name),
         sector = new.business_sector, city = left(new.city, 80),
         state = case when new.state ~ '^[A-Z]{2}$' then new.state end,
         months_operating = new.months_operating, formalization = new.formalization,
         open_days = case when new.open_days is distinct from old.open_days then nullif(new.open_days, '{}') else b.open_days end,
         monthly_need_cents = new.monthly_need_cents
   where b.entrepreneur_id = new.id and b.is_first;
  return null;
end $$;

create trigger her_record_is_her_first_business
after update of business_name, business_sector, city, state, months_operating, formalization, open_days, monthly_need_cents
on public.entrepreneurs
for each row execute function private.her_record_is_her_first_business();

-- The signed-in woman's business: the one asked for, if it is hers, or her
-- first. A write refuses an archived business.
create function private.diary_business(p_business_id uuid, p_for_write boolean default false)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b public.diary_businesses%rowtype;
begin
  if p_business_id is null then
    select * into v_b from public.diary_businesses where entrepreneur_id = v_me and is_first;
  else
    select * into v_b from public.diary_businesses where id = p_business_id and entrepreneur_id = v_me;
  end if;
  if not found then
    raise exception 'no_such_business' using errcode = 'P0002';
  end if;
  if p_for_write and v_b.archived_at is not null then
    raise exception 'business_archived' using errcode = 'P0001';
  end if;
  return v_b.id;
end $$;

-- ---------------------------------------------------------------------------
-- Lines and sessions belong to a business
-- ---------------------------------------------------------------------------

alter table public.journal_entries add column business_id uuid;
update public.journal_entries j set business_id = b.id
  from public.diary_businesses b where b.entrepreneur_id = j.entrepreneur_id and b.is_first;

alter table private.journal_sessions add column business_id uuid;
update private.journal_sessions s set business_id = b.id
  from public.diary_businesses b where b.entrepreneur_id = s.entrepreneur_id and b.is_first;

-- A line or a session written without a business goes to her first one.
create function private.to_her_first_business()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.business_id is null then
    new.business_id := private.first_business(new.entrepreneur_id);
  end if;
  return new;
end $$;

create trigger a_line_belongs_to_a_business
before insert or update of business_id on public.journal_entries
for each row execute function private.to_her_first_business();

create trigger a_session_belongs_to_a_business
before insert or update of business_id on private.journal_sessions
for each row execute function private.to_her_first_business();

alter table public.journal_entries
  alter column business_id set not null,
  add constraint journal_entries_business_fkey foreign key (business_id, entrepreneur_id)
    references public.diary_businesses (id, entrepreneur_id) on delete cascade;
create index journal_entries_by_business_day on public.journal_entries (business_id, occurred_on);

alter table private.journal_sessions
  alter column business_id set not null,
  add constraint journal_sessions_business_fkey foreign key (business_id, entrepreneur_id)
    references public.diary_businesses (id, entrepreneur_id) on delete cascade;
create index journal_sessions_by_business_day on private.journal_sessions (business_id, day);

-- ---------------------------------------------------------------------------
-- Each business's days, and her day
-- ---------------------------------------------------------------------------

create table public.diary_business_days (
  business_id       uuid not null,
  entrepreneur_id   uuid not null,
  day               date not null,
  no_activity       boolean not null default false,
  quiet_reason      text,
  first_recorded_at timestamptz not null default now(),
  is_simulated      boolean not null default false,
  primary key (business_id, day),
  foreign key (business_id, entrepreneur_id) references public.diary_businesses (id, entrepreneur_id) on delete cascade
);
create index diary_business_days_of on public.diary_business_days (entrepreneur_id, day);
alter table public.diary_business_days enable row level security;
revoke all on table public.diary_business_days from anon, authenticated;
grant all on table public.diary_business_days to service_role;

insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, quiet_reason, first_recorded_at, is_simulated)
select b.id, d.entrepreneur_id, d.day, d.no_activity, d.quiet_reason, d.first_recorded_at, coalesce(d.is_simulated, false)
  from public.journal_days d join public.diary_businesses b on b.entrepreneur_id = d.entrepreneur_id and b.is_first;

-- Her day, from her businesses' days: hers when any of them recorded it;
-- quiet only when every one that recorded it was quiet. Closed only when all
-- of those were closed; otherwise the reason that says the most.
create function private.her_day_from_her_businesses(p_entrepreneur_id uuid, p_day date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
  v_quiet boolean;
  v_reason text;
  v_first timestamptz;
  v_sim boolean;
begin
  select count(*), bool_and(no_activity),
         case when bool_and(no_activity) then
           case when bool_and(quiet_reason = 'closed') then 'closed'
                when bool_or(quiet_reason = 'prepaid') then 'prepaid'
                when bool_or(quiet_reason = 'no_sales') then 'no_sales' end end,
         min(first_recorded_at), bool_or(is_simulated)
    into v_n, v_quiet, v_reason, v_first, v_sim
    from public.diary_business_days where entrepreneur_id = p_entrepreneur_id and day = p_day;
  if v_n = 0 then
    delete from public.journal_days where entrepreneur_id = p_entrepreneur_id and day = p_day;
    return;
  end if;
  insert into public.journal_days (entrepreneur_id, day, no_activity, quiet_reason, first_recorded_at, is_simulated)
  values (p_entrepreneur_id, p_day, v_quiet, v_reason, v_first, v_sim)
  on conflict (entrepreneur_id, day) do update
    set no_activity = excluded.no_activity, quiet_reason = excluded.quiet_reason
  where (public.journal_days.no_activity, public.journal_days.quiet_reason)
        is distinct from (excluded.no_activity, excluded.quiet_reason);
end $$;

create function private.a_business_day_makes_her_day()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform private.her_day_from_her_businesses(old.entrepreneur_id, old.day);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform private.her_day_from_her_businesses(new.entrepreneur_id, new.day);
  end if;
  return null;
end $$;

create trigger a_business_day_makes_her_day
after insert or update or delete on public.diary_business_days
for each row execute function private.a_business_day_makes_her_day();

-- A day written straight into journal_days, not through a business (the
-- demo seed, a fixture), is her first business's day. Only a statement's own
-- write is mirrored: the write above, made from a business day, is not.
create function private.her_day_is_her_first_business_day()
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
  insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, quiet_reason, first_recorded_at, is_simulated)
  values (v_b, new.entrepreneur_id, new.day, new.no_activity, new.quiet_reason, new.first_recorded_at, coalesce(new.is_simulated, false))
  on conflict (business_id, day) do update
    set no_activity = excluded.no_activity, quiet_reason = excluded.quiet_reason;
  return null;
end $$;

create trigger her_day_is_her_first_business_day
after insert or update or delete on public.journal_days
for each row execute function private.her_day_is_her_first_business_day();

-- ---------------------------------------------------------------------------
-- Writing a day, for a business
-- ---------------------------------------------------------------------------

-- journal_record's body, for one business. Its rules are unchanged; what
-- moved is that the day and its lines are the business's.
create function private.business_record(
  p_business_id uuid,
  p_message_id text,
  p_day date,
  p_entries jsonb,
  p_no_activity boolean default false,
  p_quiet_reason text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_me uuid;
  v_sim boolean;
  v_line jsonb;
  v_n integer := 0;
  v_has_lines boolean;
begin
  if p_message_id is null or btrim(p_message_id) = '' then
    raise exception 'a journal line needs the message it came in' using errcode = '22023';
  end if;

  insert into public.whatsapp_inbound_events (message_id, outcome)
  values (p_message_id, 'journal')
  on conflict (message_id) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate', 'message_id', p_message_id);
  end if;

  select b.entrepreneur_id, e.is_simulated into v_me, v_sim
    from public.diary_businesses b join public.entrepreneurs e on e.id = b.entrepreneur_id
   where b.id = p_business_id;
  if not found then
    raise exception 'no such business: %', p_business_id using errcode = 'P0002';
  end if;

  if p_day is null or p_day not in (v_today, v_today - 1) then
    raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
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
    -- Said twice, the later reason is the one she means.
    insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, quiet_reason, is_simulated)
    values (p_business_id, v_me, p_day, true, p_quiet_reason, coalesce(v_sim, false))
    on conflict (business_id, day) do update
      set no_activity = true, quiet_reason = coalesce(excluded.quiet_reason, public.diary_business_days.quiet_reason);
  else
    for v_line in select * from jsonb_array_elements(p_entries) loop
      insert into public.journal_entries (
        entrepreneur_id, business_id, occurred_on, kind, amount_cents, payment_method, due_on, installments, category,
        sessions, message_id, is_simulated
      ) values (
        v_me, p_business_id, p_day,
        v_line ->> 'kind',
        (v_line ->> 'amount_cents')::bigint,
        v_line ->> 'payment_method',
        (v_line ->> 'due_on')::date,
        coalesce((v_line ->> 'installments')::smallint, 1),
        v_line ->> 'category',
        (v_line ->> 'sessions')::smallint,
        p_message_id, v_sim
      );
      v_n := v_n + 1;
    end loop;
    -- A day she first said was quiet and then sold something was not quiet.
    insert into public.diary_business_days (business_id, entrepreneur_id, day, no_activity, is_simulated)
    values (p_business_id, v_me, p_day, false, coalesce(v_sim, false))
    on conflict (business_id, day) do update set no_activity = false, quiet_reason = null;
  end if;

  return jsonb_build_object(
    'status', case when p_no_activity then 'no_activity' else 'recorded' end,
    'day', p_day,
    'lines', v_n
  );
end;
$$;

-- The WhatsApp channel and every caller that names only her: her first business.
create or replace function public.journal_record(
  p_entrepreneur_id uuid,
  p_message_id text,
  p_day date,
  p_entries jsonb,
  p_no_activity boolean default false,
  p_quiet_reason text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.first_business(p_entrepreneur_id);
begin
  if v_b is null then
    raise exception 'no such entrepreneur: %', p_entrepreneur_id using errcode = 'P0002';
  end if;
  return private.business_record(v_b, p_message_id, p_day, p_entries, p_no_activity, p_quiet_reason);
end;
$$;

-- One business's day, as journal_day_summary told it for her.
create function private.business_day_summary(p_business_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'day', p_day,
    'quiet', coalesce((select no_activity from public.diary_business_days
                        where business_id = p_business_id and day = p_day), false),
    'quiet_reason', (select quiet_reason from public.diary_business_days
                      where business_id = p_business_id and day = p_day),
    'sales_cents', coalesce((select sum(amount_cents) from public.journal_entries
                              where business_id = p_business_id and occurred_on = p_day and kind = 'sale'
                                and voided_at is null), 0),
    'expenses_cents', coalesce((select sum(amount_cents) from public.journal_entries
                                 where business_id = p_business_id and occurred_on = p_day and kind = 'expense'
                                 and voided_at is null), 0),
    'week_kept', (select count(*) from public.diary_business_days
                   where business_id = p_business_id
                     and day between date_trunc('week', p_day)::date and p_day),
    'week_days', p_day - date_trunc('week', p_day)::date + 1
  )
$$;

create or replace function public.journal_day_summary(p_entrepreneur_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.business_day_summary(private.first_business(p_entrepreneur_id), p_day)
$$;

create function private.diary_after_record(p_entrepreneur_id uuid, p_day date, p_business_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$
  select jsonb_build_object(
    'summary', private.business_day_summary(p_business_id, p_day),
    'progress', public.journal_progress(p_entrepreneur_id, p_day),
    'goal', public.journal_goal_after_record(p_entrepreneur_id)
  )
$$;

drop function public.diary_record(uuid, date, jsonb, boolean, text, integer);
create function public.diary_record(
  p_request_id uuid,
  p_day date,
  p_entries jsonb default '[]'::jsonb,
  p_no_activity boolean default false,
  p_quiet_reason text default null,
  p_seconds integer default null,
  p_business_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id, true);
  v_recorded jsonb;
begin
  if p_request_id is null then
    raise exception 'a record needs a request id' using errcode = '22023';
  end if;
  v_recorded := private.business_record(v_b, 'web:' || p_request_id::text, p_day,
                                        coalesce(p_entries, '[]'::jsonb), p_no_activity, p_quiet_reason);
  if v_recorded ->> 'status' = 'duplicate' then
    return jsonb_build_object('recorded', v_recorded,
                              'summary', private.business_day_summary(v_b, p_day));
  end if;
  insert into public.diary_checkins (request_id, entrepreneur_id, day, source, seconds, is_simulated)
  select p_request_id, v_me, p_day, 'form',
         case when p_seconds between 0 and 3600 then p_seconds end, e.is_simulated
    from public.entrepreneurs e where e.id = v_me
  on conflict (request_id) do nothing;
  return jsonb_build_object('recorded', v_recorded) || private.diary_after_record(v_me, p_day, v_b);
end $$;

-- A correction stays in the business of the line it corrects.
create or replace function public.diary_correct_entry(p_entry_id uuid, p_entry jsonb, p_request_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_line public.journal_entries%rowtype;
  v_today date := private.sp_today();
  v_message text;
begin
  if p_request_id is null then
    raise exception 'a correction needs a request id' using errcode = '22023';
  end if;
  if p_entry is null or jsonb_typeof(p_entry) <> 'object' then
    raise exception 'a correction is one line' using errcode = '22023';
  end if;
  v_message := 'web:' || p_request_id::text;

  select * into v_line from public.journal_entries
   where id = p_entry_id and entrepreneur_id = v_me for update;
  if not found then
    raise exception 'no_such_line' using errcode = 'P0001';
  end if;

  -- Already done: the same request came back.
  if exists (select 1 from public.whatsapp_inbound_events where message_id = v_message) then
    return jsonb_build_object('status', 'duplicate', 'day', v_line.occurred_on,
                              'summary', private.business_day_summary(v_line.business_id, v_line.occurred_on));
  end if;

  if v_line.voided_at is not null then
    raise exception 'already_voided' using errcode = 'P0001';
  end if;
  if v_line.occurred_on not in (v_today - 1, v_today) then
    raise exception 'too_old_to_correct' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.checkins
              where entrepreneur_id = v_me and period = to_char(v_line.occurred_on, 'YYYY-MM')) then
    raise exception 'month_closed' using errcode = 'P0001';
  end if;

  update public.journal_entries set voided_at = now(), voided_by_message = v_message where id = v_line.id;
  perform private.business_record(v_line.business_id, v_message, v_line.occurred_on, jsonb_build_array(p_entry));

  return jsonb_build_object('status', 'corrected', 'day', v_line.occurred_on,
                            'summary', private.business_day_summary(v_line.business_id, v_line.occurred_on));
end $$;

create or replace function public.diary_void_entry(p_entry_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_line public.journal_entries%rowtype;
  v_today date := private.sp_today();
begin
  select * into v_line from public.journal_entries
   where id = p_entry_id and entrepreneur_id = v_me for update;
  if not found then
    raise exception 'no_such_line' using errcode = 'P0001';
  end if;
  if v_line.voided_at is not null then
    return jsonb_build_object('status', 'already_voided');
  end if;
  if v_line.occurred_on not in (v_today - 1, v_today) then
    raise exception 'too_old_to_correct' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.checkins
              where entrepreneur_id = v_me and period = to_char(v_line.occurred_on, 'YYYY-MM')) then
    raise exception 'month_closed' using errcode = 'P0001';
  end if;
  update public.journal_entries set voided_at = now(), voided_by_message = 'web:void' where id = v_line.id;
  return jsonb_build_object('status', 'voided', 'day', v_line.occurred_on,
                            'summary', private.business_day_summary(v_line.business_id, v_line.occurred_on));
end $$;

-- ---------------------------------------------------------------------------
-- Sessions already paid, for a business
-- ---------------------------------------------------------------------------

create function private.business_session_counts(p_business_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'day', p_day,
    'on_day', (select count(*) from private.journal_sessions
                where business_id = p_business_id and day = p_day),
    'sold', (select coalesce(sum(sessions), 0) from public.journal_entries
              where business_id = p_business_id and kind = 'sale' and voided_at is null),
    'delivered', (select count(*) from private.journal_sessions where business_id = p_business_id)
  )
$$;

create or replace function private.journal_session_counts(p_entrepreneur_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.business_session_counts(private.first_business(p_entrepreneur_id), p_day)
$$;

drop function public.diary_sessions(date);
create function public.diary_sessions(p_day date, p_business_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.business_session_counts(private.diary_business(p_business_id), p_day)
$$;

drop function public.diary_session_delivered(uuid, date, integer);
create function public.diary_session_delivered(p_request_id uuid, p_day date, p_seconds integer default null,
                                               p_business_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id, true);
  v_today date := private.sp_today();
  v_day_record jsonb;
begin
  if p_request_id is null then
    raise exception 'a session needs a request id' using errcode = '22023';
  end if;
  if p_day is null or p_day not in (v_today, v_today - 1) then
    raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
  end if;

  if not exists (select 1 from public.diary_business_days where business_id = v_b and day = p_day) then
    v_day_record := public.diary_record(p_request_id, p_day, '[]'::jsonb, true, 'prepaid', p_seconds, v_b);
  else
    update public.diary_business_days set quiet_reason = 'prepaid'
     where business_id = v_b and day = p_day and no_activity and quiet_reason is distinct from 'prepaid';
  end if;

  insert into private.journal_sessions (request_id, entrepreneur_id, business_id, day)
  values (p_request_id, v_me, v_b, p_day)
  on conflict (request_id) do nothing;

  return jsonb_build_object('recorded_day', v_day_record,
                            'sessions', private.business_session_counts(v_b, p_day));
end $$;

drop function public.diary_session_undo(date);
create function public.diary_session_undo(p_day date, p_business_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_today date := private.sp_today();
begin
  if p_day is null or p_day not in (v_today, v_today - 1) then
    raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
  end if;
  delete from private.journal_sessions
   where request_id = (select request_id from private.journal_sessions
                        where business_id = v_b and day = p_day
                        order by recorded_at desc limit 1);
  return private.business_session_counts(v_b, p_day);
end $$;

-- ---------------------------------------------------------------------------
-- Money, for a business
-- ---------------------------------------------------------------------------

-- private.journal_cash, for one business.
create function private.business_cash(p_business_id uuid, p_from date, p_to date)
returns table(kind text, category text, on_day date, amount_cents bigint)
language sql stable security definer set search_path = ''
as $$
  select e.kind, e.category, e.occurred_on, e.amount_cents
    from public.journal_entries e
   where e.business_id = p_business_id and e.voided_at is null
     and e.due_on is null and e.occurred_on between p_from and p_to
  union all
  select e.kind, e.category, i.due_on, i.amount_cents
    from public.journal_entries e
   cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
   where e.business_id = p_business_id and e.voided_at is null
     and e.due_on is not null and e.due_on <= p_to
     and i.due_on between p_from and p_to
$$;

create function private.business_cash_sums(p_business_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'sales_cents', coalesce(sum(c.amount_cents) filter (where c.kind = 'sale'), 0),
    'expenses_cents', coalesce(sum(c.amount_cents) filter (where c.kind = 'expense' and c.category is distinct from 'withdrawal'), 0),
    'taken_home_cents', coalesce(sum(c.amount_cents) filter (where c.kind = 'expense' and c.category = 'withdrawal'), 0))
    from private.business_cash(p_business_id, p_from, p_to) c
$$;

-- Her money, as every caller that names only her reads it: her first business (D5).
create or replace function private.journal_cash(p_entrepreneur_id uuid, p_from date, p_to date)
returns table(kind text, category text, on_day date, amount_cents bigint)
language sql stable security definer set search_path = ''
as $$
  select * from private.business_cash(private.first_business(p_entrepreneur_id), p_from, p_to)
$$;

create or replace function private.journal_cash_sums(p_entrepreneur_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.business_cash_sums(private.first_business(p_entrepreneur_id), p_from, p_to)
$$;

-- The month's accounts for credit read her first business (D5). Her days stay
-- hers: a day any business kept is a day of records.
create or replace function public.journal_dre(p_entrepreneur_id uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with first as (select private.first_business(p_entrepreneur_id) as id),
  lines as (
    select e.*, private.journal_group(e.category) as grp
      from public.journal_entries e, first
     where e.business_id = first.id and e.occurred_on between p_from and p_to
       and e.voided_at is null
  ),
  sums as (
    select
      coalesce(sum(amount_cents) filter (where kind = 'sale'), 0)                         as revenue,
      coalesce(sum(amount_cents) filter (where kind = 'sale' and payment_method = 'pix'), 0)         as rev_pix,
      coalesce(sum(amount_cents) filter (where kind = 'sale' and payment_method = 'cash'), 0)        as rev_cash,
      coalesce(sum(amount_cents) filter (where kind = 'sale' and payment_method = 'debit_card'), 0)  as rev_debit,
      coalesce(sum(amount_cents) filter (where kind = 'sale' and payment_method = 'credit_card'), 0) as rev_credit,
      coalesce(sum(amount_cents) filter (where kind = 'sale' and payment_method = 'voucher'), 0)     as rev_voucher,
      coalesce(sum(amount_cents) filter (where kind = 'sale' and payment_method = 'fiado'), 0)       as rev_fiado,
      coalesce(sum(amount_cents) filter (where grp = 'cogs'), 0)       as cogs,
      coalesce(sum(amount_cents) filter (where grp = 'opex'), 0)       as opex,
      coalesce(sum(amount_cents) filter (where grp = 'staff'), 0)      as staff,
      coalesce(sum(amount_cents) filter (where grp = 'withdrawal'), 0) as withdrawals,
      coalesce(sum(amount_cents) filter (where grp = 'investment'), 0) as investment,
      coalesce(sum(amount_cents) filter (where grp = 'financing'), 0)  as financing,
      coalesce(sum(amount_cents) filter (where category = 'fees'), 0)  as fees,
      count(distinct occurred_on) filter (where kind = 'sale')         as selling_days
    from lines
  ),
  days as (
    select count(*) as filled, count(*) filter (where no_activity) as quiet,
           count(*) filter (where no_activity and quiet_reason = 'closed') as closed
      from public.journal_days
     where entrepreneur_id = p_entrepreneur_id and day between p_from and p_to
  ),
  open_items as (
    select
      coalesce((select sum(i.amount_cents) from public.journal_entries e, first
                 cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
                 where e.business_id = first.id and e.occurred_on <= p_to and e.due_on is not null
                   and e.voided_at is null and e.kind = 'sale' and i.due_on > p_to), 0) as receivable,
      coalesce((select sum(i.amount_cents) from public.journal_entries e, first
                 cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
                 where e.business_id = first.id and e.occurred_on <= p_to and e.due_on is not null
                   and e.voided_at is null and e.kind = 'expense' and i.due_on > p_to), 0) as payable
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'days', p_to - p_from + 1,
    'days_filled', d.filled,
    'days_no_activity', d.quiet,
    'days_closed', d.closed,
    'selling_days', s.selling_days,
    'revenue_cents', s.revenue,
    'revenue_by_method', jsonb_build_object(
      'pix', s.rev_pix, 'cash', s.rev_cash, 'debit_card', s.rev_debit,
      'credit_card', s.rev_credit, 'voucher', s.rev_voucher, 'fiado', s.rev_fiado),
    'cogs_cents', s.cogs,
    'gross_result_cents', s.revenue - s.cogs,
    'opex_cents', s.opex,
    'staff_cents', s.staff,
    'result_cents', s.revenue - s.cogs - s.opex - s.staff,
    'withdrawals_cents', s.withdrawals,
    'retained_cents', s.revenue - s.cogs - s.opex - s.staff - s.withdrawals,
    'investment_cents', s.investment,
    'financing_cents', s.financing,
    'receivable_cents', o.receivable,
    'payable_cents', o.payable,
    'card_sales_cents', s.rev_debit + s.rev_credit + s.rev_voucher,
    'card_fees_cents', s.fees
  )
  from sums s, days d, open_items o
$$;

create or replace function private.snapshot_counts(p_entrepreneur_id uuid, p_period text)
returns table(records integer, voided integer)
language sql stable security definer set search_path = ''
as $$
  select count(*) filter (where voided_at is null)::integer,
         count(*) filter (where voided_at is not null)::integer
    from public.journal_entries
   where business_id = private.first_business(p_entrepreneur_id) and to_char(occurred_on, 'YYYY-MM') = p_period
$$;

-- The WhatsApp channel's list of today's and yesterday's lines: her first business, where it writes.
create or replace function public.journal_list(p_entrepreneur_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_lines jsonb;
  v_ids uuid[];
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'n', x.n, 'id', x.id, 'day', x.occurred_on, 'kind', x.kind, 'amount_cents', x.amount_cents,
           'payment_method', x.payment_method, 'category', x.category, 'due_on', x.due_on,
           'installments', x.installments) order by x.n), '[]'::jsonb),
         coalesce(array_agg(x.id order by x.n), '{}')
    into v_lines, v_ids
    from (select e.*, row_number() over (order by e.occurred_on, e.recorded_at, e.kind desc, e.id) as n
            from public.journal_entries e
           where e.business_id = private.first_business(p_entrepreneur_id)
             and e.occurred_on in (v_today - 1, v_today)
             and e.voided_at is null) x;

  insert into public.journal_listings (entrepreneur_id, entry_ids, listed_at)
  values (p_entrepreneur_id, v_ids, now())
  on conflict (entrepreneur_id) do update set entry_ids = excluded.entry_ids, listed_at = excluded.listed_at;

  return v_lines;
end;
$$;

-- ---------------------------------------------------------------------------
-- What she reads, for a business
-- ---------------------------------------------------------------------------

drop function public.diary_history(integer);
create function public.diary_history(p_days integer default 31, p_business_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with biz as (select private.diary_business(p_business_id) as id),
  span as (select private.sp_today() - least(greatest(coalesce(p_days, 31), 1), 400) + 1 as since),
  days as (
    select d.day, d.no_activity, d.quiet_reason
      from public.diary_business_days d, biz, span
     where d.business_id = biz.id and d.day >= span.since
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', days.day,
           'no_activity', days.no_activity,
           'quiet_reason', days.quiet_reason,
           'sessions', (select count(*) from private.journal_sessions s
                         where s.business_id = biz.id and s.day = days.day),
           'money', private.business_cash_sums(biz.id, days.day, days.day),
           'falling_due', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'kind', e.kind, 'category', e.category, 'payment_method', e.payment_method,
                      'amount_cents', i.amount_cents,
                      'instalment', i.k, 'installments', e.installments, 'from_day', e.occurred_on)
                    order by e.occurred_on, e.recorded_at, i.k)
               from public.journal_entries e
              cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
              where e.business_id = biz.id and e.voided_at is null
                and e.due_on is not null and e.occurred_on <> days.day
                and i.due_on = days.day), '[]'::jsonb),
           'later_cents', (
             select jsonb_build_object(
                      'sales', coalesce(sum(e.amount_cents - coalesce(i.today, 0)) filter (where e.kind = 'sale'), 0),
                      'expenses', coalesce(sum(e.amount_cents - coalesce(i.today, 0)) filter (where e.kind = 'expense'), 0))
               from public.journal_entries e
               left join lateral (
                 select sum(x.amount_cents) as today
                   from private.journal_instalments(e.amount_cents, e.installments, e.due_on) x
                  where x.due_on = days.day) i on true
              where e.business_id = biz.id and e.occurred_on = days.day
                and e.voided_at is null and e.due_on is not null),
           'entries', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', e.id, 'kind', e.kind, 'amount_cents', e.amount_cents,
                      'payment_method', e.payment_method, 'due_on', e.due_on,
                      'installments', e.installments, 'category', e.category,
                      'sessions', e.sessions,
                      'voided', e.voided_at is not null)
                    order by e.recorded_at)
               from public.journal_entries e
              where e.business_id = biz.id and e.occurred_on = days.day), '[]'::jsonb)
         ) order by days.day desc), '[]'::jsonb)
    from days, biz
$$;

-- Her days, not a business's: what the campaign counts (D3). Her week's dots
-- and her journey read these, in diary_history's shape, without the money.
create function public.diary_her_days(p_days integer default 7)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', d.day, 'no_activity', d.no_activity, 'quiet_reason', d.quiet_reason, 'entries', '[]'::jsonb)
         order by d.day desc), '[]'::jsonb)
    from public.journal_days d
   where d.entrepreneur_id = private.diary_me()
     and d.day >= private.sp_today() - least(greatest(coalesce(p_days, 7), 1), 400) + 1
$$;

drop function public.diary_month();
create function public.diary_month(p_business_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with biz as (select private.diary_business(p_business_id) as id),
  span as (select date_trunc('month', private.sp_today())::date as first, private.sp_today() as today),
  s as (select private.business_cash_sums(biz.id, span.first, span.today) as m from biz, span)
  select jsonb_build_object(
    'period', to_char(span.first, 'YYYY-MM'),
    'first_day', span.first,
    'today', span.today,
    'sales_cents', (s.m ->> 'sales_cents')::bigint,
    'expenses_cents', (s.m ->> 'expenses_cents')::bigint,
    'profit_cents', (s.m ->> 'sales_cents')::bigint - (s.m ->> 'expenses_cents')::bigint,
    'taken_home_cents', (s.m ->> 'taken_home_cents')::bigint,
    'days_kept', (select count(*) from public.diary_business_days d
                   where d.business_id = biz.id and d.day between span.first and span.today),
    'monthly_need_cents', private.business_need(biz.id)
  )
  from s, span, biz
$$;

drop function public.diary_month_export(text);
drop function public.diary_month_statement(text);
create function public.diary_month_statement(p_period text default null, p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_first date;
  v_last date;
  v_to date;
  v_first_kept date;
begin
  if p_period is null then
    v_first := date_trunc('month', v_today)::date;
  elsif p_period ~ '^\d{4}-(0[1-9]|1[0-2])$' then
    v_first := to_date(p_period || '-01', 'YYYY-MM-DD');
  else
    raise exception 'period_invalid' using errcode = '22023';
  end if;
  if v_first > v_today then
    raise exception 'period_in_the_future' using errcode = '22023';
  end if;
  v_last := (v_first + interval '1 month - 1 day')::date;
  v_to := least(v_last, v_today);

  select min(d.day) into v_first_kept from public.diary_business_days d where d.business_id = v_b;

  return (
    with lines as (
      select e.kind, e.category, e.payment_method, e.amount_cents
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is null and e.occurred_on between v_first and v_to
      union all
      select e.kind, e.category, e.payment_method, i.amount_cents
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is not null and e.due_on <= v_to
         and i.due_on between v_first and v_to
    ),
    later as (
      select coalesce(sum(i.amount_cents) filter (where e.kind = 'sale'), 0) as receivable,
             coalesce(sum(i.amount_cents) filter (where e.kind = 'expense'), 0) as payable
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is not null and e.occurred_on <= v_to and i.due_on > v_to
    ),
    s as (
      select coalesce(sum(amount_cents) filter (where kind = 'sale'), 0) as sales,
             coalesce(sum(amount_cents) filter (where kind = 'expense' and category is distinct from 'withdrawal'), 0) as expenses,
             coalesce(sum(amount_cents) filter (where kind = 'expense' and category = 'withdrawal'), 0) as taken_home
        from lines
    ),
    pay as (select private.business_need(v_b) as cents),
    on_terms as (
      select e.kind,
             count(distinct e.id) as lines,
             sum(i.amount_cents) as total,
             coalesce(sum(i.amount_cents) filter (where i.due_on between v_first and v_to), 0) as in_month,
             coalesce(sum(i.amount_cents) filter (where i.due_on > v_to), 0) as after
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null and e.due_on is not null
         and e.occurred_on between v_first and v_to
         and (e.kind = 'sale' or e.category is distinct from 'withdrawal')
       group by e.kind
    )
    select jsonb_build_object(
      'period', to_char(v_first, 'YYYY-MM'),
      'first_day', v_first,
      'last_day', v_last,
      'to', v_to,
      'complete', v_today > v_last,
      'days_kept', (select count(*) from public.diary_business_days d
                     where d.business_id = v_b and d.day between v_first and v_to),
      'sales_cents', s.sales,
      'sales_by_method', coalesce((
        select jsonb_object_agg(m.payment_method, m.cents)
          from (select payment_method, sum(amount_cents) as cents from lines
                 where kind = 'sale' group by payment_method) m), '{}'::jsonb),
      'expenses_by_category', coalesce((
        select jsonb_agg(jsonb_build_object('category', c.category, 'group', private.journal_group(c.category), 'cents', c.cents)
                         order by c.cents desc)
          from (select category, sum(amount_cents) as cents from lines
                 where kind = 'expense' and category is distinct from 'withdrawal'
                 group by category) c), '[]'::jsonb),
      'expenses_cents', s.expenses,
      'result_cents', s.sales - s.expenses,
      'salary_cents', pay.cents,
      'profit_cents', case when pay.cents is null then null else s.sales - s.expenses - pay.cents end,
      'taken_home_cents', s.taken_home,
      'sold_on_terms', (select jsonb_build_object('lines', t.lines, 'total_cents', t.total, 'in_month_cents', t.in_month, 'later_cents', t.after)
                          from on_terms t where t.kind = 'sale'),
      'bought_on_terms', (select jsonb_build_object('lines', t.lines, 'total_cents', t.total, 'in_month_cents', t.in_month, 'later_cents', t.after)
                            from on_terms t where t.kind = 'expense'),
      'receivable_cents', later.receivable,
      'payable_cents', later.payable,
      'months', coalesce((
        select jsonb_agg(to_char(m, 'YYYY-MM') order by m desc)
          from generate_series(date_trunc('month', coalesce(v_first_kept, v_today)),
                               date_trunc('month', v_today), interval '1 month') m), '[]'::jsonb)
    )
    from s, later, pay
  );
end $$;

-- 20270127's gate, for one business: its days, its open days, its lines.
create function public.diary_month_export(p_period text, p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_first date;
  v_last date;
  v_week smallint[];
  v_check jsonb;
begin
  if p_period is null or p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'period_invalid' using errcode = '22023';
  end if;
  v_first := to_date(p_period || '-01', 'YYYY-MM-DD');
  v_last := (v_first + interval '1 month - 1 day')::date;

  v_week := private.business_open_days(v_b);

  with calendar as (
    select d::date as day, date_trunc('week', d)::date as week
      from generate_series(v_first, v_last, interval '1 day') d
  ),
  kept as (
    select c.day, c.week,
           exists (select 1 from public.diary_business_days j where j.business_id = v_b and j.day = c.day) as recorded,
           not private.opens_on(v_week, c.day) as closed
      from calendar c
  ),
  weeks as (
    select week, count(*) filter (where not recorded and not closed) as missing from kept group by week
  )
  select jsonb_build_object(
    'days', (select count(*) from kept),
    'recorded', (select count(*) from kept where recorded),
    'closed', (select count(*) from kept where closed and not recorded),
    'missing', (select count(*) from kept where not recorded and not closed),
    'worst_week_missing', (select coalesce(max(missing), 0) from weeks),
    'weeks_short', (select count(*) from weeks where missing > 1)
  ) into v_check
  from (select 1) one;

  v_check := v_check || jsonb_build_object('period', p_period, 'first_day', v_first, 'last_day', v_last);

  if v_today <= v_last then
    return v_check || jsonb_build_object('status', 'not_ended');
  end if;
  if (v_check ->> 'recorded')::integer = 0 or (v_check ->> 'worst_week_missing')::integer > 1 then
    return v_check || jsonb_build_object('status', 'not_kept');
  end if;

  return v_check || jsonb_build_object(
    'status', 'ok',
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'day', e.occurred_on,
               'kind', e.kind,
               'category', e.category,
               'payment_method', e.payment_method,
               'amount_cents', e.amount_cents,
               'installments', e.installments,
               'due_on', e.due_on,
               'sessions', e.sessions)
             order by e.occurred_on, e.recorded_at)
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null
         and e.occurred_on between v_first and v_last), '[]'::jsonb),
    'quiet_days', coalesce((
      select jsonb_agg(j.day order by j.day)
        from public.diary_business_days j
       where j.business_id = v_b and j.no_activity
         and j.day between v_first and v_last), '[]'::jsonb),
    'summary', public.diary_month_statement(p_period, v_b)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Her settings, for a business
-- ---------------------------------------------------------------------------

drop function public.diary_open_days_set(integer[]);
create function public.diary_open_days_set(p_days integer[], p_business_id uuid default null)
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
  return v_days;
end $$;

drop function public.diary_monthly_need_set(bigint);
create function public.diary_monthly_need_set(p_cents bigint, p_business_id uuid default null)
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
  return p_cents;
end $$;

-- ---------------------------------------------------------------------------
-- Her businesses: list, add, rename, archive
-- ---------------------------------------------------------------------------

create function private.business_json(p_business_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id,
    'name', b.name,
    'sector', b.sector,
    'city', b.city,
    'state_uf', b.state,
    'months_operating', b.months_operating,
    'formalization', b.formalization,
    'is_first', b.is_first,
    'archived', b.archived_at is not null,
    'open_days', to_jsonb(b.open_days),
    'monthly_need_cents', b.monthly_need_cents,
    'created_at', b.created_at)
    from public.diary_businesses b where b.id = p_business_id
$$;

create function public.diary_businesses()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(private.business_json(b.id)
                            order by b.archived_at is not null, not b.is_first, b.created_at), '[]'::jsonb)
    from public.diary_businesses b where b.entrepreneur_id = private.diary_me()
$$;

-- Her sector is one of the app's categories when the list exists, as at enrolment.
create function private.business_sector(p_sector text)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v text;
begin
  if nullif(btrim(p_sector), '') is null then
    return null;
  end if;
  if to_regclass('public.categories') is null then
    return left(btrim(p_sector), 80);
  end if;
  v := private.category_label(p_sector);
  if v is null then
    raise exception 'sector_not_a_category' using errcode = '22023';
  end if;
  return v;
end $$;

-- A business's profile as she gave it, checked: name, sector, city, state,
-- how long it has run and its CNPJ. Only her first business may go unnamed.
create function private.business_profile(p_profile jsonb, p_first boolean)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_name text := nullif(btrim(p_profile ->> 'name'), '');
  v_state text := upper(nullif(btrim(p_profile ->> 'state_uf'), ''));
  v_months text := nullif(btrim(p_profile ->> 'months_operating'), '');
  v_form text := nullif(btrim(p_profile ->> 'formalization'), '');
begin
  if (v_name is null and not p_first) or char_length(v_name) > 60 then
    raise exception 'business_name_invalid' using errcode = '22023';
  end if;
  if v_state is not null and v_state !~ '^[A-Z]{2}$' then
    raise exception 'business_profile_invalid' using errcode = '22023';
  end if;
  if v_months is not null and v_months !~ '^[0-9]{1,4}$' then
    raise exception 'business_profile_invalid' using errcode = '22023';
  end if;
  if v_form is not null and v_form not in ('mei', 'cnpj', 'none') then
    raise exception 'business_profile_invalid' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'name', v_name,
    'sector', private.business_sector(p_profile ->> 'sector'),
    'city', left(nullif(btrim(p_profile ->> 'city'), ''), 80),
    'state', v_state,
    'months_operating', v_months::smallint,
    'formalization', v_form);
end $$;

-- Another business for her. It opens on the days her first one does until
-- she says otherwise.
create function private.business_add(p_entrepreneur_id uuid, p_profile jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v jsonb := private.business_profile(p_profile, false);
  v_id uuid;
begin
  -- Enough for a woman with a few trades; a bound so a mistake cannot run away.
  if (select count(*) from public.diary_businesses
       where entrepreneur_id = p_entrepreneur_id and archived_at is null) >= 5 then
    raise exception 'too_many_businesses' using errcode = 'P0001';
  end if;
  insert into public.diary_businesses
    (entrepreneur_id, name, sector, city, state, months_operating, formalization, open_days, is_simulated)
  select p_entrepreneur_id, v ->> 'name', v ->> 'sector', v ->> 'city', v ->> 'state',
         (v ->> 'months_operating')::smallint, v ->> 'formalization', f.open_days, f.is_simulated
    from public.diary_businesses f
   where f.entrepreneur_id = p_entrepreneur_id and f.is_first
  returning id into v_id;
  return v_id;
end $$;

create function public.diary_business_add(p_profile jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- Two statements: business_json is stable, and would not see the new row.
  v_id := private.business_add(private.diary_me(), coalesce(p_profile, '{}'));
  return private.business_json(v_id);
end $$;

create function public.diary_business_update(p_business_id uuid, p_profile jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v jsonb;
begin
  v := private.business_profile(coalesce(p_profile, '{}'),
                                (select is_first from public.diary_businesses where id = v_b));
  update public.diary_businesses
     set name = v ->> 'name', sector = v ->> 'sector', city = v ->> 'city', state = v ->> 'state',
         months_operating = (v ->> 'months_operating')::smallint, formalization = v ->> 'formalization'
   where id = v_b;
  return private.business_json(v_b);
end $$;

-- Archived, a business keeps its history and reports and takes no new lines.
-- Her first business is never archived: it is the one every older reader sees.
create function public.diary_business_archive(p_business_id uuid, p_archived boolean default true)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id);
begin
  if v_b = private.first_business(v_me) then
    raise exception 'first_business_stays' using errcode = 'P0001';
  end if;
  if not p_archived and (select count(*) from public.diary_businesses
                          where entrepreneur_id = v_me and archived_at is null) >= 5 then
    raise exception 'too_many_businesses' using errcode = 'P0001';
  end if;
  update public.diary_businesses
     set archived_at = case when p_archived then coalesce(archived_at, now()) end
   where id = v_b;
  return private.business_json(v_b);
end $$;

-- ---------------------------------------------------------------------------
-- Her enrolment: her first business, and her others
-- ---------------------------------------------------------------------------

-- As 20261211's, with her first business's name and her other businesses.
create or replace function public.diary_enrol(p_profile jsonb, p_text_version text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_app jsonb;
  v_name text;
  v_state text;
  v_declared_at timestamptz;
  v_sector text;
  v_age text;
  v_business jsonb;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select id into v_id from public.entrepreneurs where profile_id = v_uid;
  if v_id is not null then
    return v_id;
  end if;

  v_app := coalesce(private.diary_from_app(v_uid), '{}'::jsonb);
  v_name := coalesce(nullif(btrim(p_profile ->> 'name'), ''), v_app ->> 'name');
  v_state := upper(coalesce(nullif(btrim(p_profile ->> 'state_uf'), ''), v_app ->> 'state_uf'));
  v_declared_at := case when coalesce((p_profile ->> 'adult_woman')::boolean, false) then now()
                        else (v_app ->> 'declared_at')::timestamptz end;

  if v_name is null then
    raise exception 'cannot enrol without a name' using errcode = '22023';
  end if;
  if coalesce((p_profile ->> 'consented')::boolean, false) is not true then
    raise exception 'cannot enrol without a consent' using errcode = '22023';
  end if;
  if v_declared_at is null then
    raise exception 'cannot enrol without her declaration as a woman of 18 or over' using errcode = '22023';
  end if;
  if nullif(btrim(p_text_version), '') is null then
    raise exception 'a consent needs the version of the text she read' using errcode = '22023';
  end if;

  -- Her age range: the app's buckets, the one she picks or the app's.
  v_age := coalesce(nullif(btrim(p_profile ->> 'age_range'), ''), v_app ->> 'age_range');
  if v_age is null or v_age not in ('18_24', '25_34', '35_44', '45_54', '55_64', '65_plus', 'prefere_nao_declarar') then
    raise exception 'age_range_required' using errcode = '22023';
  end if;

  -- What she sells: one of the app's categories, when the app's list exists.
  v_sector := left(coalesce(nullif(btrim(p_profile ->> 'sector'), ''), v_app ->> 'sector'), 80);
  if nullif(btrim(p_profile ->> 'sector'), '') is not null and to_regclass('public.categories') is not null then
    v_sector := private.category_label(p_profile ->> 'sector');
    if v_sector is null then
      raise exception 'sector_not_a_category' using errcode = '22023';
    end if;
  end if;

  -- An account older than the trigger that makes profiles has none.
  insert into public.profiles (id, display_name) values (v_uid, left(v_name, 80))
  on conflict (id) do nothing;

  insert into public.entrepreneurs
    (profile_id, display_name, business_name, business_sector, city, state, months_operating,
     self_declared_at, formalization, finance_control, age_range)
  values (v_uid, left(v_name, 80),
          coalesce(left(nullif(btrim(p_profile ->> 'business_name'), ''), 60), v_app ->> 'business_name'),
          v_sector,
          left(coalesce(nullif(btrim(p_profile ->> 'city'), ''), v_app ->> 'city'), 80),
          case when v_state ~ '^[A-Z]{2}$' then v_state end,
          nullif(p_profile ->> 'months_operating', '')::smallint,
          v_declared_at,
          nullif(p_profile ->> 'formalization', ''),
          nullif(p_profile ->> 'finance_control', ''),
          v_age)
  returning id into v_id;

  insert into public.consents
    (entrepreneur_id, consent_no, text_version, assessment, partner, investors, impact, channel)
  values (v_id, 1, p_text_version, true, false, false, coalesce((p_profile ->> 'share_impact')::boolean, false), 'app');

  insert into public.diary_reminder_settings (entrepreneur_id, last_seen_at) values (v_id, now());

  -- Her other businesses, when she has more than one: the first was made
  -- with her record, from what she said above.
  if jsonb_typeof(p_profile -> 'businesses') = 'array' then
    for v_business in select * from jsonb_array_elements(p_profile -> 'businesses') loop
      perform private.business_add(v_id, v_business);
    end loop;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke execute on function
  private.a_first_business_for_her(), private.first_business(uuid), private.business_open_days(uuid),
  private.business_need(uuid), private.diary_business(uuid, boolean), private.to_her_first_business(),
  private.her_day_from_her_businesses(uuid, date), private.a_business_day_makes_her_day(),
  private.her_day_is_her_first_business_day(),
  private.business_record(uuid, text, date, jsonb, boolean, text), private.business_day_summary(uuid, date),
  private.diary_after_record(uuid, date, uuid), private.business_session_counts(uuid, date),
  private.business_cash(uuid, date, date), private.business_cash_sums(uuid, date, date),
  private.business_json(uuid), private.business_sector(text), private.her_open_days(uuid),
  private.her_record_follows_her_businesses(), private.her_record_is_her_first_business(),
  private.business_profile(jsonb, boolean), private.business_add(uuid, jsonb)
from public, anon, authenticated;

revoke execute on function
  public.diary_record(uuid, date, jsonb, boolean, text, integer, uuid),
  public.diary_sessions(date, uuid),
  public.diary_session_delivered(uuid, date, integer, uuid),
  public.diary_session_undo(date, uuid),
  public.diary_history(integer, uuid),
  public.diary_month(uuid),
  public.diary_her_days(integer),
  public.diary_month_statement(text, uuid),
  public.diary_month_export(text, uuid),
  public.diary_open_days_set(integer[], uuid),
  public.diary_monthly_need_set(bigint, uuid),
  public.diary_businesses(),
  public.diary_business_add(jsonb),
  public.diary_business_update(uuid, jsonb),
  public.diary_business_archive(uuid, boolean)
from public, anon;

grant execute on function
  public.diary_record(uuid, date, jsonb, boolean, text, integer, uuid),
  public.diary_sessions(date, uuid),
  public.diary_session_delivered(uuid, date, integer, uuid),
  public.diary_session_undo(date, uuid),
  public.diary_history(integer, uuid),
  public.diary_month(uuid),
  public.diary_her_days(integer),
  public.diary_month_statement(text, uuid),
  public.diary_month_export(text, uuid),
  public.diary_open_days_set(integer[], uuid),
  public.diary_monthly_need_set(bigint, uuid),
  public.diary_businesses(),
  public.diary_business_add(jsonb),
  public.diary_business_update(uuid, jsonb),
  public.diary_business_archive(uuid, boolean)
to authenticated;
