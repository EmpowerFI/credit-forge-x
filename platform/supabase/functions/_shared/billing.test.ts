import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  asaas, asaasTime, type Checkout, fromAsaasInvoice, fromAsaasInvoiceWebhook, fromAsaasWebhook, invoiceConfig,
  invoiceDescription, NFSE_DEFAULT_SERVICE_NAME, payerDocument, PspError, SIMULATED_PIX, simulatedEvents, simulator, toCents, toReais, tokenMatches,
} from "./billing.ts";

Deno.test("money crosses as cents, and as reais only at Asaas's door", () => {
  assertEquals(toReais(1990), 19.9);
  assertEquals(toReais(19900), 199);
  assertEquals(toCents(19.9), 1990);
  assertEquals(toCents(0.1 + 0.2), 30);
  assertEquals(toCents("19.90"), null);
});

Deno.test("her CPF or CNPJ, with its check digits", () => {
  assertEquals(payerDocument("529.982.247-25"), "52998224725");
  assertEquals(payerDocument("11.222.333/0001-81"), "11222333000181");
  assertEquals(payerDocument("529.982.247-26"), null);
  assertEquals(payerDocument("111.111.111-11"), null);
  assertEquals(payerDocument("1234"), null);
  assertEquals(payerDocument(undefined), null);
});

Deno.test("Asaas's times are São Paulo's", () => {
  assertEquals(asaasTime("2027-01-15 23:59:59"), "2027-01-16T02:59:59.000Z");
  assertEquals(asaasTime("2027-01-15"), null);
});

Deno.test("the webhook token is compared whole", () => {
  assert(tokenMatches("a".repeat(40), "a".repeat(40)));
  assert(!tokenMatches("a".repeat(39), "a".repeat(40)));
  assert(!tokenMatches(null, "x"));
});

Deno.test("a payment received, as the database applies it", () => {
  const ev = fromAsaasWebhook({
    id: "evt_05b708f961d739ea7eba7e4db318f621&368604920",
    event: "PAYMENT_RECEIVED",
    dateCreated: "2027-01-15 10:00:00",
    payment: {
      object: "payment", id: "pay_123", customer: "cus_9", subscription: "sub_7", value: 19.9, dueDate: "2027-01-15",
      paymentDate: "2027-01-15", externalReference: null, transactionReceiptUrl: "https://www.asaas.com/comprovantes/1",
      somethingNew: true,
    },
  });
  assertEquals(ev.eventId, "evt_05b708f961d739ea7eba7e4db318f621&368604920");
  assertEquals(ev.kind, "payment_received");
  assertEquals(ev.data, {
    payment_ref: "pay_123", customer_ref: "cus_9", subscription_ref: "sub_7", external_ref: null, amount_cents: 1990,
    due_on: "2027-01-15", paid_on: "2027-01-15", receipt_url: "https://www.asaas.com/comprovantes/1",
  });
});

Deno.test("Pix Automático: the bank confirms, cancels, refuses; a charge is refused", () => {
  assertEquals(fromAsaasWebhook({ id: "e1", event: "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_ACTIVATED",
    authorization: { id: "a1", status: "ACTIVE", subscriptionId: "sub_1" } }),
    { eventId: "e1", kind: "authorization_active", data: { authorization_ref: "a1", subscription_ref: "sub_1" } });
  assertEquals(fromAsaasWebhook({ id: "e2", event: "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CANCELLED",
    authorization: { id: "a1", cancellationReason: "REQUESTED_BY_PAYER_USER" } }).data,
    { authorization_ref: "a1", reason: "REQUESTED_BY_PAYER_USER" });
  assertEquals(fromAsaasWebhook({ id: "e3", event: "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_REFUSED", authorization: { id: "a1" } }).data.reason,
    "REFUSED");
  const refused = fromAsaasWebhook({ id: "e4", event: "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED",
    paymentInstruction: { id: "i1", status: "REFUSED", dueDate: "2027-02-15", paymentId: "pay_2", authorization: { id: "a1" },
                          refusalReason: "PAYMENT_OVERDUE" } });
  assertEquals(refused.kind, "payment_failed");
  assertEquals(refused.data, { payment_ref: "pay_2", instruction_ref: "i1", authorization_ref: "a1", due_on: "2027-02-15", reason: "PAYMENT_OVERDUE" });
});

