-- A vault returns its unfilled seats to its sponsor.
--
-- Founder, 29/11/2026 (with 20270118 for dashboard campaigns): a sponsor pays
-- for its seats, but only the seats taken are spent. The rewards program
-- (refund_unfilled, SETTLE_AFTER) now settles a vault campaign this way:
--
--   * THE SEATS TAKEN are the women the last attestation counted as enrolled,
--     never more than the seats. They are final three days after the
--     campaign's end (ends_at = the day after period_end, at midnight in São
--     Paulo; SETTLE_AFTER = 3 days): the program refuses an attestation after
--     that.
--   * THE UNFILLED SEATS go back to the sponsor, whole, once: price times the
--     seats nobody took, less anything EmpowerFI took beyond its half of the
--     seats taken (a campaign whose half left before this rule), so the
--     women's rewards are never touched.
--   * EMPOWERFI'S HALF is half of the seats taken, and leaves the vault only
--     once they are final.
--
-- Here: the settlement read the program's way (private.vault_settlement), the
-- dashboard's figures and EmpowerFI's withdrawal on that rule, and the refund
-- as a payout operation reward-payout sends (vault_refunds_due queues it).
--
-- payout_ops gains a kind; house_withdrawals, house_withdraw and
-- payout_op_next are 20270104's with the settlement. Nothing the diary calls
-- changes.

-- ------------------------------------------------------------ the queue

alter table public.payout_ops drop constraint payout_ops_kind_check;
alter table public.payout_ops add constraint payout_ops_kind_check
  check (kind in ('set_payout', 'withdraw_reward', 'withdraw_house', 'refund_unfilled'));
alter table public.payout_ops drop constraint an_op_is_hers_or_a_campaigns;
alter table public.payout_ops add constraint an_op_is_hers_or_a_campaigns check (
  (kind in ('set_payout', 'withdraw_reward') and entrepreneur_id is not null and program_id is null)
  or (kind in ('withdraw_house', 'refund_unfilled') and program_id is not null and entrepreneur_id is null));

-- ------------------------------------------------------------ the settlement

/**
 * A vault campaign settled the program's way: the seats taken, when they are
 * final, EmpowerFI's half of them and what it took, and the unfilled seats'
 * refund (what is owed, and what went back).
 */
create function private.vault_settlement(p_program_id uuid)
returns table (
  seats integer, filled integer, settles_at timestamptz, settled boolean,
  house_share_units bigint, house_withdrawn_units bigint,
  refund_units bigint, refunded_units bigint, refund_in_flight boolean
)
language sql stable security definer set search_path = ''
as $$
  with v as (
    select cv.*, g.period_end,
           least(coalesce((select a.enrolled from public.campaign_attestations a
                            where a.program_id = cv.program_id and a.status = 'confirmed'
                            order by a.as_of desc, a.confirmed_at desc limit 1), 0), cv.seats) as filled
      from public.campaign_vaults cv
      join public.programs g on g.id = cv.program_id
     where cv.program_id = p_program_id
  ), o as (
    select coalesce(sum(amount_units) filter (where kind = 'withdraw_house' and status = 'confirmed'), 0)::bigint as house_out,
           coalesce(sum(amount_units) filter (where kind = 'refund_unfilled' and status = 'confirmed'), 0)::bigint as refunded,
           coalesce(bool_or(kind = 'refund_unfilled' and status in ('pending', 'sent')), false) as refund_in_flight
      from public.payout_ops where program_id = p_program_id
  ), s as (
    select v.seats, v.filled,
           ((v.period_end + 1 + 3)::timestamp at time zone 'America/Sao_Paulo') as settles_at,
           least(v.price_per_seat_units * v.filled * v.house_share_bps / 10000,
                 v.funded_units * v.house_share_bps / 10000)::bigint as house_share,
           (v.price_per_seat_units * (v.seats - v.filled))::bigint as unfilled_value
      from v
  )
  select s.seats, s.filled, s.settles_at, now() >= s.settles_at,
         s.house_share, o.house_out,
         -- Owed once, less anything EmpowerFI took beyond its half of the seats taken.
         case when o.refunded > 0 then 0
              else greatest(s.unfilled_value - greatest(o.house_out - s.house_share, 0), 0) end,
         o.refunded, o.refund_in_flight
    from s, o
