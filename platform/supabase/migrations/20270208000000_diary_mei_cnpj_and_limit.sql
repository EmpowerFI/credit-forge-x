-- Diário Premium, phase 3a (PLAN_PREMIUM.md §4): the MEI's fiscal basics.
-- Free (D6, 17/12/2026): her business's CNPJ data and the MEI limit alert.
-- The Premium reports (monthly revenue report, DASN) build on these.
--
-- * diary_business_fiscal: per business, the CNPJ, legal name, main CNAE,
--   opening date and what the business does (comércio, indústria, serviços),
--   looked up in the browser (BrasilAPI, then Minha Receita) and corrected by her.
-- * diary_mei_limits: the MEI's yearly limit, per year. Changed by migration
--   when the law changes (LC 123/2006 art. 18-A: R$ 81.000 since 2018).
-- * In the year the MEI opened, the limit is R$ 6.750 per month from the
--   opening month (art. 18-A §2).
-- * Revenue counts by competência: a sale counts in the month it happened
--   (occurred_on), whatever the instalments. The month's statement counts by
--   cash, which is a different question.
-- * Businesses sharing one CNPJ share one limit.

create table public.diary_business_fiscal (
  business_id     uuid primary key,
  entrepreneur_id uuid not null,
  cnpj            text not null check (cnpj ~ '^[0-9]{14}$'),
  legal_name      text check (legal_name is null or char_length(legal_name) <= 150),
  cnae_code       text check (cnae_code is null or cnae_code ~ '^[0-9]{7}$'),
  cnae_text       text check (cnae_text is null or char_length(cnae_text) <= 200),
  opened_on       date check (opened_on is null or opened_on >= date '1900-01-01'),
  is_mei          boolean,
  activities      text[] not null default '{}'
                  check (activities <@ array['comercio', 'industria', 'servicos']),
  source          text not null default 'typed' check (source in ('typed', 'brasilapi', 'minhareceita')),
  updated_at      timestamptz not null default now(),
  foreign key (business_id, entrepreneur_id) references public.diary_businesses (id, entrepreneur_id) on delete cascade
);
create index diary_business_fiscal_by_cnpj on public.diary_business_fiscal (entrepreneur_id, cnpj);
alter table public.diary_business_fiscal enable row level security;
revoke all on table public.diary_business_fiscal from anon, authenticated;
grant all on table public.diary_business_fiscal to service_role;

create table public.diary_mei_limits (
  year         integer primary key check (year between 2008 and 2100),
  annual_cents bigint not null check (annual_cents > 0),
  note         text
);
alter table public.diary_mei_limits enable row level security;
revoke all on table public.diary_mei_limits from anon, authenticated;
grant all on table public.diary_mei_limits to service_role;
insert into public.diary_mei_limits (year, annual_cents, note)
select y, 8100000, 'LC 123/2006 art. 18-A, as of LC 155/2016' from generate_series(2018, 2027) y;

-- ------------------------------------------------------------------ helpers

