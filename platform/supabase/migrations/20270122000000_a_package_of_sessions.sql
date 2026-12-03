-- A package of sessions: sold once, delivered one session at a time.
--
-- Step 2 of an entrepreneur's feedback (Face Ativa, 03/12/2026): she sells
-- packages of sessions, paid up front, and delivers them over the following
-- weeks. 20270121 let a delivery day be recorded ('prepaid'); this keeps count.
--
--   * A sale may say how many sessions it pays for (journal_entries.sessions).
--     The money stays where it entered, as before: only the count is new.
--   * Each tap on "Atendimento já pago" records one session delivered, on
--     today or yesterday, as any line of the diary. A tap on a day with
--     nothing recorded also records the day, as 'prepaid'; a day with sales
--     keeps them. The last tap of a day can be undone.
--   * Sessions paid and still to deliver = sessions sold (lines not struck
--     through) minus sessions delivered. One total, no client names: nothing
--     about her clients is written down.
--
-- Founder's choices (03/12/2026): one total, not per client; one session per
-- tap; the button stays on days with sales.

alter table public.journal_entries
  add column sessions smallint check (sessions between 1 and 200),
  add constraint only_a_sale_pays_for_sessions check (sessions is null or kind = 'sale');

-- One row per session delivered. request_id makes a repeated tap (a retry
-- of the same request) count once.
create table private.journal_sessions (
  request_id      uuid primary key,
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  day             date not null,
  recorded_at     timestamptz not null default now()
);
create index journal_sessions_by_day on private.journal_sessions (entrepreneur_id, day);
alter table private.journal_sessions enable row level security;

