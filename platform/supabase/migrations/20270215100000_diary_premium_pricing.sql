-- Diário Premium: the pricing assistant (decided 24/12/2026, ships with Premium).
--
-- She prices a product or a service in three steps. What the diary already
-- knows comes filled in (diary_pricing_context): her business expenses and
-- sales (averages of the last three complete months she recorded), her
-- pró-labore goal, her DAS if she is a MEI, and the card fee her mix of
-- payments implies. She saves the price she chooses (diary_prices).
--
-- The market range comes from a web search by the price-research Edge
-- Function: only the item and her city leave the diary, never who she is.
-- A search is kept for 30 days for the same item, kind and city, for every
-- subscriber; a kept one does not count. Ten new searches a month each.
--   price_research_begin  -- as her: Premium, the kept result or a slot;
--   price_research_finish -- the sender: the result, or a failure that gives
--                            the slot back.

-- ---------------------------------------------------------------------------
-- What the diary already knows
-- ---------------------------------------------------------------------------

/** The fee a sale pays, by how it was paid, in basis points: defaults she can change on the screen. */
create function private.pricing_fee_bps(p_method text)
returns integer
language sql immutable set search_path = ''
as $$
  select case p_method when 'debit_card' then 199 when 'credit_card' then 499 when 'voucher' then 600 else 0 end
$$;

create function public.diary_pricing_context(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b public.diary_businesses%rowtype;
  v_f public.diary_business_fiscal%rowtype;
  v_today date := private.sp_today();
  v_to date := date_trunc('month', private.sp_today())::date;
  v_from date := (date_trunc('month', private.sp_today()) - interval '3 months')::date;
  v_months integer;
  v_used integer;
begin
  select * into v_b from public.diary_businesses where id = private.diary_business(p_business_id);
  select * into v_f from public.diary_business_fiscal where business_id = v_b.id;
  select count(distinct date_trunc('month', j.occurred_on)) into v_months
    from public.journal_entries j
   where j.entrepreneur_id = v_me and j.business_id = v_b.id and j.voided_at is null
     and j.occurred_on >= v_from and j.occurred_on < v_to;
  select count(*) into v_used
    from public.price_research_log l
   where l.entrepreneur_id = v_me and not l.cached and l.status in ('pending', 'done')
     and l.created_at >= date_trunc('month', v_today)::timestamp at time zone 'America/Sao_Paulo';
  return (
    with lines as (
      select j.kind, j.category, j.payment_method, j.amount_cents
        from public.journal_entries j
       where j.entrepreneur_id = v_me and j.business_id = v_b.id and j.voided_at is null
         and j.occurred_on >= v_from and j.occurred_on < v_to
    )
    select jsonb_build_object(
      'premium', coalesce((private.diary_premium(v_me, v_today) ->> 'premium')::boolean, false),
      'business_id', v_b.id,
      'city', v_b.city,
      'state', v_b.state,
      'open_days', to_jsonb(coalesce(v_b.open_days, '{1,2,3,4,5,6,7}'::smallint[])),
      'pro_labore_cents', v_b.monthly_need_cents,
      'months', v_months,
      'expenses_cents', case when v_months > 0 then
        round((select coalesce(sum(amount_cents), 0) from lines
                where kind = 'expense' and category is distinct from 'withdrawal') / v_months::numeric)::bigint end,
      'sales_cents', case when v_months > 0 then
        round((select coalesce(sum(amount_cents), 0) from lines where kind = 'sale') / v_months::numeric)::bigint end,
      'fee_bps', (select case when sum(amount_cents) > 0 then
                    round(sum(amount_cents * private.pricing_fee_bps(payment_method)) / sum(amount_cents)::numeric)::integer
                  end from lines where kind = 'sale'),
      'das_cents', case when v_f.is_mei then
        (private.mei_das_value(extract(year from v_today)::integer, v_f.activities) ->> 'total_cents')::bigint end,
      'research', jsonb_build_object('limit', 10, 'left', greatest(10 - v_used, 0))
    )
  );
end $$;

-- ---------------------------------------------------------------------------
-- The prices she saves
-- ---------------------------------------------------------------------------

create table public.diary_prices (
  id                uuid primary key default gen_random_uuid(),
  entrepreneur_id   uuid not null references public.entrepreneurs (id) on delete cascade,
  business_id       uuid not null references public.diary_businesses (id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 1 and 80),
  kind              text not null check (kind in ('product', 'service')),
  unit              text check (unit is null or char_length(unit) <= 30),
  material_cents    bigint not null default 0 check (material_cents between 0 and 100000000),
  hours             numeric(6, 2) check (hours is null or (hours > 0 and hours <= 200)),
  minimum_cents     bigint check (minimum_cents is null or minimum_cents > 0),
  suggested_cents   bigint check (suggested_cents is null or suggested_cents > 0),
  price_cents       bigint not null check (price_cents between 1 and 100000000),
  market            jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index diary_prices_by_business on public.diary_prices (business_id, name);
alter table public.diary_prices enable row level security;
revoke all on public.diary_prices from public, anon, authenticated;

create function public.diary_prices(p_business_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'name', p.name, 'kind', p.kind, 'unit', p.unit,
           'material_cents', p.material_cents, 'hours', p.hours,
           'minimum_cents', p.minimum_cents, 'suggested_cents', p.suggested_cents,
           'price_cents', p.price_cents, 'market', p.market, 'updated_at', p.updated_at)
         order by lower(p.name)), '[]'::jsonb)
    from public.diary_prices p
   where p.business_id = private.diary_business(p_business_id) and p.entrepreneur_id = private.diary_me()
