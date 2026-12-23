// diary-billing — she pays for Diário Premium (20270212, PLAN_PREMIUM.md phase 2).
//
// Three doors:
//
//   POST + her session          { action: "subscribe", plan, document? }  a QR code: monthly by Pix
//                               Automático (pays the first month and authorizes the next), or the
//                               year by one Pix. Her CPF/CNPJ goes to the PSP once, never to our DB.
//                               { action: "cancel" }    nothing renews; what she paid lasts.
//                               { action: "refund" }    within 7 days of paying: all of it back.
//                               { action: "simulate", what }  dev only: the simulator's events.
//                               Each answers with public.diary_premium() as she would read it.
//   POST + asaas-access-token   Asaas's webhook. Each event counts once (diary_billing_events).
//   POST + x-diary-billing-secret  the daily reconciliation from pg_cron: asks Asaas about live
//                               authorizations and recent QR codes, applies what a lost webhook
//                               would have.
//
// Secrets (by name; values only in Supabase secrets, never in the repo):
//   BILLING_PSP                asaas | simulator. Unset = simulator: nothing real is ever charged
//                              by accident.
//   BILLING_MONTHLY_SIMULATED  "true": with BILLING_PSP=asaas, the monthly plan still goes to the
//                              simulator (Asaas's sandbox cannot simulate Pix Automático) while the
//                              customer, the annual Pix and refunds use the real sandbox.
//   ASAAS_API_KEY, ASAAS_ENV (sandbox | production; default sandbox), ASAAS_WEBHOOK_TOKEN
//   BILLING_PAYEE_NAME         the name her bank will show (the Asaas account's: Guessanti).
//   BILLING_NFSE_SERVICE_ID or BILLING_NFSE_SERVICE_CODE; BILLING_NFSE_SERVICE_NAME, BILLING_NFSE_ISS,
//   BILLING_NFSE_NOTE (all three optional)   the accountant's settings for Guessanti IT's notas fiscais
//                              (20270215). Missing: no nota is asked of Asaas; payments wait for them.
//   DIARY_BILLING_SECRET       the reconciliation's shared secret (vault: diary_billing_secret).
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY from the runtime.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  asaas, type Checkout, fromAsaasInvoiceWebhook, fromAsaasWebhook, type InvoiceAnswer, invoiceConfig, type NeutralEvent,
  payerDocument, type Plan, type Psp, type PspName, PspError, type Simulation, SIMULATIONS, simulatedEvents, simulator,
  tokenMatches,
} from "../_shared/billing.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

// ------------------------------------------------------------------ which PSP

const SIM = simulator();
let real: Psp | null = null;
function asaasPsp(): Psp {
  real ??= asaas(
    env("ASAAS_API_KEY"), Deno.env.get("ASAAS_ENV") === "production" ? "production" : "sandbox", fetch,
    invoiceConfig((name) => Deno.env.get(name)),
  );
  return real;
}
const configured = (): "asaas" | "simulator" => (Deno.env.get("BILLING_PSP") === "asaas" ? "asaas" : "simulator");

function pspFor(plan: Plan): Psp {
  if (configured() === "simulator") return SIM;
  if (plan === "monthly" && Deno.env.get("BILLING_MONTHLY_SIMULATED") === "true") return SIM;
  return asaasPsp();
}

function pspNamed(name: string | null | undefined): Psp | null {
  if (name === "simulator") return SIM;
  if (name === "asaas") return asaasPsp();
  return null;
}

const simulatorAllowed = () => pspFor("monthly").name === "simulator" || pspFor("annual").name === "simulator";

// ------------------------------------------------------------------ applying an event

async function apply(psp: PspName, ev: NeutralEvent, body: unknown = {}) {
  const { data, error } = await db.rpc("diary_billing_apply", {
    p_psp: psp, p_event_id: ev.eventId, p_kind: ev.kind, p_data: ev.data, p_body: body,
  });
  if (error) throw new Error(`apply failed: ${error.message}`);
  const result = data as {
    retry?: { instruction_ref: string; due_on: string } | null;
    cancel_authorization?: { checkout_id: string; psp: string; authorization_ref: string } | null;
    applied?: string;
    ignored?: string;
  };
  // A failed monthly charge: ask for the next attempt the database chose.
  if (result?.retry) {
    try {
      await pspNamed(psp)?.retry(result.retry.instruction_ref, result.retry.due_on);
    } catch (e) {
      console.error("diary-billing: retry request failed", e instanceof Error ? e.message : e);
    }
  }
  // She moved to a lower price and paid it: her old authorization must not charge again.
  if (result?.cancel_authorization) await endOldAuthorization(result.cancel_authorization);
  return result;
}

