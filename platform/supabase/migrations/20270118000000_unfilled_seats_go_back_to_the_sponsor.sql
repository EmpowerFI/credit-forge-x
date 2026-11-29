-- Unfilled seats go back to the sponsor.
--
-- Founder, 29/11/2026: a sponsor funds a campaign for its seats (at least 100
-- on Solana). If, when the campaign ends, fewer women took part than the seats
-- it paid for, the money of the seats nobody took goes back to the sponsor:
-- the whole seat, her reward and EmpowerFI's half together.
--
--   * A SEAT IS TAKEN by a participation, as everywhere since 20270107: a woman
--     who joined holds her seat even if she later left or did not complete.
--     What she did not earn stays EmpowerFI's, as the campaign terms say.
--   * A SEAT'S PRICE, in a dashboard campaign, is twice the reward per woman:
--     half is her reward, half is EmpowerFI's (Impact Marketing's 50/50). In
--     the reward's own currency.
--   * WHEN. Only once the campaign is over, since seats can be taken until its
--     last day. EmpowerFI returns the money by hand, as it pays the rewards,
--     and marks it here; the amount is frozen when it is marked.
--   * NO CAP, NO REFUND. A campaign without seats promised no number of women.
--
-- Campaigns paid into a vault on Solana settle the same rule on chain
-- (programs/empowerfi-rewards, refund_unfilled). This file is the dashboard's
-- side, for real campaigns paid in reais or dollars.
--
-- Additive only: one table and two functions. Nothing the diary calls changes.

create table public.program_sponsor_refunds (
  program_id     uuid primary key references public.programs (id) on delete restrict,
  unfilled_seats integer not null check (unfilled_seats > 0),
  amount_cents   bigint not null check (amount_cents > 0),
  currency       text not null check (currency in ('BRL', 'USD')),
  note           text check (note is null or char_length(note) <= 300),
  refunded_at    timestamptz not null default now(),
  refunded_by    uuid
);
alter table public.program_sponsor_refunds enable row level security;
revoke all on public.program_sponsor_refunds from anon, authenticated;

/**
 * What a campaign owes its sponsor for the seats nobody took: the seats, how
 * many were taken, the seat's price, the amount, whether the campaign is over
 * (only then is it owed), and the refund once marked.
 */
create function public.campaign_sponsor_refund(p_program_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_g public.programs%rowtype;
  v_taken integer;
  v_unfilled integer;
  v_price bigint;
  v_r public.program_sponsor_refunds%rowtype;
begin
  perform private.require_campaign_manager();
  select * into v_g from public.programs where id = p_program_id and not is_simulated and not is_default;
  if not found then
    raise exception 'no_such_campaign' using errcode = 'P0002';
  end if;
  select count(*) into v_taken from public.program_participants where program_id = p_program_id;
  v_unfilled := case when v_g.seats is null then null else greatest(v_g.seats - v_taken, 0) end;
  v_price := v_g.reward_cents * 2;
  select * into v_r from public.program_sponsor_refunds where program_id = p_program_id;
  return jsonb_build_object(
    'seats', v_g.seats,
    'taken', v_taken,
    'unfilled', v_unfilled,
    'seat_price_cents', v_price,
    'currency', v_g.reward_currency,
    'amount_cents', case when v_unfilled is null or v_price is null then null else v_unfilled * v_price end,
    'ended', v_g.period_end is not null and v_g.period_end < private.sp_today(),
    'period_end', v_g.period_end,
    'refunded_at', v_r.refunded_at,
    'refunded_cents', v_r.amount_cents,
    'refunded_seats', v_r.unfilled_seats,
    'refunded_note', v_r.note
  );
end $$;

/** EmpowerFI marks the sponsor refunded (the money sent by hand), or takes the mark back. */
create function public.campaign_sponsor_refund_mark(p_program_id uuid, p_refunded boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_due jsonb;
  v_note text := nullif(btrim(p_note), '');
begin
  perform private.require_campaign_manager();
  v_due := public.campaign_sponsor_refund(p_program_id);
  if not p_refunded then
    delete from public.program_sponsor_refunds where program_id = p_program_id;
    return public.campaign_sponsor_refund(p_program_id);
  end if;
  if not (v_due ->> 'ended')::boolean then
    raise exception 'campaign_not_over' using errcode = '22023';
  end if;
  if v_due ->> 'amount_cents' is null or (v_due ->> 'amount_cents')::bigint = 0 then
    raise exception 'nothing_to_refund' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'note_too_long' using errcode = '22023';
  end if;
  insert into public.program_sponsor_refunds (program_id, unfilled_seats, amount_cents, currency, note, refunded_by)
  values (p_program_id, (v_due ->> 'unfilled')::integer, (v_due ->> 'amount_cents')::bigint,
          v_due ->> 'currency', v_note, auth.uid())
  on conflict (program_id) do update set note = excluded.note;
  return public.campaign_sponsor_refund(p_program_id);
end $$;

revoke execute on function
  public.campaign_sponsor_refund(uuid),
  public.campaign_sponsor_refund_mark(uuid, boolean, text)
from public, anon;
grant execute on function
  public.campaign_sponsor_refund(uuid),
  public.campaign_sponsor_refund_mark(uuid, boolean, text)
to authenticated, service_role;
