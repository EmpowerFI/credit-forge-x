-- An attestation of engagement, not of credit.
--
-- The founder's decision (14/12/2026): sixty days of diary say that she kept
-- it, not that she is ready for a loan. There is no financial model yet, so:
--
--   * Her sixty days issue an "Atestado de engajamento", and ninety complete
--     it (three months, the period the readiness engine already uses). It is
--     hers to see, under Minha conta: the days she kept, her business month
--     by month, how her clients pay most often, and her biggest fixed and
--     variable expenses. diary_attestation() reads it.
--   * No share for a credit offer goes to a partner, at any number of days,
--     until the financial model exists. private.credit_offers_paused() is the
--     switch; share_propose refuses while it holds, and the automatic proposal
--     (which already swallows P0001) leaves the benefit waiting. The console
--     learns it from share_candidates' credit_paused.
--
-- The days are hers, across her businesses, and only those in her diary
-- (private.day_in_her_diary, 20270202): a statement's day before her diary
-- began is history, not engagement. The money is the business she chose,
-- counted as her month statement counts it (a line paid on the spot on its
-- day, an instalment on the day it falls due), from her diary's first day.

-- ---------------------------------------------------------------------------
-- Fixed and variable expenses
-- ---------------------------------------------------------------------------

/**
 * Whether an expense category is a fixed cost, a variable one, or neither.
 * Equipment is an investment, what she took home is her pay, and "other"
 * could be either: none of them is ranked. Marketing is variable by default;
 * the attestation counts it as fixed only when she spends about the same on
 * it month after month (private.marketing_is_steady).
 */
create function private.expense_nature(p_category text)
returns text
language sql immutable set search_path = ''
as $$
  select case p_category
    when 'rent_utilities' then 'fixed'     -- aluguel, água, luz, internet
    when 'staff'          then 'fixed'     -- ajudante ou funcionário
    when 'debt'           then 'fixed'     -- parcela de empréstimo
    when 'stock'          then 'variable'  -- mercadoria ou matéria-prima
    when 'packaging'      then 'variable'  -- embalagem
    when 'fees'           then 'variable'  -- taxa da maquininha
    when 'app_fees'       then 'variable'  -- taxa de app ou marketplace
    when 'transport'      then 'variable'  -- transporte e entrega
    when 'marketing'      then 'variable'  -- divulgação, unless steady
  end
$$;

-- ---------------------------------------------------------------------------
-- The attestation
-- ---------------------------------------------------------------------------

/**
 * Her marketing is a fixed cost when, in each of the last three complete
 * months, she spent on it within 10% of what she spent on average over the
 * three. Fewer than three such months, or a month without any, and it stays
 * variable. Founder decision, 15 Dec 2026.
 */
create function private.marketing_is_steady(p_months bigint[])
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(array_length(p_months, 1), 0) = 3
     and (select min(c) > 0
             and max(c) <= 1.1 * avg(c)
             and min(c) >= 0.9 * avg(c)
            from unnest(p_months) c)
$$;

/** The days she keeps for the attestation to be issued, and to be complete. */
create function private.attestation_days()
returns table (issue integer, complete integer)
language sql immutable set search_path = ''
as $$ select 60, 90 $$;

/**
 * Her Atestado de engajamento: building until sixty days of diary, issued at
 * sixty, complete at ninety. The money is the business asked for (or her
 * first), from her diary's first day to today.
 */
create function public.diary_attestation(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id);
  v_today date := private.sp_today();
  v_since date;
  v_kept integer;
  v_issue integer;
  v_complete integer;
  v_issued_on date;
  v_completed_on date;