/**
 * Cancels the authorization a lower price replaced. A failure is retried by
 * the daily reconciliation (diary_billing_reconcile_list.switches).
 */
async function endOldAuthorization(s: { checkout_id: string; psp: string; authorization_ref: string }): Promise<boolean> {
  const psp = pspNamed(s.psp);
  if (!psp) return false;
  try {
    try {
      await psp.cancelAuthorization(s.authorization_ref);
    } catch (e) {
      // Already ended (she cancelled it in her bank, or an earlier try went through): done all the same.
      if ((await psp.authorizationState(s.authorization_ref))?.kind !== "authorization_ended") throw e;
    }
    const { error } = await db.rpc("diary_billing_switch_done", { p_checkout_id: s.checkout_id });
    if (error) throw new Error(error.message);
    return true;
  } catch (e) {
    console.error("diary-billing: old authorization not cancelled yet", e instanceof Error ? e.message : e);
    return false;
  }
}

// ------------------------------------------------------------------ notas fiscais

const spToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

async function invoiceSaid(psp: PspName, paymentRef: string | null, a: InvoiceAnswer) {
  const { error } = await db.rpc("diary_billing_invoice_update", {
    p_psp: psp, p_payment_ref: paymentRef, p_invoice_ref: a.ref, p_status: a.status,
    p_number: a.number, p_url: a.url, p_error: a.error,
  });
  if (error) throw new Error(`invoice update failed: ${error.message}`);
}

/**
 * Asks the PSP for the notas the database says are due, and for the
 * cancellations; with check (the daily reconciliation), also for the state of
 * notas whose webhook is late. Never throws: what fails waits for the next call.
 */
async function invoices(name: PspName, check = false): Promise<{ asked: number; failed: number }> {
  const tally = { asked: 0, failed: 0 };
  const psp = pspNamed(name);
  if (!psp?.invoicesReady) {
    if (psp) console.log(`diary-billing: notas fiscais are not configured for ${name}; payments wait`);
    return tally;
  }
  const { data, error } = await db.rpc("diary_billing_invoice_work", { p_psp: name, p_check: check });
  if (error) {
    console.error("diary-billing: invoice work failed", error.message);
    return tally;
  }
  const work = data as {
    issue: { payment_ref: string; plan: Plan; amount_cents: number; starts_on: string | null; paid_until: string | null }[];
    cancel: { payment_ref: string; invoice_ref: string }[];
    check: { payment_ref: string; invoice_ref: string }[];
  };
  const failed = async (paymentRef: string, e: unknown) => {
    tally.failed++;
    console.error("diary-billing: nota fiscal", why(e));
    await db.rpc("diary_billing_invoice_failed", { p_psp: name, p_payment_ref: paymentRef, p_error: why(e) });
  };
  for (const x of work.issue) {
    try {
      const a = await psp.issueInvoice({
        paymentRef: x.payment_ref, plan: x.plan, amountCents: x.amount_cents, startsOn: x.starts_on, paidUntil: x.paid_until,
        today: spToday(),
      });
      await invoiceSaid(name, x.payment_ref, a);
      tally.asked++;
    } catch (e) {
      await failed(x.payment_ref, e);
    }
  }
  for (const x of work.cancel) {
    try {
      await invoiceSaid(name, x.payment_ref, await psp.cancelInvoice(x.invoice_ref));
      tally.asked++;
    } catch (e) {
      await failed(x.payment_ref, e);
    }
  }
  for (const x of work.check) {
    try {
      const a = await psp.invoiceState(x.invoice_ref);
      if (a) await invoiceSaid(name, x.payment_ref, a);
    } catch (e) {
      tally.failed++;
      console.error("diary-billing: nota fiscal state", why(e));
    }
  }
  return tally;
}