Deno.test("events that change nothing are kept and ignored", () => {
  for (const event of ["PAYMENT_CREATED", "PAYMENT_OVERDUE", "PIX_AUTOMATIC_RECURRING_AUTHORIZATION_CREATED",
                       "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_SCHEDULED", "INVOICE_CREATED"]) {
    assertEquals(fromAsaasWebhook({ id: "e", event, payment: {} }).kind, "ignored", event);
  }
});

const checkout: Checkout = {
  checkout_id: "0b7c3f9e-1111-4222-8333-944455556666", plan: "monthly", price_cents: 1990, starts_on: "2027-01-22",
  paid_until: "2027-02-21", next_due_on: "2027-02-22", today: "2026-12-23", customer_ref: null, name: "Lia", email: "l@x.dev",
};

function recorder(answers: Record<string, unknown>) {
  const calls: { method: string; url: string; body: unknown; key: string | null }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: String(init.method), url, body, key: new Headers(init.headers).get("access_token") });
    const key = `${init.method} ${url.replace(/^https:\/\/[^/]+\/v3/, "")}`;
    const answer = answers[key];
    if (answer instanceof Response) return answer;
    return new Response(JSON.stringify(answer ?? {}), { status: 200 });
  }) as typeof fetch;
  return { calls, fetcher };
}

Deno.test("Asaas, monthly: one authorization with its first payment, Asaas charging the months after", async () => {
  const { calls, fetcher } = recorder({
    "POST /pix/automatic/authorizations": {
      id: "auth-uuid", status: "CREATED", payload: "000201PIX", subscriptionId: "sub_1",
      immediateQrCode: { expirationDate: "2026-12-23 10:30:00" },
    },
  });
  const qr = await asaas("key", "sandbox", fetcher).monthly(checkout, "cus_1");
  assertEquals(qr, { ref: "auth-uuid", subscriptionRef: "sub_1", pixPayload: "000201PIX", expiresAt: "2026-12-23T13:30:00.000Z" });
  assertEquals(calls[0].url, "https://api-sandbox.asaas.com/v3/pix/automatic/authorizations");
  assertEquals(calls[0].key, "key");
  const body = calls[0].body as Record<string, unknown>;
  assertEquals(body.frequency, "MONTHLY");
  assertEquals(body.startDate, "2027-02-22");
  assertEquals(body.value, 19.9);
  assertEquals(body.paymentCreationMode, "SUBSCRIPTION");
  assertEquals(body.retryPolicy, "ALLOW_THREE_IN_SEVEN_DAYS");
  assert(String(body.contractId).length <= 35);
  assertEquals((body.immediateQrCode as Record<string, unknown>).originalValue, 19.9);
});

Deno.test("Asaas, annual: an ordinary Pix charge whose reference is the checkout", async () => {
  const { calls, fetcher } = recorder({
    "POST /payments": { id: "pay_9" },
    "GET /payments/pay_9/pixQrCode": { payload: "000201YEAR", encodedImage: "iVBOR", expirationDate: "2027-12-31 23:59:59" },
  });
  const qr = await asaas("key", "production", fetcher).annual({ ...checkout, plan: "annual", price_cents: 19900 }, "cus_1");
  assertEquals(qr.ref, "pay_9");
  assertEquals(qr.pixPayload, "000201YEAR");
  assert(Date.parse(qr.expiresAt) <= Date.now() + 31 * 60_000, "our QR code expires with her screen, not in a year");
  assertEquals(calls[0].url, "https://api.asaas.com/v3/payments");
  assertEquals(calls[0].body, {
    customer: "cus_1", billingType: "PIX", value: 199, dueDate: "2026-12-23", description: "Diario Premium - 1 ano",
    externalReference: checkout.checkout_id,
  });
});

