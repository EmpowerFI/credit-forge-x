// Diário Premium billing (20270212): what diary-billing says to a PSP and what
// it understands back, kept apart from the HTTP handler so it can be tested.
//
// Two PSPs behind one interface (decision D5: an adapter, so the PSP can
// change):
//
//   asaas      the real one (sandbox or production). Monthly = Pix Automático
//              "Jornada 3": one QR code pays the first month and authorizes the
//              next, which Asaas charges itself (paymentCreationMode
//              SUBSCRIPTION) with three new attempts in seven days when one
//              fails. The year = one ordinary Pix charge.
//   simulator  dev only. Asaas's sandbox does not simulate Pix Automático
//              (docs.asaas.com/docs/o-que-pode-ser-testado), so the founder
//              tests the whole cycle against this: it makes references and a
//              fake Pix code, and diary-billing turns her taps on "simular"
//              into the same neutral events a webhook would give.
//
// Every event, from either, becomes one of five neutral kinds that the
// database applies (public.diary_billing_apply): payment_received,
// payment_failed, payment_refunded, authorization_active, authorization_ended.
// Values cross as cents here and as reais (19.9) only at Asaas's door.
//
// Notas fiscais (20270215): one per payment received, asked of Asaas with the
// payment (POST /invoices), so the year's Pix and each month of Pix
// Automático alike. The service code is the accountant's, set as a Supabase
// secret (invoiceConfig); without it no nota is asked for and the payments
// wait. Its name and an ISS rate are optional. The simulator authorizes at once.

export type Plan = "monthly" | "annual";
export type PspName = "asaas" | "simulator";

export type NeutralKind =
  | "payment_received"
  | "payment_failed"
  | "payment_refunded"
  | "authorization_active"
  | "authorization_ended"
  | "ignored";

export interface NeutralEvent {
  /** Unique per PSP: the database counts each once. */
  eventId: string;
  kind: NeutralKind;
  data: Record<string, string | number | null>;
}

export interface Checkout {
  checkout_id: string;
  plan: Plan;
  price_cents: number;
  starts_on: string;
  paid_until: string;
  next_due_on: string | null;
  today: string;
  customer_ref: string | null;
  name: string;
  email: string | null;
}

export interface Qr {
  /** The authorization (monthly) or the payment (annual). */
  ref: string;
  subscriptionRef: string | null;
  pixPayload: string;
  expiresAt: string;
}

/** A nota, as the database keeps it (diary_billing_invoice_update). */
export type InvoiceStatus = "scheduled" | "authorized" | "error" | "cancelling" | "cancelled" | "cancel_denied";

export interface InvoiceRequest {
  paymentRef: string;
  plan: Plan;
  amountCents: number;
  startsOn: string | null;
  paidUntil: string | null;
  /** São Paulo's today: the nota's date. */
  today: string;
}

export interface InvoiceAnswer {
  ref: string;
  status: InvoiceStatus;
  number: string | null;
  url: string | null;
  error: string | null;
}

/** The accountant's choices for Guessanti IT's notas. */
export interface InvoiceConfig {
  serviceId: string | null;
  serviceCode: string | null;
  serviceName: string;
  /** ISS rate in percent, e.g. 2 or 2.5. */
  issPercent: number;
  note: string;
}

export interface Psp {
  name: PspName;
  /** Whether this PSP can ask for notas now (the accountant's settings are in). */
  invoicesReady: boolean;
  issueInvoice(r: InvoiceRequest): Promise<InvoiceAnswer>;
  cancelInvoice(ref: string): Promise<InvoiceAnswer>;
  /** For the daily reconciliation: a nota whose webhook is late. */
  invoiceState(ref: string): Promise<InvoiceAnswer | null>;
  ensureCustomer(c: { name: string; email: string | null; document: string; externalRef: string }): Promise<string>;
  monthly(c: Checkout, customerRef: string): Promise<Qr>;
  annual(c: Checkout, customerRef: string): Promise<Qr>;
  cancelAuthorization(ref: string): Promise<void>;
  refund(paymentRef: string): Promise<void>;
  retry(instructionRef: string, dueOn: string): Promise<void>;
  /** For the daily reconciliation: the authorization's state, as a neutral event if it ended or went live. */
  authorizationState(ref: string): Promise<NeutralEvent | null>;
  /** For the daily reconciliation: an annual charge paid while its webhook was lost. */
  paymentState(ref: string, checkoutId: string): Promise<NeutralEvent | null>;
}