$$;
revoke execute on function private.vault_settlement(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------ EmpowerFI's half

/** Each vault campaign: EmpowerFI's half of the seats taken, what it took, what is left, and the refund. */
create or replace function public.house_withdrawals()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_campaign_manager();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'program_id', v.program_id, 'name', g.name, 'house_wallet', v.house_wallet,
             'decimals', v.mint_decimals,
             'seats', st.seats, 'filled', st.filled,
             'settles_at', st.settles_at, 'settled', st.settled,
             'house_share_units', st.house_share_units,
             'withdrawn_units', st.house_withdrawn_units,
             'left_units', greatest(st.house_share_units - st.house_withdrawn_units, 0),
             'refund_units', st.refund_units,
             'refunded_units', st.refunded_units,
             'sponsor_wallet', v.sponsor_wallet,
             'in_flight', exists (select 1 from public.payout_ops o where o.program_id = v.program_id
                                   and o.status in ('pending', 'sent')),
             'last_signature', (select o.signature from public.payout_ops o where o.program_id = v.program_id
                                  and o.kind = 'withdraw_house' and o.status = 'confirmed'
                                order by o.confirmed_at desc limit 1),
             'refund_signature', (select o.signature from public.payout_ops o where o.program_id = v.program_id
                                    and o.kind = 'refund_unfilled' and o.status = 'confirmed'
                                  order by o.confirmed_at desc limit 1)
           ) order by g.period_start desc, g.name)
      from public.campaign_vaults v
      join public.programs g on g.id = v.program_id
      cross join lateral private.vault_settlement(v.program_id) st
  ), '[]'::jsonb);
end $$;

create or replace function public.house_withdraw(p_program_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.campaign_vaults%rowtype;
  st record;
begin
  perform private.require_campaign_manager();
  select * into v from public.campaign_vaults where program_id = p_program_id;
  if v.program_id is null then
    raise exception 'no_such_campaign' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.payout_ops where program_id = p_program_id and status in ('pending', 'sent')) then
    raise exception 'payout_in_flight' using errcode = '55000';
  end if;
  select * into st from private.vault_settlement(p_program_id);
  if not st.settled then
    raise exception 'not_settled_yet' using errcode = '22023', detail = st.settles_at::text;
  end if;
  if st.house_share_units <= st.house_withdrawn_units then
    raise exception 'nothing_to_withdraw' using errcode = '22023';
  end if;
  insert into public.payout_ops (kind, program_id, destination, requested_by)
  values ('withdraw_house', p_program_id, v.house_wallet, auth.uid());
  return public.house_withdrawals();
end $$;

-- ------------------------------------------------------------ the refund

/**
 * reward-payout, each run: queues the unfilled seats' refund of every vault
 * campaign whose seats are final, that owes one, and has nothing in flight.
 * How many were queued.
 */
create function public.vault_refunds_due()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  n integer := 0;
begin
  for v in
    select cv.program_id, cv.sponsor_wallet
      from public.campaign_vaults cv
      cross join lateral private.vault_settlement(cv.program_id) st
     where st.settled and st.refund_units > 0 and not st.refund_in_flight
       and not exists (select 1 from public.payout_ops o where o.program_id = cv.program_id
                        and o.status in ('pending', 'sent'))
  loop
    insert into public.payout_ops (kind, program_id, destination)
    values ('refund_unfilled', v.program_id, v.sponsor_wallet)
    on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.vault_refunds_due() from public, anon, authenticated;
grant execute on function public.vault_refunds_due() to service_role;

-- ------------------------------------------------------------ for reward-payout

/** As 20270104's, with what a house withdrawal or a refund sends, the program's way, and the sponsor. */
create or replace function public.payout_op_next()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'id', o.id, 'kind', o.kind, 'status', o.status, 'destination', o.destination,
           'signature', o.signature, 'last_valid_block_height', o.last_valid_block_height,
           'wallet_ref', w.ref, 'wallet_address', w.address,
           'program_address', cv.program_address, 'campaign_address', cv.campaign_address,
           'vault_address', cv.vault_address, 'mint', cv.mint, 'operator_wallet', cv.operator_wallet,
           'house_wallet', cv.house_wallet, 'sponsor_wallet', cv.sponsor_wallet,
           -- What the program will send of EmpowerFI's half: all it has not taken yet of the seats taken.
           'house_left_units', case when o.kind = 'withdraw_house' then
             (select greatest(st.house_share_units - st.house_withdrawn_units, 0) from private.vault_settlement(o.program_id) st) end,
           -- What the program will send back: the unfilled seats, whole, less any excess EmpowerFI took.
           'refund_units', case when o.kind = 'refund_unfilled' then
             (select st.refund_units from private.vault_settlement(o.program_id) st) end)
    from public.payout_ops o
    left join private.reward_wallets w on w.entrepreneur_id = o.entrepreneur_id
    left join lateral (
      select v.* from public.campaign_vaults v
       where (o.program_id is not null and v.program_id = o.program_id)
          or (o.program_id is null and exists (
                select 1 from public.campaign_payments p
                 where p.program_id = v.program_id and p.wallet_ref = w.ref and p.status = 'confirmed'))
       order by v.funded_at desc limit 1) cv on true
   where o.status in ('pending', 'sent')
   order by (o.status = 'sent') desc, o.created_at
   limit 1
$$;