Deno.test("Asaas, customer: found before made, and Asaas's own messages off", async () => {
  const found = recorder({ "GET /customers?externalReference=e1&limit=1": { data: [{ id: "cus_old" }] } });
  assertEquals(await asaas("k", "sandbox", found.fetcher).ensureCustomer({ name: "Lia", email: null, document: "52998224725", externalRef: "e1" }), "cus_old");
  assertEquals(found.calls.length, 1);
  const made = recorder({ "GET /customers?externalReference=e1&limit=1": { data: [] }, "POST /customers": { id: "cus_new" } });
  assertEquals(await asaas("k", "sandbox", made.fetcher).ensureCustomer({ name: "Lia", email: null, document: "52998224725", externalRef: "e1" }), "cus_new");
  assertEquals((made.calls[1].body as Record<string, unknown>).notificationDisabled, true);
});

Deno.test("Asaas's errors keep its words, never the key", async () => {
  const { fetcher } = recorder({
    "POST /payments/pay_1/refund": new Response(JSON.stringify({ errors: [{ code: "invalid_action", description: "Saldo insuficiente" }] }), { status: 400 }),
  });
  const e = await assertRejects(() => asaas("secret-key", "sandbox", fetcher).refund("pay_1"), PspError);
  assertEquals(e.status, 400);
  assert(e.message.includes("Saldo insuficiente"));
  assert(!e.message.includes("secret-key"));
});

Deno.test("the simulator's QR code says it is not to be paid", async () => {
  const qr = await simulator().monthly(checkout, "sim_cus");
  assertEquals(qr.pixPayload, SIMULATED_PIX);
  assert(qr.ref.startsWith("sim_auth_"));
});

Deno.test("the simulator's events follow Asaas's order", () => {
  const state = {
    checkout: { id: checkout.checkout_id, psp_ref: "sim_auth_1", plan: "monthly" as const },
    customerRef: "sim_cus", authorizationRef: null, overdue: null, priceCents: 1990,
  };
  const paid = simulatedEvents("pay", state);
  assert(Array.isArray(paid));
  assertEquals(paid.map((e) => e.kind), ["payment_received", "authorization_active"]);
  assertEquals(paid[0].data.external_ref, checkout.checkout_id);
  const refused = simulatedEvents("bank_refuses", state);
  assert(Array.isArray(refused));
  assertEquals(refused[1].data.reason, "REFUSED");
  assertEquals(simulatedEvents("charge_fails", state), { error: "not_renewing" });
  const fails = simulatedEvents("charge_fails", { ...state, checkout: null, authorizationRef: "sim_auth_1",
    overdue: { payment_ref: "sim_pay_2", instruction_ref: "i" } });
  assert(Array.isArray(fails));
  assertEquals(fails[0].data.payment_ref, "sim_pay_2", "a retry fails the same charge again");
});

// ------------------------------------------------------------------ notas fiscais

const NFSE = { serviceId: null, serviceCode: "01.03", serviceName: "Licenciamento de software", issPercent: 2, note: "Assinatura do Diário Premium." };

Deno.test("notas: the accountant's settings, all or nothing", () => {
  const env = (over: Record<string, string>) => (name: string) =>
    ({ BILLING_NFSE_SERVICE_CODE: "01.03", BILLING_NFSE_SERVICE_NAME: "Licenciamento de software", BILLING_NFSE_ISS: "2", ...over })[name];
  assertEquals(invoiceConfig(env({})), NFSE);
  assertEquals(invoiceConfig(env({ BILLING_NFSE_ISS: "2,5" }))?.issPercent, 2.5);
  assertEquals(invoiceConfig(env({ BILLING_NFSE_SERVICE_CODE: "" })), null);
  assertEquals(invoiceConfig(env({ BILLING_NFSE_SERVICE_NAME: " " }))?.serviceName, NFSE_DEFAULT_SERVICE_NAME);
  assertEquals(invoiceConfig(env({ BILLING_NFSE_ISS: "" }))?.issPercent, 0, "Simples Nacional: the ISS goes in the DAS");
  assertEquals(invoiceConfig(env({ BILLING_NFSE_ISS: "dois" })), null);
  assertEquals(invoiceConfig(env({ BILLING_NFSE_ISS: "15" })), null, "ISS is at most 5%: 15 is a typo");
  assertEquals(invoiceConfig(env({ BILLING_NFSE_SERVICE_CODE: "", BILLING_NFSE_SERVICE_ID: "123" }))?.serviceId, "123");
});