// ------------------------------------------------------------------ her doors

interface Me {
  id: string;
  caller: SupabaseClient;
}

async function whoIs(authorization: string): Promise<Me | Response> {
  const caller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: who, error } = await caller.auth.getUser();
  if (error || !who.user) return json({ error: "not_signed_in" }, 401);
  const { data: me } = await db.from("entrepreneurs").select("id").eq("profile_id", who.user.id).maybeSingle();
  if (!me) return json({ error: "not_enrolled" }, 403);
  return { id: me.id, caller };
}

async function herPremium(me: Me): Promise<Response> {
  const { data, error } = await me.caller.rpc("diary_premium");
  if (error) return json({ error: "read_failed" }, 500);
  return json(data);
}

// Per instance: enough to stop a stuck button from opening QR codes in a loop.
const recent = new Map<string, number[]>();
function tooMany(id: string, perHour: number): boolean {
  const now = Date.now();
  const list = (recent.get(id) ?? []).filter((t) => now - t < 3_600_000);
  if (list.length >= perHour) return true;
  recent.set(id, [...list, now]);
  return false;
}

/** Errors the database raises on purpose, passed to the diary by name. */
const KNOWN = new Set(["premium_closed", "premium_plan_invalid", "premium_already_subscribed", "premium_already_paid", "not_enrolled"]);
const known = (message: string | undefined) => (message && KNOWN.has(message) ? message : null);

async function subscribe(me: Me, plan: unknown, document: unknown): Promise<Response> {
  if (plan !== "monthly" && plan !== "annual") return json({ error: "premium_plan_invalid" }, 400);
  if (tooMany(me.id, 10)) return json({ error: "too_many_attempts" }, 429);
  const psp = pspFor(plan);

  const { data: co, error } = await db.rpc("diary_billing_checkout_start", { p_entrepreneur_id: me.id, p_plan: plan, p_psp: psp.name });
  if (error) return json({ error: known(error.message) ?? "checkout_failed" }, known(error.message) ? 409 : 500);
  const checkout = co as Checkout;
  const fail = async (code: string, status: number) => {
    await db.rpc("diary_billing_checkout_failed", { p_checkout_id: checkout.checkout_id });
    return json({ error: code }, status);
  };

  let customerRef = checkout.customer_ref;
  try {
    if (!customerRef) {
      const doc = payerDocument(document);
      if (!doc) return await fail("document_invalid", 400);
      customerRef = await psp.ensureCustomer({ name: checkout.name, email: checkout.email, document: doc, externalRef: me.id });
      const { error: setError } = await db.rpc("diary_billing_customer_set", {
        p_entrepreneur_id: me.id, p_psp: psp.name, p_customer_ref: customerRef,
      });
      if (setError) throw new Error(setError.message);
    }
    const qr = plan === "monthly" ? await psp.monthly(checkout, customerRef) : await psp.annual(checkout, customerRef);
    const { error: readyError } = await db.rpc("diary_billing_checkout_ready", {
      p_checkout_id: checkout.checkout_id, p_psp_ref: qr.ref, p_subscription_ref: qr.subscriptionRef,
      p_pix_payload: qr.pixPayload, p_payee: Deno.env.get("BILLING_PAYEE_NAME") || "EmpowerFI", p_expires_at: qr.expiresAt,
    });
    if (readyError) throw new Error(readyError.message);
  } catch (e) {
    console.error("diary-billing: subscribe failed", psp.name, e instanceof Error ? e.message : e);
    // Asaas refusing her document is hers to fix; anything else is ours.
    const docRefused = e instanceof PspError && e.status === 400 && /cpf|cnpj/i.test(e.message);
    return await fail(docRefused ? "document_invalid" : "psp_failed", docRefused ? 400 : 502);
  }
  return herPremium(me);
}

interface Targets {
  psp: string | null;
  authorization_ref: string | null;
  refund_payment_ref: string | null;
  open_checkout: { id: string; psp: string; psp_ref: string; plan: Plan } | null;
}