$$;

/** Saves a price: a new one without id, or one of hers with it. */
create function public.diary_price_save(p_price jsonb, p_business_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id, true);
  v_id uuid;
begin
  perform private.require_premium(v_me);
  begin
    if p_price ? 'id' and p_price ->> 'id' is not null then
      update public.diary_prices
         set name = btrim(p_price ->> 'name'), kind = p_price ->> 'kind', unit = nullif(btrim(p_price ->> 'unit'), ''),
             material_cents = coalesce((p_price ->> 'material_cents')::bigint, 0), hours = (p_price ->> 'hours')::numeric,
             minimum_cents = (p_price ->> 'minimum_cents')::bigint, suggested_cents = (p_price ->> 'suggested_cents')::bigint,
             price_cents = (p_price ->> 'price_cents')::bigint, market = p_price -> 'market', updated_at = now()
       where id = (p_price ->> 'id')::uuid and entrepreneur_id = v_me and business_id = v_b
      returning id into v_id;
      if v_id is null then
        raise exception 'no_such_price' using errcode = 'P0002';
      end if;
    else
      insert into public.diary_prices (entrepreneur_id, business_id, name, kind, unit, material_cents, hours,
                                       minimum_cents, suggested_cents, price_cents, market)
      values (v_me, v_b, btrim(p_price ->> 'name'), p_price ->> 'kind', nullif(btrim(p_price ->> 'unit'), ''),
              coalesce((p_price ->> 'material_cents')::bigint, 0), (p_price ->> 'hours')::numeric,
              (p_price ->> 'minimum_cents')::bigint, (p_price ->> 'suggested_cents')::bigint,
              (p_price ->> 'price_cents')::bigint, p_price -> 'market')
      returning id into v_id;
    end if;
  exception
    when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'price_invalid' using errcode = '22023';
  end;
  return public.diary_prices(v_b);
end $$;