Deno.test("notas: what the nota says was sold", () => {
  assertEquals(invoiceDescription({ plan: "monthly", startsOn: "2027-01-22", paidUntil: "2027-02-21" }),
    "Diário Premium - assinatura mensal, de 22/01/2027 a 21/02/2027");
  assertEquals(invoiceDescription({ plan: "annual", startsOn: null, paidUntil: null }), "Diário Premium - assinatura anual");
});

Deno.test("notas: Asaas's statuses and webhooks", () => {
  assertEquals(fromAsaasInvoice({ id: "inv_1", status: "AUTHORIZED", number: 123, pdfUrl: "https://asaas/n.pdf" }),
    { ref: "inv_1", status: "authorized", number: "123", url: "https://asaas/n.pdf", error: null });
  assertEquals(fromAsaasInvoice({ id: "inv_1", status: "ERROR", statusDescription: "Código de serviço inválido" })?.error,
    "Código de serviço inválido");
  assertEquals(fromAsaasInvoice({ id: "inv_1", status: "PROCESSING_CANCELLATION" })?.status, "cancelling");
  assertEquals(fromAsaasInvoice({ id: "inv_1", status: "CANCELED" })?.status, "cancelled");
  assertEquals(fromAsaasInvoice({ id: "inv_1", status: "SOMETHING_NEW" }), null);
  assertEquals(fromAsaasInvoice({ id: "inv_1", status: "AUTHORIZED", pdfUrl: "http://plain" })?.url, null);
  assertEquals(fromAsaasInvoiceWebhook({ id: "evt", event: "INVOICE_AUTHORIZED", invoice: { id: "inv_1", status: "AUTHORIZED", payment: "pay_1" } })?.paymentRef,
    "pay_1");
  assertEquals(fromAsaasInvoiceWebhook({ id: "evt", event: "PAYMENT_RECEIVED", payment: {} }), null);
});

Deno.test("notas: asked of Asaas with the payment, once", async () => {
  const r = { paymentRef: "pay_1", plan: "monthly" as const, amountCents: 1990, startsOn: "2027-01-22", paidUntil: "2027-02-21", today: "2027-01-22" };
  const fresh = recorder({
    "GET /invoices?payment=pay_1&limit=10": { data: [{ id: "inv_other", payment: "pay_2", status: "AUTHORIZED" }] },
    "POST /invoices": { id: "inv_1", status: "SCHEDULED" },
  });
  const psp = asaas("k", "sandbox", fresh.fetcher, NFSE);
  assert(psp.invoicesReady);
  assertEquals(await psp.issueInvoice(r), { ref: "inv_1", status: "scheduled", number: null, url: null, error: null });
  assertEquals(fresh.calls[1].body, {
    payment: "pay_1", serviceDescription: "Diário Premium - assinatura mensal, de 22/01/2027 a 21/02/2027",
    observations: "Assinatura do Diário Premium.", value: 19.9, deductions: 0, effectiveDate: "2027-01-22",
    municipalServiceCode: "01.03", municipalServiceName: "Licenciamento de software", updatePayment: false,
    externalReference: "pay_1", taxes: { retainIss: false, iss: 2, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0 },
  });
  const earlier = recorder({ "GET /invoices?payment=pay_1&limit=10": { data: [{ id: "inv_0", payment: "pay_1", status: "SCHEDULED" }] } });
  assertEquals((await asaas("k", "sandbox", earlier.fetcher, NFSE).issueInvoice(r)).ref, "inv_0", "a lost answer: that nota, not a second");
  assertEquals(earlier.calls.length, 1);
  assertEquals(asaas("k", "sandbox", fresh.fetcher).invoicesReady, false, "without the accountant's settings: no nota is asked for");
  await assertRejects(() => asaas("k", "sandbox", fresh.fetcher).issueInvoice(r), PspError);
});

Deno.test("notas: the simulator authorizes at once, with no PDF", async () => {
  const a = await simulator().issueInvoice({ paymentRef: "p", plan: "annual", amountCents: 19900, startsOn: null, paidUntil: null, today: "2027-01-01" });
  assertEquals(a.status, "authorized");
  assert(a.number?.startsWith("SIM-"));
  assertEquals(a.url, null);
  assertEquals((await simulator().cancelInvoice(a.ref)).status, "cancelled");
});