async function targets(id: string): Promise<Targets> {
  const { data, error } = await db.rpc("diary_billing_targets", { p_entrepreneur_id: id });
  if (error) throw new Error(error.message);
  return data as Targets;
}

async function cancel(me: Me): Promise<Response> {
  const t = await targets(me.id);
  const psp = pspNamed(t.psp);
  if (!t.authorization_ref || !psp) return json({ error: "not_renewing" }, 409);
  try {
    await psp.cancelAuthorization(t.authorization_ref);
  } catch (e) {
    console.error("diary-billing: cancel failed", e instanceof Error ? e.message : e);
    return json({ error: "psp_failed" }, 502);
  }
  // The webhook will say the same; the database counts the cancellation once.
  await apply(psp.name, {
    eventId: `diary:cancel:${t.authorization_ref}`, kind: "authorization_ended",
    data: { authorization_ref: t.authorization_ref, reason: "REQUESTED_IN_DIARY" },
  });
  return herPremium(me);
}

async function refund(me: Me): Promise<Response> {
  const t = await targets(me.id);
  const psp = pspNamed(t.psp);
  if (!t.refund_payment_ref || !psp) return json({ error: "refund_closed" }, 409);
  try {
    // The money first: if it cannot go back, nothing else changes.
    await psp.refund(t.refund_payment_ref);
    if (t.authorization_ref) await psp.cancelAuthorization(t.authorization_ref);
  } catch (e) {
    console.error("diary-billing: refund failed", e instanceof Error ? e.message : e);
    return json({ error: "psp_failed" }, 502);
  }
  if (t.authorization_ref) {
    await apply(psp.name, {
      eventId: `diary:cancel:${t.authorization_ref}`, kind: "authorization_ended",
      data: { authorization_ref: t.authorization_ref, reason: "REQUESTED_IN_DIARY" },
    });
  }
  await apply(psp.name, { eventId: `diary:refund:${t.refund_payment_ref}`, kind: "payment_refunded", data: { payment_ref: t.refund_payment_ref } });
  await invoices(psp.name);
  return herPremium(me);
}

async function simulate(me: Me, what: unknown): Promise<Response> {
  if (!simulatorAllowed()) return json({ error: "not_simulated" }, 403);
  if (typeof what !== "string" || !(SIMULATIONS as readonly string[]).includes(what)) return json({ error: "unknown_simulation" }, 400);
  if (what === "to_due_day") {
    const { error } = await db.rpc("diary_billing_sim_to_due", { p_entrepreneur_id: me.id });
    if (error) return json({ error: "not_simulated" }, 409);
    return herPremium(me);
  }
  const t = await targets(me.id);
  const checkout = t.open_checkout?.psp === "simulator" ? t.open_checkout : null;
  const renewing = t.psp === "simulator" ? t.authorization_ref : null;
  const [{ data: customer }, { data: overdue }, { data: sub }] = await Promise.all([
    db.from("diary_billing_customers").select("customer_ref").eq("entrepreneur_id", me.id).eq("psp", "simulator").maybeSingle(),
    db.from("diary_billing_payments").select("psp_ref, instruction_ref").eq("entrepreneur_id", me.id).eq("psp", "simulator")
      .eq("status", "overdue").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("diary_subscriptions").select("price_cents").eq("entrepreneur_id", me.id).maybeSingle(),
  ]);
  const price = checkout
    ? (await db.from("diary_billing_checkouts").select("price_cents").eq("id", checkout.id).single()).data?.price_cents
    : sub?.price_cents;
  const events = simulatedEvents(what as Simulation, {
    checkout, customerRef: customer?.customer_ref ?? null, authorizationRef: renewing,
    overdue: overdue ? { payment_ref: overdue.psp_ref, instruction_ref: overdue.instruction_ref } : null,
    priceCents: price ?? null,
  });
  if (!Array.isArray(events)) return json(events, 409);
  for (const ev of events) await apply("simulator", ev, { simulated: what });
  await invoices("simulator");
  return herPremium(me);
}

// ------------------------------------------------------------------ Asaas and the clock