create function public.diary_price_delete(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.diary_prices where id = p_id and entrepreneur_id = private.diary_me();
  if not found then
    raise exception 'no_such_price' using errcode = 'P0002';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- The market range
-- ---------------------------------------------------------------------------

create table public.price_research_cache (
  key           text primary key,
  item          text not null,
  kind          text not null check (kind in ('product', 'service')),
  city          text not null,
  state         text,
  result        jsonb not null,
  researched_at timestamptz not null default now()
);
alter table public.price_research_cache enable row level security;
revoke all on public.price_research_cache from public, anon, authenticated;

create table public.price_research_log (
  id              uuid primary key default gen_random_uuid(),
  entrepreneur_id uuid not null references public.entrepreneurs (id) on delete cascade,
  key             text not null,
  cached          boolean not null,
  status          text not null check (status in ('pending', 'done', 'failed')),
  cost_micro_usd  bigint,
  created_at      timestamptz not null default now(),
  finished_at     timestamptz
);
create index price_research_log_by_woman on public.price_research_log (entrepreneur_id, created_at);
alter table public.price_research_log enable row level security;
revoke all on public.price_research_log from public, anon, authenticated;

/** Lower case, single spaces, no accents' differences in case only: the same item searched the same way. */
create function private.pricing_norm(p_text text)
returns text
language sql immutable set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g'))
$$;

/**
 * As her, from the Edge Function: the kept result for this item and her city,
 * or a slot for a new search (and what to search for), or an error:
 * premium_required, pricing_needs_city, pricing_item_invalid, pricing_research_limit.
 */
create function public.price_research_begin(p_item text, p_kind text, p_business_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b public.diary_businesses%rowtype;
  v_item text := private.pricing_norm(p_item);
  v_key text;
  v_c public.price_research_cache%rowtype;
  v_used integer;
  v_id uuid;
begin
  perform private.require_premium(v_me);
  select * into v_b from public.diary_businesses where id = private.diary_business(p_business_id);
  if p_kind not in ('product', 'service') or char_length(v_item) not between 2 and 80 then
    raise exception 'pricing_item_invalid' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(v_b.city, '')), '') is null then
    raise exception 'pricing_needs_city' using errcode = 'P0001';
  end if;
  v_key := p_kind || '|' || v_item || '|' || private.pricing_norm(v_b.city) || '|' || private.pricing_norm(v_b.state);

  select * into v_c from public.price_research_cache
   where key = v_key and researched_at > now() - interval '30 days';
  if found then
    insert into public.price_research_log (entrepreneur_id, key, cached, status, finished_at)
    values (v_me, v_key, true, 'done', now());
    return jsonb_build_object('cached', true, 'result', v_c.result || jsonb_build_object('researched_at', v_c.researched_at));
  end if;

  -- One search at a time for her: two taps do not pay twice.
  perform pg_advisory_xact_lock(hashtextextended('price_research:' || v_me::text, 0));
  select count(*) into v_used
    from public.price_research_log l
   where l.entrepreneur_id = v_me and not l.cached
     and (l.status = 'done' or (l.status = 'pending' and l.created_at > now() - interval '10 minutes'))
     and l.created_at >= date_trunc('month', private.sp_today())::timestamp at time zone 'America/Sao_Paulo';
  if v_used >= 10 then
    raise exception 'pricing_research_limit' using errcode = 'P0001';
  end if;
  insert into public.price_research_log (entrepreneur_id, key, cached, status)
  values (v_me, v_key, false, 'pending') returning id into v_id;
  return jsonb_build_object('cached', false, 'research_id', v_id, 'item', btrim(p_item), 'kind', p_kind,
                            'city', btrim(v_b.city), 'state', nullif(btrim(coalesce(v_b.state, '')), ''));
end $$;

/** The sender: what the search found (kept for everyone), or null when it failed (the slot is given back). */
create function public.price_research_finish(p_research_id uuid, p_result jsonb, p_cost_micro_usd bigint default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_l public.price_research_log%rowtype;
  v_now timestamptz := now();
begin
  select * into v_l from public.price_research_log where id = p_research_id and status = 'pending' for update;
  if not found then
    raise exception 'no_such_research' using errcode = 'P0002';
  end if;
  if p_result is null then
    update public.price_research_log set status = 'failed', finished_at = v_now, cost_micro_usd = p_cost_micro_usd
     where id = p_research_id;
    return null;
  end if;
  insert into public.price_research_cache (key, item, kind, city, state, result, researched_at)
  values (v_l.key, split_part(v_l.key, '|', 2), split_part(v_l.key, '|', 1), split_part(v_l.key, '|', 3),
          nullif(split_part(v_l.key, '|', 4), ''), p_result, v_now)
  on conflict (key) do update set result = excluded.result, researched_at = excluded.researched_at;
  update public.price_research_log set status = 'done', finished_at = v_now, cost_micro_usd = p_cost_micro_usd
   where id = p_research_id;
  return p_result || jsonb_build_object('researched_at', v_now);
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke execute on function private.pricing_fee_bps(text), private.pricing_norm(text) from public, anon, authenticated;
revoke execute on function
  public.diary_pricing_context(uuid), public.diary_prices(uuid), public.diary_price_save(jsonb, uuid),
  public.diary_price_delete(uuid), public.price_research_begin(text, text, uuid),
  public.price_research_finish(uuid, jsonb, bigint)
  from public, anon;
grant execute on function
  public.diary_pricing_context(uuid), public.diary_prices(uuid), public.diary_price_save(jsonb, uuid),
  public.diary_price_delete(uuid), public.price_research_begin(text, text, uuid)
  to authenticated, service_role;
revoke execute on function public.price_research_finish(uuid, jsonb, bigint) from authenticated;
grant execute on function public.price_research_finish(uuid, jsonb, bigint) to service_role;