-- 20261122's, reading the sessions a sale pays for.
create or replace function public.journal_record(
  p_entrepreneur_id uuid,
  p_message_id text,
  p_day date,
  p_entries jsonb,
  p_no_activity boolean default false,
  -- Why there was no activity, when she said: 'closed', 'no_sales' or
  -- 'prepaid'. Null when she did not say which.
  p_quiet_reason text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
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

  select e.is_simulated into v_sim from public.entrepreneurs e where e.id = p_entrepreneur_id;
  if not found then
    raise exception 'no such entrepreneur: %', p_entrepreneur_id using errcode = 'P0002';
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
                where entrepreneur_id = p_entrepreneur_id and occurred_on = p_day and voided_at is null) then
      raise exception 'this day already has lines' using errcode = '22023';
    end if;
    -- Said twice, the later reason is the one she means.
    insert into public.journal_days (entrepreneur_id, day, no_activity, quiet_reason, is_simulated)
    values (p_entrepreneur_id, p_day, true, p_quiet_reason, v_sim)
    on conflict (entrepreneur_id, day) do update
      set no_activity = true, quiet_reason = coalesce(excluded.quiet_reason, public.journal_days.quiet_reason);
  else
    for v_line in select * from jsonb_array_elements(p_entries) loop
      insert into public.journal_entries (
        entrepreneur_id, occurred_on, kind, amount_cents, payment_method, due_on, installments, category,
        sessions, message_id, is_simulated
      ) values (
        p_entrepreneur_id, p_day,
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
    insert into public.journal_days (entrepreneur_id, day, no_activity, is_simulated)
    values (p_entrepreneur_id, p_day, false, v_sim)
    on conflict (entrepreneur_id, day) do update set no_activity = false, quiet_reason = null;
  end if;

  return jsonb_build_object(
    'status', case when p_no_activity then 'no_activity' else 'recorded' end,
    'day', p_day,
    'lines', v_n
  );
end;
$$;

/** Her sessions: on one day, and paid but not yet delivered. */
create function private.journal_session_counts(p_entrepreneur_id uuid, p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'day', p_day,
    'on_day', (select count(*) from private.journal_sessions
                where entrepreneur_id = p_entrepreneur_id and day = p_day),
    'sold', (select coalesce(sum(sessions), 0) from public.journal_entries
              where entrepreneur_id = p_entrepreneur_id and kind = 'sale' and voided_at is null),
    'delivered', (select count(*) from private.journal_sessions where entrepreneur_id = p_entrepreneur_id)
  )
$$;
revoke execute on function private.journal_session_counts(uuid, date) from public, anon, authenticated;

/** The diary: her session counts for a day. */
create function public.diary_sessions(p_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.journal_session_counts(private.diary_me(), p_day)
$$;

/**
 * The diary: one session delivered, a tap on "Atendimento já pago". On a day
 * with nothing recorded it records the day too ('prepaid'), as diary_record
 * does, and returns what diary_record returned under "recorded_day". A day she
 * said was quiet for another reason becomes 'prepaid': she worked.
 */
create function public.diary_session_delivered(p_request_id uuid, p_day date, p_seconds integer default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_today date := private.sp_today();
  v_day_record jsonb;
begin
  if p_request_id is null then
    raise exception 'a session needs a request id' using errcode = '22023';
  end if;
  if p_day is null or p_day not in (v_today, v_today - 1) then
    raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
  end if;

  if not exists (select 1 from public.journal_days where entrepreneur_id = v_me and day = p_day) then
    v_day_record := public.diary_record(p_request_id, p_day, '[]'::jsonb, true, 'prepaid', p_seconds);
  else
    update public.journal_days set quiet_reason = 'prepaid'
     where entrepreneur_id = v_me and day = p_day and no_activity and quiet_reason is distinct from 'prepaid';
  end if;

  insert into private.journal_sessions (request_id, entrepreneur_id, day)
  values (p_request_id, v_me, p_day)
  on conflict (request_id) do nothing;

  return jsonb_build_object('recorded_day', v_day_record,
                            'sessions', private.journal_session_counts(v_me, p_day));
end $$;

/** The diary: takes back the last session of a day, a tap by mistake. The day stays recorded. */
create function public.diary_session_undo(p_day date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_today date := private.sp_today();
begin
  if p_day is null or p_day not in (v_today, v_today - 1) then
    raise exception 'a day is written on the day or the day after, not on %', p_day using errcode = '22023';
  end if;
  delete from private.journal_sessions
   where request_id = (select request_id from private.journal_sessions
                        where entrepreneur_id = v_me and day = p_day
                        order by recorded_at desc limit 1);
  return private.journal_session_counts(v_me, p_day);
end $$;

revoke execute on function public.diary_sessions(date), public.diary_session_delivered(uuid, date, integer),
  public.diary_session_undo(date) from public, anon;
grant execute on function public.diary_sessions(date), public.diary_session_delivered(uuid, date, integer),
  public.diary_session_undo(date) to authenticated;

-- 20270114's, with the sessions a sale paid for and the sessions of each day.
create or replace function public.diary_history(p_days integer default 31)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (select private.diary_me() as id),
  span as (select private.sp_today() - least(greatest(coalesce(p_days, 31), 1), 400) + 1 as since),
  days as (
    select d.day, d.no_activity, d.quiet_reason
      from public.journal_days d, me, span
     where d.entrepreneur_id = me.id and d.day >= span.since
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', days.day,
           'no_activity', days.no_activity,
           'quiet_reason', days.quiet_reason,
           'sessions', (select count(*) from private.journal_sessions s
                         where s.entrepreneur_id = me.id and s.day = days.day),
           'money', private.journal_cash_sums(me.id, days.day, days.day),
           'falling_due', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'kind', e.kind, 'category', e.category, 'payment_method', e.payment_method,
                      'amount_cents', i.amount_cents,
                      'instalment', i.k, 'installments', e.installments, 'from_day', e.occurred_on)
                    order by e.occurred_on, e.recorded_at, i.k)
               from public.journal_entries e
              cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
              where e.entrepreneur_id = me.id and e.voided_at is null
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
              where e.entrepreneur_id = me.id and e.occurred_on = days.day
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
              where e.entrepreneur_id = me.id and e.occurred_on = days.day), '[]'::jsonb)
         ) order by days.day desc), '[]'::jsonb)
    from days, me
$$;