async function webhook(req: Request): Promise<Response> {
  const expected = Deno.env.get("ASAAS_WEBHOOK_TOKEN");
  if (!expected || !tokenMatches(req.headers.get("asaas-access-token"), expected)) return json({ error: "unauthorized" }, 401);
  // deno-lint-ignore no-explicit-any
  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  // A nota fiscal's news: idempotent by itself (the database never steps a nota back).
  const nota = fromAsaasInvoiceWebhook(body);
  if (nota) {
    try {
      await invoiceSaid("asaas", nota.paymentRef, nota);
      console.log(`diary-billing: ${String(body?.event)} -> nota ${nota.status}`);
      return json({ ok: true });
    } catch (e) {
      console.error("diary-billing: invoice webhook failed", why(e));
      return json({ error: "apply_failed" }, 500);
    }
  }
  const ev = fromAsaasWebhook(body);
  if (!ev.eventId) return json({ error: "no_event_id" }, 400);
  try {
    const result = await apply("asaas", ev, body);
    console.log(`diary-billing: ${String(body?.event)} -> ${ev.kind}: ${JSON.stringify({ applied: result?.applied, ignored: result?.ignored })}`);
    // A payment received wants its nota; a refunded one, its nota cancelled.
    if (result?.applied && (ev.kind === "payment_received" || ev.kind === "payment_refunded")) await invoices("asaas");
    return json({ ok: true });
  } catch (e) {
    // A 5xx makes Asaas send it again; the event was not recorded.
    console.error("diary-billing: webhook failed", e instanceof Error ? e.message : e);
    return json({ error: "apply_failed" }, 500);
  }
}

async function reconcile(): Promise<Response> {
  if (configured() !== "asaas") return json({ skipped: "simulator" });
  const psp = asaasPsp();
  const { data, error } = await db.rpc("diary_billing_reconcile_list", { p_psp: "asaas" });
  if (error) return json({ error: "list_failed" }, 500);
  const list = data as {
    authorizations: string[];
    checkouts: { id: string; plan: Plan; psp_ref: string }[];
    switches?: { checkout_id: string; authorization_ref: string }[];
  };
  let applied = 0;
  let failed = 0;
  const one = async (ask: () => Promise<NeutralEvent | null>) => {
    try {
      const ev = await ask();
      if (ev && (await apply("asaas", ev, { reconcile: true }))?.applied) applied++;
    } catch (e) {
      failed++;
      console.error("diary-billing: reconcile item failed", e instanceof Error ? e.message : e);
    }
  };
  for (const ref of list.authorizations) await one(() => psp.authorizationState(ref));
  for (const c of list.checkouts) {
    await one(() => (c.plan === "annual" ? psp.paymentState(c.psp_ref, c.id) : psp.authorizationState(c.psp_ref)));
  }
  for (const s of list.switches ?? []) {
    if (!(await endOldAuthorization({ ...s, psp: "asaas" }))) failed++;
  }
  const notas = await invoices("asaas", true);
  console.log(`diary-billing: reconciled ${list.authorizations.length + list.checkouts.length}, applied ${applied}, failed ${failed}; notas asked ${notas.asked}, failed ${notas.failed}`);
  return json({ applied, failed, notas });
}

// ------------------------------------------------------------------ routing

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  if (req.headers.has("asaas-access-token")) return webhook(req);

  const cronSecret = req.headers.get("x-diary-billing-secret");
  if (cronSecret !== null) {
    const expected = Deno.env.get("DIARY_BILLING_SECRET");
    if (!expected || !tokenMatches(cronSecret, expected)) return json({ error: "unauthorized" }, 401);
    return reconcile();
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "not_signed_in" }, 401);
  const me = await whoIs(authorization);
  if (me instanceof Response) return me;
  let body: { action?: unknown; plan?: unknown; document?: unknown; what?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  try {
    switch (body.action) {
      case "subscribe": return await subscribe(me, body.plan, body.document);
      case "cancel": return await cancel(me);
      case "refund": return await refund(me);
      case "simulate": return await simulate(me, body.what);
      default: return json({ error: "unknown_action" }, 400);
    }
  } catch (e) {
    console.error("diary-billing: action failed", e instanceof Error ? e.message : e);
    return json({ error: "failed" }, 500);
  }
});