begin
  select a.issue, a.complete into v_issue, v_complete from private.attestation_days() a;
  v_since := private.diary_start(v_me);
  v_kept := private.journal_days_kept(v_me);

  -- The day her sixtieth (and ninetieth) day of diary fell on.
  select max(d.day) filter (where d.n = v_issue), max(d.day) filter (where d.n = v_complete)
    into v_issued_on, v_completed_on
    from (select j.day, row_number() over (order by j.day) as n
            from public.journal_days j
           where j.entrepreneur_id = v_me
             and private.day_in_her_diary(j.entrepreneur_id, j.day, j.from_statement)) d;

  return (
    with lines as (
      select date_trunc('month', e.occurred_on)::date as month, e.id, e.kind, e.category, e.payment_method, e.amount_cents
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is null and e.occurred_on between v_since and v_today
      union all
      select date_trunc('month', i.due_on)::date, e.id, e.kind, e.category, e.payment_method, i.amount_cents
        from public.journal_entries e
       cross join lateral private.journal_instalments(e.amount_cents, e.installments, e.due_on) i
       where e.business_id = v_b and e.voided_at is null
         and e.due_on is not null and e.occurred_on >= v_since
         and i.due_on between v_since and v_today
    ),
    months as (
      select m::date as month from generate_series(date_trunc('month', v_since), date_trunc('month', v_today), interval '1 month') m
    ),
    by_month as (
      select mo.month,
             coalesce(sum(l.amount_cents) filter (where l.kind = 'sale'), 0) as sales,
             coalesce(sum(l.amount_cents) filter (where l.kind = 'expense' and l.category is distinct from 'withdrawal'), 0) as expenses
        from months mo left join lines l on l.month = mo.month
       group by mo.month
    ),
    -- How her clients pay most often: the sales she wrote down in the period, by line.
    sold as (
      select e.payment_method, count(*) as lines, sum(e.amount_cents) as cents
        from public.journal_entries e
       where e.business_id = v_b and e.voided_at is null and e.kind = 'sale'
         and e.occurred_on between v_since and v_today
       group by e.payment_method
    ),
    -- What she spent on marketing in each of the last three complete months of her diary.
    marketing as (
      select mo.month, coalesce(sum(l.amount_cents) filter (where l.kind = 'expense' and l.category = 'marketing'), 0)::bigint as cents
        from months mo left join lines l on l.month = mo.month
       where (mo.month + interval '1 month')::date <= v_today
       group by mo.month
       order by mo.month desc
       limit 3
    ),
    spent as (
      select case when l.category = 'marketing'
                   and private.marketing_is_steady((select array_agg(m.cents) from marketing m))
                  then 'fixed' else private.expense_nature(l.category) end as nature,
             l.category, sum(l.amount_cents) as cents
        from lines l
       where l.kind = 'expense' and private.expense_nature(l.category) is not null
       group by l.category
    )
    select jsonb_build_object(
      'status', case when v_kept >= v_complete then 'complete' when v_kept >= v_issue then 'issued' else 'building' end,
      'days_kept', v_kept,
      'issue_days', v_issue,
      'complete_days', v_complete,
      'since', v_since,
      'to', v_today,
      'issued_on', v_issued_on,
      'completed_on', v_completed_on,
      'business', (select jsonb_build_object('name', b.name, 'sector', b.sector, 'city', b.city, 'state', b.state)
                     from public.diary_businesses b where b.id = v_b),
      'months', (select jsonb_agg(jsonb_build_object(
                   'period', to_char(bm.month, 'YYYY-MM'),
                   'complete', v_today > (bm.month + interval '1 month - 1 day')::date,
                   'days_kept', (select count(*) from public.diary_business_days d
                                  where d.business_id = v_b and d.day >= v_since
                                    and date_trunc('month', d.day) = bm.month),
                   'sales_cents', bm.sales,
                   'expenses_cents', bm.expenses,
                   'result_cents', bm.sales - bm.expenses) order by bm.month)
                   from by_month bm),
      'payment', (select jsonb_build_object('method', s.payment_method, 'lines', s.lines, 'cents', s.cents,
                                            'total_lines', (select sum(x.lines) from sold x))
                    from sold s order by s.lines desc, s.cents desc limit 1),
      'biggest_fixed', (select jsonb_build_object('category', s.category, 'cents', s.cents)
                          from spent s where s.nature = 'fixed' order by s.cents desc limit 1),
      'biggest_variable', (select jsonb_build_object('category', s.category, 'cents', s.cents)
                             from spent s where s.nature = 'variable' order by s.cents desc limit 1)
    )
  );
end $$;

-- ---------------------------------------------------------------------------
-- No credit offer until the financial model exists
-- ---------------------------------------------------------------------------

/** True while no share for a credit offer may go to a partner: until the financial model exists. */
create function private.credit_offers_paused()
returns boolean
language sql immutable set search_path = ''
as $$ select true $$;

-- As 20261123's, with the pause before the sixty days.
create or replace function private.share_propose(
  p_entrepreneur_id uuid,
  p_recipient_id uuid,
  p_purpose text,
  p_indicators text[],
  p_months integer,
  p_valid_days integer,
  p_grant_id uuid,
  p_proposed_by uuid
)
returns public.share_authorisations
language plpgsql security definer set search_path = ''
as $$
declare
  v_recipient public.passport_recipients%rowtype;
  v_keys text[];
  v_ids uuid[];
  v_periods text[];
  v_lines text;
  v_text text;
  v_sim boolean;
  v_row public.share_authorisations;
