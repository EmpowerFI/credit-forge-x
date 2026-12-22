-- Diário Premium, phase 3b: the MEI's monthly gross revenue report (Relatório
-- Mensal das Receitas Brutas) and the yearly DASN-SIMEI, ready for her to check.
--
-- Revenue comes from the diary by competência: each sale counts whole in the
-- month it happened (20270208). What the diary does not know she types when
-- she makes the report (the founder's choice A, 17/12/2026):
--   - how much of the month had a nota fiscal; the rest is "sem nota";
--   - when the CNPJ has more than one activity, how the month splits between
--     comércio, indústria and serviços.
-- The DASN adds up the year, takes the comércio + indústria share from the
-- monthly reports she made, and asks whether she had an employee.
--
-- Making a report is Premium (D6). What she made stays hers to read and print
-- after Premium ends (D7): reading never asks for Premium. A report is a
-- snapshot: if she records more sales for that month later, the diary shows
-- that the month changed and she can make it again while she has Premium.

create table public.diary_mei_reports (
  id               uuid primary key default gen_random_uuid(),
  entrepreneur_id  uuid not null references public.entrepreneurs (id) on delete cascade,
  business_id      uuid not null,
  kind             text not null check (kind in ('month', 'dasn')),
  cnpj             text not null check (cnpj ~ '^[0-9]{14}$'),
  legal_name       text check (legal_name is null or char_length(legal_name) <= 150),
  year             integer not null check (year between 2008 and 2100),
  month            integer check (month between 1 and 12),
  total_cents      bigint not null check (total_cents >= 0),
  lines            jsonb not null,
  partial          boolean not null default false,
  generated_at     timestamptz not null default now(),
  constraint a_month_report_has_a_month check ((kind = 'month') = (month is not null)),
  constraint one_report_per_period unique nulls not distinct (entrepreneur_id, cnpj, kind, year, month),
  foreign key (business_id, entrepreneur_id) references public.diary_businesses (id, entrepreneur_id) on delete cascade
);
alter table public.diary_mei_reports enable row level security;
revoke all on public.diary_mei_reports from public, anon, authenticated;

-- ------------------------------------------------------------------ helpers

/** Her business's MEI data, or mei_cnpj_required when it has no CNPJ marked as MEI. */
create function private.mei_fiscal(p_business_id uuid)
returns public.diary_business_fiscal
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_f public.diary_business_fiscal%rowtype;
begin
  select * into v_f from public.diary_business_fiscal where business_id = p_business_id;
  if v_f.business_id is null or v_f.is_mei is not true then
    raise exception 'mei_cnpj_required' using errcode = '22023';
  end if;
  return v_f;
end;
$$;

/** premium_required unless she has Premium today. */
create function private.require_premium(p_entrepreneur_id uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce((private.diary_premium(p_entrepreneur_id, private.sp_today()) ->> 'premium')::boolean, false) then
    raise exception 'premium_required' using errcode = 'P0001';
  end if;
end;
$$;

/** A period she can report on: not before the CNPJ opened, not in the future. */
create function private.mei_check_period(p_f public.diary_business_fiscal, p_year integer, p_month integer)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := private.sp_today();
  v_first date := make_date(p_year, coalesce(p_month, 1), 1);
begin
  if p_month is not null and (p_month < 1 or p_month > 12) then
    raise exception 'mei_period_invalid' using errcode = '22023';
  end if;
  if v_first > v_today then
    raise exception 'mei_period_in_future' using errcode = '22023';
  end if;
  if p_f.opened_on is not null and
     (p_year < extract(year from p_f.opened_on)::int
      or (p_month is not null and v_first < date_trunc('month', p_f.opened_on)::date)) then
    raise exception 'mei_period_before_opening' using errcode = '22023';
  end if;
end;
$$;

/** The month's sales by competência, for every business that shares the CNPJ. */
create function private.mei_month_cents(p_business_id uuid, p_year integer, p_month integer)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select s.cents from private.mei_sales_by_month(array(select private.mei_businesses(p_business_id)), p_year) s
   where s.month = p_month
$$;

create function private.mei_report_json(r public.diary_mei_reports)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when r.id is null then null else jsonb_build_object(
    'id', r.id, 'kind', r.kind, 'business_id', r.business_id, 'cnpj', r.cnpj, 'legal_name', r.legal_name,
    'year', r.year, 'month', r.month, 'total_cents', r.total_cents, 'lines', r.lines,
    'partial', r.partial, 'generated_at', r.generated_at) end
$$;

revoke execute on function private.mei_fiscal(uuid), private.require_premium(uuid),
  private.mei_check_period(public.diary_business_fiscal, integer, integer),
  private.mei_month_cents(uuid, integer, integer), private.mei_report_json(public.diary_mei_reports)
from public, anon, authenticated;

-- ------------------------------------------------------------------ monthly report

/**
 * What the monthly report of a month will show: the month's sales by
 * competência, the CNPJ's activities, the report she already made (if any)
 * and whether the month is still running. Free: these numbers are on Meu MEI.
 */
create function public.diary_mei_report_draft(p_business_id uuid, p_year integer, p_month integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
  v_r public.diary_mei_reports%rowtype;
  v_today date := private.sp_today();
begin
  v_f := private.mei_fiscal(v_b);
  perform private.mei_check_period(v_f, p_year, p_month);
  select * into v_r from public.diary_mei_reports
   where entrepreneur_id = v_me and cnpj = v_f.cnpj and kind = 'month' and year = p_year and month = p_month;
  return jsonb_build_object(
    'business_id', v_b,
    'year', p_year,
    'month', p_month,
    'total_cents', private.mei_month_cents(v_b, p_year, p_month),
    'activities', to_jsonb(v_f.activities),
    'partial', (make_date(p_year, p_month, 1) + interval '1 month')::date > v_today,
    'saved', private.mei_report_json(v_r)
  );
end;
$$;

/**
 * Makes (or makes again) the monthly report. Premium.
 * p_lines: {"comercio": {"total_cents": n, "with_nf_cents": n}, ...}, one
 * entry per activity of the CNPJ. With one activity its total is the month's
 * total and only with_nf_cents counts. With several, the totals must add up
 * to the month's sales in the diary.
 */
create function public.diary_mei_report_save(p_business_id uuid, p_year integer, p_month integer, p_lines jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
  v_total bigint;
  v_sum bigint := 0;
  v_lines jsonb := '{}'::jsonb;
  v_act text;
  v_t bigint;
  v_nf bigint;
  v_r public.diary_mei_reports%rowtype;
begin
  perform private.require_premium(v_me);
  v_f := private.mei_fiscal(v_b);
  perform private.mei_check_period(v_f, p_year, p_month);
  if coalesce(cardinality(v_f.activities), 0) = 0 then
    raise exception 'mei_activity_required' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_lines, '{}'::jsonb)) <> 'object'
     or exists (select 1 from jsonb_object_keys(coalesce(p_lines, '{}'::jsonb)) k where k <> all (v_f.activities)) then
    raise exception 'mei_activity_invalid' using errcode = '22023';
  end if;
  v_total := private.mei_month_cents(v_b, p_year, p_month);

  foreach v_act in array v_f.activities loop
    begin
      v_t := case when cardinality(v_f.activities) = 1 then v_total
                  else coalesce((p_lines #>> array[v_act, 'total_cents'])::bigint, 0) end;
      v_nf := coalesce((p_lines #>> array[v_act, 'with_nf_cents'])::bigint, 0);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'mei_report_amount_invalid' using errcode = '22023';
    end;
    if v_t < 0 or v_nf < 0 or v_nf > v_t then
      raise exception 'mei_report_amount_invalid' using errcode = '22023';
    end if;
    v_sum := v_sum + v_t;
    v_lines := v_lines || jsonb_build_object(v_act, jsonb_build_object(
      'total_cents', v_t, 'with_nf_cents', v_nf, 'without_nf_cents', v_t - v_nf));
  end loop;
  if v_sum <> v_total then
    raise exception 'mei_report_split_mismatch' using errcode = '22023';
  end if;

  insert into public.diary_mei_reports
    (entrepreneur_id, business_id, kind, cnpj, legal_name, year, month, total_cents, lines, partial, generated_at)
  values (v_me, v_b, 'month', v_f.cnpj, v_f.legal_name, p_year, p_month, v_total, v_lines,
          (make_date(p_year, p_month, 1) + interval '1 month')::date > private.sp_today(), now())
  on conflict (entrepreneur_id, cnpj, kind, year, month) do update
    set business_id = excluded.business_id, legal_name = excluded.legal_name, total_cents = excluded.total_cents,
        lines = excluded.lines, partial = excluded.partial, generated_at = excluded.generated_at
  returning * into v_r;
  return private.mei_report_json(v_r);
end;
$$;

-- ------------------------------------------------------------------ DASN

/**
 * The year's DASN-SIMEI as the diary sees it: the year's sales, the
 * comércio + indústria share added up from the monthly reports she made,
 * the months without a report, the DASN she already made, and the deadline
 * (31 May of the next year). Free, like the draft of a month.
 */
create function public.diary_dasn_draft(p_business_id uuid, p_year integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
  v_total bigint;
  v_r public.diary_mei_reports%rowtype;
  v_single text;
  v_icms bigint;
  v_missing integer[];
  v_first integer;
  v_last integer;
  v_today date := private.sp_today();
begin
  v_f := private.mei_fiscal(v_b);
  perform private.mei_check_period(v_f, p_year, null);
  select coalesce(sum(s.cents), 0) into v_total
    from private.mei_sales_by_month(array(select private.mei_businesses(v_b)), p_year) s;
  select * into v_r from public.diary_mei_reports
   where entrepreneur_id = v_me and cnpj = v_f.cnpj and kind = 'dasn' and year = p_year;

  v_first := case when v_f.opened_on is not null and extract(year from v_f.opened_on)::int = p_year
                  then extract(month from v_f.opened_on)::int else 1 end;
  v_last := case when p_year = extract(year from v_today)::int then extract(month from v_today)::int else 12 end;

  if cardinality(v_f.activities) = 1 then
    -- One activity: every month splits the same way, no report needed.
    v_single := v_f.activities[1];
    v_icms := case when v_single in ('comercio', 'industria') then v_total else 0 end;
    v_missing := '{}';
  else
    select coalesce(sum(coalesce((r.lines #>> '{comercio,total_cents}')::bigint, 0)
                      + coalesce((r.lines #>> '{industria,total_cents}')::bigint, 0)), 0)
      into v_icms
      from public.diary_mei_reports r
     where r.entrepreneur_id = v_me and r.cnpj = v_f.cnpj and r.kind = 'month' and r.year = p_year;
    -- A month counts as missing when it had sales and has no report, or its report is out of date.
    select coalesce(array_agg(s.month order by s.month), '{}') into v_missing
      from private.mei_sales_by_month(array(select private.mei_businesses(v_b)), p_year) s
      left join public.diary_mei_reports r
        on r.entrepreneur_id = v_me and r.cnpj = v_f.cnpj and r.kind = 'month' and r.year = p_year and r.month = s.month
     where s.month between v_first and v_last and s.cents > 0
       and (r.id is null or r.total_cents <> s.cents);
  end if;

  return jsonb_build_object(
    'business_id', v_b,
    'year', p_year,
    'total_cents', v_total,
    'activities', to_jsonb(v_f.activities),
    'icms_cents', v_icms,
    'months_missing', to_jsonb(v_missing),
    'partial', p_year >= extract(year from v_today)::int,
    'deadline', make_date(p_year + 1, 5, 31),
    'saved', private.mei_report_json(v_r)
  );
end;
$$;

/**
 * Makes (or makes again) the year's DASN. Premium.
 * p: {"icms_cents": n, "had_employee": true|false}. icms_cents is the
 * comércio + indústria share of the year's sales; with one activity the
 * diary works it out and ignores what she sends.
 */
create function public.diary_dasn_save(p_business_id uuid, p_year integer, p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_me uuid := private.diary_me();
  v_f public.diary_business_fiscal;
  v_total bigint;
  v_icms bigint;
  v_emp boolean;
  v_r public.diary_mei_reports%rowtype;
begin
  perform private.require_premium(v_me);
  v_f := private.mei_fiscal(v_b);
  perform private.mei_check_period(v_f, p_year, null);
  if coalesce(cardinality(v_f.activities), 0) = 0 then
    raise exception 'mei_activity_required' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'had_employee') is distinct from 'boolean' then
    raise exception 'dasn_employee_required' using errcode = '22023';
  end if;
  v_emp := (p ->> 'had_employee')::boolean;
  select coalesce(sum(s.cents), 0) into v_total
    from private.mei_sales_by_month(array(select private.mei_businesses(v_b)), p_year) s;

  if cardinality(v_f.activities) = 1 then
    v_icms := case when v_f.activities[1] in ('comercio', 'industria') then v_total else 0 end;
  else
    begin
      v_icms := (p ->> 'icms_cents')::bigint;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'mei_report_amount_invalid' using errcode = '22023';
    end;
    if v_icms is null or v_icms < 0 or v_icms > v_total then
      raise exception 'mei_report_amount_invalid' using errcode = '22023';
    end if;
  end if;

  insert into public.diary_mei_reports
    (entrepreneur_id, business_id, kind, cnpj, legal_name, year, month, total_cents, lines, partial, generated_at)
  values (v_me, v_b, 'dasn', v_f.cnpj, v_f.legal_name, p_year, null, v_total,
          jsonb_build_object('icms_cents', v_icms, 'iss_cents', v_total - v_icms, 'had_employee', v_emp),
          p_year >= extract(year from private.sp_today())::int, now())
  on conflict (entrepreneur_id, cnpj, kind, year, month) do update
    set business_id = excluded.business_id, legal_name = excluded.legal_name, total_cents = excluded.total_cents,
        lines = excluded.lines, partial = excluded.partial, generated_at = excluded.generated_at
  returning * into v_r;
  return private.mei_report_json(v_r);
end;
$$;

-- ------------------------------------------------------------------ reading (always free)

/** The reports she made for this business's CNPJ in a year (all years when null), newest period first. */
create function public.diary_mei_reports(p_business_id uuid default null, p_year integer default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(private.mei_report_json(r) order by r.year desc, r.kind, r.month desc nulls first), '[]'::jsonb)
    from public.diary_mei_reports r
   where r.entrepreneur_id = private.diary_me()
     and (p_year is null or r.year = p_year)
     and r.cnpj = coalesce((select f.cnpj from public.diary_business_fiscal f
                             where f.business_id = private.diary_business(p_business_id)), '')
$$;

/** One report she made, to read or print, with or without Premium. */
create function public.diary_mei_report(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_r public.diary_mei_reports%rowtype;
begin
  select * into v_r from public.diary_mei_reports where id = p_id and entrepreneur_id = private.diary_me();
  if v_r.id is null then
    raise exception 'mei_report_not_found' using errcode = 'P0002';
  end if;
  return private.mei_report_json(v_r);
end;
$$;

revoke execute on function
  public.diary_mei_report_draft(uuid, integer, integer),
  public.diary_mei_report_save(uuid, integer, integer, jsonb),
  public.diary_dasn_draft(uuid, integer),
  public.diary_dasn_save(uuid, integer, jsonb),
  public.diary_mei_reports(uuid, integer),
  public.diary_mei_report(uuid)
from public, anon;
grant execute on function
  public.diary_mei_report_draft(uuid, integer, integer),
  public.diary_mei_report_save(uuid, integer, integer, jsonb),
  public.diary_dasn_draft(uuid, integer),
  public.diary_dasn_save(uuid, integer, jsonb),
  public.diary_mei_reports(uuid, integer),
  public.diary_mei_report(uuid)
to authenticated;