/** How long a QR code shown to her stays valid. */
export const QR_SECONDS = 30 * 60;

export const toReais = (cents: number): number => Math.round(cents) / 100;
export const toCents = (reais: unknown): number | null =>
  typeof reais === "number" && Number.isFinite(reais) ? Math.round(reais * 100) : null;

/** A CPF (11 digits) or CNPJ (14) with valid check digits; the digits, or null. */
export function payerDocument(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const d = raw.replace(/\D/g, "");
  if (d.length === 11) return cpfValid(d) ? d : null;
  if (d.length === 14) return cnpjValid(d) ? d : null;
  return null;
}

function cpfValid(d: string): boolean {
  if (/^(\d)\1{10}$/.test(d)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return digit(9) === Number(d[9]) && digit(10) === Number(d[10]);
}

function cnpjValid(d: string): boolean {
  if (/^(\d)\1{13}$/.test(d)) return false;
  const digit = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + w * Number(d[i]), 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return digit(12) === Number(d[12]) && digit(13) === Number(d[13]);
}

/** Asaas's "YYYY-MM-DD HH:MM:SS" is São Paulo time. */
export function asaasTime(s: unknown): string | null {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return null;
  return new Date(`${s.replace(" ", "T")}-03:00`).toISOString();
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/**
 * An Asaas webhook body, as a neutral event. Unknown events, and fields Asaas
 * adds later, are kept by the caller and do nothing here.
 */
// deno-lint-ignore no-explicit-any
export function fromAsaasWebhook(body: any): NeutralEvent {
  const eventId = str(body?.id) ?? "";
  const event = str(body?.event) ?? "";
  const ignored: NeutralEvent = { eventId, kind: "ignored", data: { event } };
  if (event.startsWith("PAYMENT_")) {
    const p = body?.payment ?? {};
    const base = {
      payment_ref: str(p.id),
      customer_ref: str(p.customer),
      subscription_ref: str(p.subscription),
      external_ref: str(p.externalReference),
      amount_cents: toCents(p.value),
      due_on: day(p.dueDate),
    };
    switch (event) {
      case "PAYMENT_RECEIVED":
      case "PAYMENT_CONFIRMED":
        return {
          eventId, kind: "payment_received",
          data: {
            ...base,
            paid_on: day(p.paymentDate) ?? day(p.clientPaymentDate) ?? day(p.confirmedDate),
            receipt_url: str(p.transactionReceiptUrl),
          },
        };
      case "PAYMENT_REFUNDED":
        return { eventId, kind: "payment_refunded", data: base };
      default:
        return ignored;
    }
  }
  if (event.startsWith("PIX_AUTOMATIC_RECURRING_AUTHORIZATION_")) {
    const a = body?.authorization ?? {};
    const ref = str(a.id);
    switch (event) {
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED":
        return { eventId, kind: "authorization_active", data: { authorization_ref: ref, subscription_ref: str(a.subscriptionId) } };
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED":
        return { eventId, kind: "authorization_ended", data: { authorization_ref: ref, reason: str(a.cancellationReason) ?? "OTHER" } };
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED":
        return { eventId, kind: "authorization_ended", data: { authorization_ref: ref, reason: "REFUSED" } };
      case "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_EXPIRED":
        return { eventId, kind: "authorization_ended", data: { authorization_ref: ref, reason: "EXPIRED" } };
      default:
        return ignored;
    }
  }
  if (event === "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED") {
    const i = body?.paymentInstruction ?? {};
    return {
      eventId, kind: "payment_failed",
      data: {
        payment_ref: str(i.paymentId),
        instruction_ref: str(i.id),
        authorization_ref: str(i.authorization?.id),
        due_on: day(i.dueDate),
        reason: str(i.refusalReason),
      },
    };
  }
  return ignored;
}

// ------------------------------------------------------------------ notas fiscais

/**
 * The accountant's settings, from Supabase secrets: BILLING_NFSE_SERVICE_ID or
 * BILLING_NFSE_SERVICE_CODE (as the city's list gives it), BILLING_NFSE_SERVICE_NAME,
 * BILLING_NFSE_ISS (percent) and, optionally, BILLING_NFSE_NOTE. Incomplete = null.
 */
/** Item 1.03 of LC 116, the service the accountant chose for the Diário Premium. */
export const NFSE_DEFAULT_SERVICE_NAME =
  "Processamento, armazenamento ou hospedagem de dados, textos, imagens, vídeos, páginas eletrônicas, aplicativos e sistemas de informação";

export function invoiceConfig(get: (name: string) => string | undefined): InvoiceConfig | null {
  const serviceId = get("BILLING_NFSE_SERVICE_ID")?.trim() || null;
  const serviceCode = get("BILLING_NFSE_SERVICE_CODE")?.trim() || null;
  const serviceName = get("BILLING_NFSE_SERVICE_NAME")?.trim() || NFSE_DEFAULT_SERVICE_NAME;
  // A Simples Nacional company pays its ISS in the DAS, so the nota needs no
  // rate unless the accountant asks for one (0 to 5, comma accepted).
  const issText = (get("BILLING_NFSE_ISS") ?? "").trim();
  const iss = issText ? Number(issText.replace(",", ".")) : 0;
  if (!(serviceId || serviceCode) || !Number.isFinite(iss) || iss < 0 || iss > 5) {
    return null;
  }
  return { serviceId, serviceCode, serviceName, issPercent: iss, note: get("BILLING_NFSE_NOTE")?.trim() || "Assinatura do Diário Premium." };
}

const ddmmyyyy = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : null);

/** What the nota says was sold. */
export function invoiceDescription(r: Pick<InvoiceRequest, "plan" | "startsOn" | "paidUntil">): string {
  const what = r.plan === "annual" ? "Diário Premium - assinatura anual" : "Diário Premium - assinatura mensal";
  const from = ddmmyyyy(r.startsOn);
  const to = ddmmyyyy(r.paidUntil);
  return from && to ? `${what}, de ${from} a ${to}` : what;
}

const INVOICE_STATUS: Record<string, InvoiceStatus> = {
  SCHEDULED: "scheduled",
  SYNCHRONIZED: "scheduled",
  AUTHORIZATION_PENDING: "scheduled",
  AUTHORIZED: "authorized",
  PROCESSING_CANCELLATION: "cancelling",
  CANCELED: "cancelled",
  CANCELLED: "cancelled",
  CANCELLATION_DENIED: "cancel_denied",
  ERROR: "error",
};

/** An Asaas invoice object as an answer; null when its status means nothing to us. */
// deno-lint-ignore no-explicit-any
export function fromAsaasInvoice(inv: any): InvoiceAnswer | null {
  const ref = str(inv?.id);
  const status = INVOICE_STATUS[str(inv?.status) ?? ""];
  if (!ref || !status) return null;
  const url = str(inv?.pdfUrl);
  return {
    ref, status,
    number: inv?.number == null ? null : String(inv.number).slice(0, 60),
    url: url && url.startsWith("https://") ? url : null,
    error: status === "error" || status === "cancel_denied" ? (str(inv?.statusDescription) ?? status).slice(0, 300) : null,
  };
}

/** An INVOICE_* webhook: the nota and the payment it is for. Null for any other event. */
// deno-lint-ignore no-explicit-any
export function fromAsaasInvoiceWebhook(body: any): (InvoiceAnswer & { paymentRef: string | null }) | null {
  if (!(str(body?.event) ?? "").startsWith("INVOICE_")) return null;
  const a = fromAsaasInvoice(body?.invoice);
  return a ? { ...a, paymentRef: str(body?.invoice?.payment) } : null;
}

/** Equal-time comparison of the webhook token. */
export function tokenMatches(given: string | null, expected: string): boolean {
  if (!given || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// ------------------------------------------------------------------ Asaas

export const ASAAS_BASE = {
  sandbox: "https://api-sandbox.asaas.com/v3",
  production: "https://api.asaas.com/v3",
} as const;

export class PspError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Fetch = typeof fetch;

export function asaas(
  apiKey: string, env: keyof typeof ASAAS_BASE, fetcher: Fetch = fetch, invoices: InvoiceConfig | null = null,
): Psp {
  const base = ASAAS_BASE[env];
  // deno-lint-ignore no-explicit-any
  async function call(method: string, path: string, body?: unknown): Promise<any> {
    const res = await fetcher(`${base}${path}`, {
      method,
      headers: { "access_token": apiKey, "Content-Type": "application/json", "User-Agent": "diary-billing" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      // Asaas answers { errors: [{ code, description }] }; never the key, never her document.
      let why = `HTTP ${res.status}`;
      try {
        const e = JSON.parse(text)?.errors?.[0];
        if (e?.description) why = `${res.status} ${String(e.code ?? "")}: ${String(e.description).slice(0, 200)}`;
      } catch { /* not JSON */ }
      throw new PspError(res.status, why);
    }
    return text ? JSON.parse(text) : null;
  }

  const answered = (inv: unknown): InvoiceAnswer => {
    const a = fromAsaasInvoice(inv);
    if (!a) throw new PspError(502, "invoice: unexpected answer");
    return a;
  };

  return {
    name: "asaas",
    invoicesReady: invoices !== null,
    async issueInvoice(r) {
      if (!invoices) throw new PspError(0, "invoice: not configured");
      // An earlier ask whose answer was lost: that nota, not a second one.
      const found = await call("GET", `/invoices?payment=${encodeURIComponent(r.paymentRef)}&limit=10`);
      // deno-lint-ignore no-explicit-any
      const earlier = found?.data?.find((i: any) => i?.payment === r.paymentRef && i?.status !== "CANCELED" && i?.status !== "ERROR");
      if (earlier) return answered(earlier);
      const made = await call("POST", "/invoices", {
        payment: r.paymentRef,
        serviceDescription: invoiceDescription(r),
        observations: invoices.note,
        value: toReais(r.amountCents),
        deductions: 0,
        effectiveDate: r.today,
        ...(invoices.serviceId ? { municipalServiceId: invoices.serviceId } : { municipalServiceCode: invoices.serviceCode }),
        municipalServiceName: invoices.serviceName,
        updatePayment: false,
        externalReference: r.paymentRef,
        taxes: { retainIss: false, iss: invoices.issPercent, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0 },
      });
      return answered(made);
    },
    async cancelInvoice(ref) {
      return answered(await call("POST", `/invoices/${encodeURIComponent(ref)}/cancel`, {}));
    },
    async invoiceState(ref) {
      return fromAsaasInvoice(await call("GET", `/invoices/${encodeURIComponent(ref)}`));
    },
    async ensureCustomer({ name, email, document, externalRef }) {
      // Asaas allows duplicates: look for hers first.
      const found = await call("GET", `/customers?externalReference=${encodeURIComponent(externalRef)}&limit=1`);
      const existing = found?.data?.find((c: { deleted?: boolean }) => !c.deleted);
      if (existing?.id) return existing.id;
      const made = await call("POST", "/customers", {
        name, cpfCnpj: document, email: email ?? undefined, externalReference: externalRef,
        // The diary tells her everything; Asaas's own e-mails and SMS would come in Guessanti's name.
        notificationDisabled: true,
      });
      return made.id;
    },
    async monthly(c, customerRef) {
      const a = await call("POST", "/pix/automatic/authorizations", {
        customerId: customerRef,
        frequency: "MONTHLY",
        contractId: c.checkout_id.replace(/-/g, "").slice(0, 32),
        startDate: c.next_due_on,
        value: toReais(c.price_cents),
        description: "Diario Premium",
        paymentCreationMode: "SUBSCRIPTION",
        retryPolicy: "ALLOW_THREE_IN_SEVEN_DAYS",
        immediateQrCode: { originalValue: toReais(c.price_cents), expirationSeconds: QR_SECONDS, description: "Diario Premium - 1o mes" },
      });
      return {
        ref: a.id,
        subscriptionRef: str(a.subscriptionId),
        pixPayload: a.payload,
        expiresAt: asaasTime(a.immediateQrCode?.expirationDate) ?? new Date(Date.now() + QR_SECONDS * 1000).toISOString(),
      };
    },
    async annual(c, customerRef) {
      const p = await call("POST", "/payments", {
        customer: customerRef,
        billingType: "PIX",
        value: toReais(c.price_cents),
        dueDate: c.today,
        description: "Diario Premium - 1 ano",
        externalReference: c.checkout_id,
      });
      const qr = await call("GET", `/payments/${encodeURIComponent(p.id)}/pixQrCode`);
      // The QR code of a charge lives much longer than her screen: ours expires sooner.
      const ours = new Date(Date.now() + QR_SECONDS * 1000).toISOString();
      const theirs = asaasTime(qr.expirationDate);
      return { ref: p.id, subscriptionRef: null, pixPayload: qr.payload, expiresAt: theirs && theirs < ours ? theirs : ours };
    },
    async cancelAuthorization(ref) {
      await call("DELETE", `/pix/automatic/authorizations/${encodeURIComponent(ref)}`);
    },
    async refund(paymentRef) {
      await call("POST", `/payments/${encodeURIComponent(paymentRef)}/refund`, { description: "Arrependimento em 7 dias" });
    },
    async retry(instructionRef, dueOn) {
      await call("POST", `/pix/automatic/paymentInstructions/${encodeURIComponent(instructionRef)}/retries`, { dueDate: dueOn });
    },
    async authorizationState(ref): Promise<NeutralEvent | null> {
      const a = await call("GET", `/pix/automatic/authorizations/${encodeURIComponent(ref)}`);
      const eventId = `reconcile:${ref}:${a.status}`;
      if (a.status === "ACTIVE") return { eventId, kind: "authorization_active", data: { authorization_ref: ref, subscription_ref: str(a.subscriptionId) } };
      if (a.status === "CANCELLED") return { eventId, kind: "authorization_ended", data: { authorization_ref: ref, reason: str(a.cancellationReason) ?? "OTHER" } };
      if (a.status === "REFUSED" || a.status === "EXPIRED") return { eventId, kind: "authorization_ended", data: { authorization_ref: ref, reason: a.status } };
      return null;
    },
    async paymentState(ref, checkoutId) {
      const p = await call("GET", `/payments/${encodeURIComponent(ref)}`);
      if (p.status !== "RECEIVED" && p.status !== "CONFIRMED") return null;
      return {
        eventId: `reconcile:${ref}:RECEIVED`, kind: "payment_received",
        data: {
          payment_ref: ref, customer_ref: str(p.customer), external_ref: checkoutId, amount_cents: toCents(p.value),
          due_on: day(p.dueDate), paid_on: day(p.paymentDate) ?? day(p.clientPaymentDate), receipt_url: str(p.transactionReceiptUrl),
        },
      };
    },
  };
}

// ------------------------------------------------------------------ the simulator

/** A Pix code that no bank will take: it says what it is. */
export const SIMULATED_PIX = "SIMULADO-DIARIO-PREMIUM-NAO-PAGUE";

export function simulator(): Psp {
  const ref = (prefix: string) => `sim_${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  return {
    name: "simulator",
    invoicesReady: true,
    issueInvoice: () => Promise.resolve({
      ref: ref("inv"), status: "authorized", number: `SIM-${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`,
      url: null, error: null,
    }),
    cancelInvoice: (r) => Promise.resolve({ ref: r, status: "cancelled", number: null, url: null, error: null }),
    invoiceState: () => Promise.resolve(null),
    ensureCustomer: () => Promise.resolve(ref("cus")),
    monthly: () => Promise.resolve({
      ref: ref("auth"), subscriptionRef: ref("sub"), pixPayload: SIMULATED_PIX,
      expiresAt: new Date(Date.now() + QR_SECONDS * 1000).toISOString(),
    }),
    annual: () => Promise.resolve({
      ref: ref("pay"), subscriptionRef: null, pixPayload: SIMULATED_PIX,
      expiresAt: new Date(Date.now() + QR_SECONDS * 1000).toISOString(),
    }),
    cancelAuthorization: () => Promise.resolve(),
    refund: () => Promise.resolve(),
    retry: () => Promise.resolve(),
    authorizationState: () => Promise.resolve(null),
    paymentState: () => Promise.resolve(null),
  };
}

/** What she can make the simulator do from the diary, on dev. */
export const SIMULATIONS = ["pay", "bank_refuses", "to_due_day", "charge_paid", "charge_fails", "bank_cancels"] as const;
export type Simulation = typeof SIMULATIONS[number];

interface SimState {
  checkout: { id: string; psp_ref: string; plan: Plan } | null;
  customerRef: string | null;
  authorizationRef: string | null;
  /** The renewal now due, if one failed and is being retried. */
  overdue: { payment_ref: string; instruction_ref: string | null } | null;
  priceCents: number | null;
}

/**
 * The events a simulation stands for, in the order Asaas would send them
 * (docs: PAYMENT_RECEIVED, then AUTHORIZATION_ACTIVATED or _REFUSED).
 */
export function simulatedEvents(what: Simulation, s: SimState): NeutralEvent[] | { error: string } {
  const id = () => `sim:${crypto.randomUUID()}`;
  const nextPayment = () => `sim_pay_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  switch (what) {
    case "pay":
    case "bank_refuses": {
      if (!s.checkout) return { error: "no_open_checkout" };
      const paid: NeutralEvent = {
        eventId: id(), kind: "payment_received",
        data: {
          payment_ref: s.checkout.plan === "annual" ? s.checkout.psp_ref : nextPayment(),
          customer_ref: s.customerRef, external_ref: s.checkout.id, amount_cents: s.priceCents,
        },
      };
      if (s.checkout.plan === "annual") return [paid];
      const bank: NeutralEvent = what === "pay"
        ? { eventId: id(), kind: "authorization_active", data: { authorization_ref: s.checkout.psp_ref } }
        : { eventId: id(), kind: "authorization_ended", data: { authorization_ref: s.checkout.psp_ref, reason: "REFUSED" } };
      return [paid, bank];
    }
    case "charge_paid":
      if (!s.authorizationRef) return { error: "not_renewing" };
      return [{
        eventId: id(), kind: "payment_received",
        data: { payment_ref: s.overdue?.payment_ref ?? nextPayment(), customer_ref: s.customerRef, amount_cents: s.priceCents },
      }];
    case "charge_fails":
      if (!s.authorizationRef) return { error: "not_renewing" };
      return [{
        eventId: id(), kind: "payment_failed",
        data: {
          payment_ref: s.overdue?.payment_ref ?? nextPayment(), customer_ref: s.customerRef,
          authorization_ref: s.authorizationRef, instruction_ref: `sim_ins_${crypto.randomUUID().slice(0, 8)}`,
          reason: "PAYMENT_OVERDUE",
        },
      }];
    case "bank_cancels":
      if (!s.authorizationRef) return { error: "not_renewing" };
      return [{ eventId: id(), kind: "authorization_ended", data: { authorization_ref: s.authorizationRef, reason: "REQUESTED_BY_PAYER_USER" } }];
    case "to_due_day":
      return [];
  }
}