begin
  select * into v_recipient from public.passport_recipients where id = p_recipient_id;
  if not found or not v_recipient.active then
    raise exception 'no_such_recipient' using errcode = 'P0002';
  end if;
  if private.share_purpose_text(p_purpose) is null then
    raise exception 'no_such_purpose: %', p_purpose using errcode = '22023';
  end if;
  -- Sixty days are engagement, not credit: no credit offer at all until the
  -- financial model exists (20270203). P0001, so the automatic proposal
  -- leaves the benefit waiting.
  if p_purpose = 'credit_offer' and private.credit_offers_paused() then
    raise exception 'credit_offers_paused' using errcode = 'P0001';
  end if;
  -- No credit before sixty days of journal: a share for a credit offer waits
  -- until she has kept that many.
  if p_purpose = 'credit_offer' and private.journal_days_kept(p_entrepreneur_id) < private.credit_gate_days() then
    raise exception 'too_early_for_credit: % of % days kept',
      private.journal_days_kept(p_entrepreneur_id), private.credit_gate_days() using errcode = 'P0001';
  end if;
  if p_months is null or p_months not between 1 and 12 then
    raise exception 'a share covers 1 to 12 months' using errcode = '22023';
  end if;
  if p_valid_days is null or p_valid_days not between 1 and 90 then
    raise exception 'a share lasts 1 to 90 days' using errcode = '22023';
  end if;
  -- The vocabulary's order, whatever order they came in; anything outside it refuses.
  select array_agg(v.key order by v.ord) into v_keys
    from private.share_indicators() v where v.key = any (p_indicators);
  if v_keys is null or cardinality(v_keys) <> (select count(distinct k) from unnest(p_indicators) k) then
    raise exception 'unknown_indicator' using errcode = '22023';
  end if;

  select array_agg(c.id order by c.period), array_agg(c.period order by c.period),
         string_agg(private.share_month_line(c.indicators, c.period, v_keys), E'\n' order by c.period)
    into v_ids, v_periods, v_lines
    from (select distinct on (s.period) s.id, s.period, s.indicators
            from public.metric_snapshots s
           where s.entrepreneur_id = p_entrepreneur_id
           order by s.period desc, s.version desc
           limit p_months) c;
  if v_ids is null then
    raise exception 'nothing_to_share' using errcode = 'P0001';
  end if;

  v_text := concat_ws(E'\n',
    '🔐 *Antes de compartilhar, veja exatamente o que vai.*',
    '',
    '*Para quem:* ' || v_recipient.name,
    '*Para quê:* ' || private.share_purpose_text(p_purpose),
    '*Por quanto tempo:* ' || p_valid_days || ' dias a partir da sua autorização. Depois disso, '
      || v_recipient.name || ' não consegue mais consultar.',
    '',
    '*O que vai:*',
    v_lines,
    '',
    'São os números do seu diário, marcados como *declarados por você*.',
    '*Não vai:* o seu nome, telefone ou CPF, nem cada venda ou gasto separado. No lugar do seu nome vai um código. '
      || 'Se ' || v_recipient.name || ' quiser fazer uma oferta, a EmpowerFI te avisa por aqui.',
    '',
    'Responda *AUTORIZO* para compartilhar ou *NÃO* para não compartilhar. Você tem 7 dias para responder, '
      || 'e pode encerrar quando quiser escrevendo *AUTORIZAÇÕES*.');

  select e.is_simulated into v_sim from public.entrepreneurs e where e.id = p_entrepreneur_id;

  update public.share_authorisations set status = 'lapsed'
   where entrepreneur_id = p_entrepreneur_id and status = 'proposed';

  insert into public.share_authorisations
    (entrepreneur_id, subject_ref, recipient_id, purpose, indicators, snapshot_ids, periods, valid_days,
     text_version, preview_text, preview_sha256, grant_id, proposed_by, is_simulated)
  values
    (p_entrepreneur_id, private.passport_subject(p_entrepreneur_id), p_recipient_id, p_purpose, v_keys,
     v_ids, v_periods, p_valid_days, 'share-preview-v1', v_text,
     encode(extensions.digest(convert_to(v_text, 'UTF8'), 'sha256'), 'hex'), p_grant_id, p_proposed_by,
     coalesce(v_sim, false))
  returning * into v_row;
  return v_row;
end;
$$;

-- As 20261123's, and it says whether credit offers are paused.
create or replace function public.share_candidates()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_empowerfi_staff() then
    raise exception 'not_allowed_to_read_shares' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'entrepreneur_id', g.entrepreneur_id,
      'first_name', split_part(coalesce(e.display_name, ''), ' ', 1),
      'grant_code', g.code, 'title', m.title, 'partner_name', m.partner_name, 'recipient_code', m.recipient_code,
      'kept_days', g.kept_days, 'earned_at', g.granted_at,
      'days_kept_total', private.journal_days_kept(g.entrepreneur_id), 'credit_gate_days', private.credit_gate_days(),
      'credit_paused', private.credit_offers_paused(),
      'closed_months', (select count(distinct ms.period) from public.metric_snapshots ms where ms.entrepreneur_id = g.entrepreneur_id))
      order by g.granted_at)
      from public.reward_grants g
      join public.entrepreneurs e on e.id = g.entrepreneur_id
      join public.reward_milestones m on m.programme_id = g.programme_id and m.code = g.code
     where g.status = 'awaiting_consent'
       and not exists (select 1 from public.share_authorisations s
                        where s.grant_id = g.id and s.status in ('proposed', 'authorised'))), '[]'::jsonb);
end;
$$;

revoke execute on function private.expense_nature(text) from public, anon, authenticated;
revoke execute on function private.marketing_is_steady(bigint[]) from public, anon, authenticated;
revoke execute on function private.attestation_days() from public, anon, authenticated;
revoke execute on function private.credit_offers_paused() from public, anon, authenticated;
revoke execute on function public.diary_attestation(uuid) from public, anon;
grant execute on function public.diary_attestation(uuid) to authenticated;