/** Whether a CNPJ's two check digits are right. */
create function private.cnpj_valid(p_cnpj text)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  w1 int[] := array[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  w2 int[] := array[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  s int := 0;
  d int;
begin
  if p_cnpj is null or p_cnpj !~ '^[0-9]{14}$' or p_cnpj ~ '^(.)\1{13}$' then
    return false;
  end if;
  for i in 1..12 loop s := s + substr(p_cnpj, i, 1)::int * w1[i]; end loop;
  d := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  if d <> substr(p_cnpj, 13, 1)::int then return false; end if;
  s := 0;
  for i in 1..13 loop s := s + substr(p_cnpj, i, 1)::int * w2[i]; end loop;
  d := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  return d = substr(p_cnpj, 14, 1)::int;
end $$;

/** The MEI limit for a year; in the opening year, 1/12 of it per month from the opening month. */
create function private.mei_limit(p_year integer, p_opened_on date)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select case
           when p_opened_on is not null and extract(year from p_opened_on)::int = p_year
             then (l.annual_cents / 12) * (13 - extract(month from p_opened_on)::int)
           else l.annual_cents
         end
    from public.diary_mei_limits l
   where l.year = (select max(year) from public.diary_mei_limits where year <= p_year)
$$;

/** The businesses that share this business's limit: those with the same CNPJ, or just it. */
create function private.mei_businesses(p_business_id uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p_business_id
  union
  select o.business_id
    from public.diary_business_fiscal f
    join public.diary_business_fiscal o on o.entrepreneur_id = f.entrepreneur_id and o.cnpj = f.cnpj
   where f.business_id = p_business_id
$$;

/** Revenue by competência: the year's sales by the month they happened, for the businesses given. */
create function private.mei_sales_by_month(p_businesses uuid[], p_year integer)
returns table (month integer, cents bigint)
language sql stable security definer set search_path = ''
as $$
  select m, coalesce(sum(j.amount_cents), 0)::bigint
    from generate_series(1, 12) m
    left join public.journal_entries j
      on j.business_id = any (p_businesses) and j.kind = 'sale' and j.voided_at is null
     and j.occurred_on >= make_date(p_year, 1, 1) and j.occurred_on < make_date(p_year + 1, 1, 1)
     and extract(month from j.occurred_on)::int = m
   group by m
   order by m
$$;

create function private.fiscal_json(p_business_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('cnpj', f.cnpj, 'legal_name', f.legal_name, 'cnae_code', f.cnae_code,
                            'cnae_text', f.cnae_text, 'opened_on', f.opened_on, 'is_mei', f.is_mei,
                            'activities', to_jsonb(f.activities), 'source', f.source, 'updated_at', f.updated_at)
    from public.diary_business_fiscal f where f.business_id = p_business_id
$$;

revoke execute on function private.cnpj_valid(text), private.mei_limit(integer, date),
  private.mei_businesses(uuid), private.mei_sales_by_month(uuid[], integer), private.fiscal_json(uuid)
from public, anon, authenticated;

-- ------------------------------------------------------------------ for the diary

/**
 * Her business's MEI: its CNPJ data, the year's limit and the revenue so far
 * by competência, month by month, and how near the limit it is.
 * level: ok (under 80%), near (80–100%), over (up to 20% above: DAS on the
 * excess, and from January no longer MEI), far_over (more than 20% above:
 * out of the MEI from January of this year, or from the opening).
 */
create function public.diary_mei(p_business_id uuid default null, p_year integer default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_year integer := coalesce(p_year, extract(year from v_today)::int);
  v_f public.diary_business_fiscal%rowtype;
  v_limit bigint;
  v_months jsonb;
  v_total bigint;
  v_shared integer;
begin
  select * into v_f from public.diary_business_fiscal where business_id = v_b;
  if v_f.opened_on is not null and extract(year from v_f.opened_on)::int > v_year then
    raise exception 'mei_year_before_opening' using errcode = '22023';
  end if;
  v_limit := private.mei_limit(v_year, v_f.opened_on);

  select jsonb_agg(jsonb_build_object('month', s.month, 'cents', s.cents) order by s.month), sum(s.cents)
    into v_months, v_total
    from private.mei_sales_by_month(array(select private.mei_businesses(v_b)), v_year) s;
  select count(*) into v_shared from private.mei_businesses(v_b);

  return jsonb_build_object(
    'business_id', v_b,
    'fiscal', private.fiscal_json(v_b),
    'year', v_year,
    'today', v_today,
    'limit_cents', v_limit,
    'proportional', v_f.opened_on is not null and extract(year from v_f.opened_on)::int = v_year,
    'sales_cents', coalesce(v_total, 0),
    'months', v_months,
    'shared_businesses', v_shared,
    'level', case
               when v_total > v_limit * 1.2 then 'far_over'
               when v_total > v_limit then 'over'
               when v_total >= v_limit * 0.8 then 'near'
               else 'ok' end
  );
end;
$$;

/**
 * Saves her business's CNPJ data. p: cnpj (digits or masked), legal_name,
 * cnae_code, cnae_text, opened_on, is_mei, activities, source. A CNPJ with
 * wrong check digits is refused; an empty cnpj removes the data.
 */
create function public.diary_business_fiscal_set(p_business_id uuid, p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_me uuid := private.diary_me();
  v_cnpj text := regexp_replace(coalesce(p ->> 'cnpj', ''), '[^0-9]', '', 'g');
  v_cnae text := nullif(regexp_replace(coalesce(p ->> 'cnae_code', ''), '[^0-9]', '', 'g'), '');
  v_acts text[];
begin
  if v_cnpj = '' then
    delete from public.diary_business_fiscal where business_id = v_b;
    return public.diary_mei(v_b);
  end if;
  if not private.cnpj_valid(v_cnpj) then
    raise exception 'cnpj_invalid' using errcode = '22023';
  end if;
  if v_cnae is not null and v_cnae !~ '^[0-9]{7}$' then
    raise exception 'cnae_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p -> 'activities', '[]'::jsonb)) <> 'array' then
    raise exception 'mei_activity_invalid' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct a order by a), '{}') into v_acts
    from jsonb_array_elements_text(coalesce(p -> 'activities', '[]'::jsonb)) a;
  if not v_acts <@ array['comercio', 'industria', 'servicos'] then
    raise exception 'mei_activity_invalid' using errcode = '22023';
  end if;
  if (p ->> 'opened_on') is not null and (p ->> 'opened_on')::date > private.sp_today() then
    raise exception 'mei_opened_in_future' using errcode = '22023';
  end if;

  insert into public.diary_business_fiscal
    (business_id, entrepreneur_id, cnpj, legal_name, cnae_code, cnae_text, opened_on, is_mei, activities, source, updated_at)
  values (v_b, v_me, v_cnpj,
          left(nullif(btrim(p ->> 'legal_name'), ''), 150),
          v_cnae,
          left(nullif(btrim(p ->> 'cnae_text'), ''), 200),
          (p ->> 'opened_on')::date,
          (p ->> 'is_mei')::boolean,
          v_acts,
          coalesce(nullif(p ->> 'source', ''), 'typed'),
          now())
  on conflict (business_id) do update
    set cnpj = excluded.cnpj, legal_name = excluded.legal_name, cnae_code = excluded.cnae_code,
        cnae_text = excluded.cnae_text, opened_on = excluded.opened_on, is_mei = excluded.is_mei,
        activities = excluded.activities, source = excluded.source, updated_at = now();

  -- A CNPJ that is a MEI makes the business a MEI.
  if (p ->> 'is_mei')::boolean then
    update public.diary_businesses set formalization = 'mei'
     where id = v_b and formalization is distinct from 'mei';
  end if;
  return public.diary_mei(v_b);
end;
$$;

revoke execute on function public.diary_mei(uuid, integer), public.diary_business_fiscal_set(uuid, jsonb) from public, anon;
grant execute on function public.diary_mei(uuid, integer), public.diary_business_fiscal_set(uuid, jsonb) to authenticated;
