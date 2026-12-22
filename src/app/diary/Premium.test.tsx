import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PremiumSection, { PremiumMilestones, PremiumOnToday, premiumVisible } from "./Premium";
import { diary, type DiaryPremium, type PremiumPayment, type PremiumSubscription } from "./diary";

const base: DiaryPremium = {
  premium: false, state: "none", until: null, days_left: null, remind: false, trial_used: false,
  trial_started_on: null, trial_ends_on: null, plan: null, comp_source: null, comp_campaign: null,
  offer: { open: true, monthly_cents: 1990, annual_cents: 19900, trial_days: 30 },
};
const premium = (p: Partial<DiaryPremium>): DiaryPremium => ({ ...base, ...p });

function show(node: React.ReactNode, p: DiaryPremium | Error) {
  if (p instanceof Error) vi.spyOn(diary, "premium").mockRejectedValue(p);
  else vi.spyOn(diary, "premium").mockResolvedValue(p);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

afterEach(() => vi.restoreAllMocks());

describe("Diário Premium", () => {
  it("shows only once offered, or once she has had it", () => {
    expect(premiumVisible(undefined)).toBe(false);
    expect(premiumVisible(premium({ offer: { ...base.offer, open: false } }))).toBe(false);
    expect(premiumVisible(premium({}))).toBe(true);
    expect(premiumVisible(premium({ state: "comp", offer: { ...base.offer, open: false } }))).toBe(true);
  });

  it("offers the trial with no payment details, and starts it", async () => {
    show(<PremiumSection />, premium({}));
    const start = await screen.findByRole("button", { name: /Start 30 days free|Começar 30 dias grátis/ });
    expect(screen.getByText(/R\$ 19,90.*R\$ 199,00/)).toBeTruthy();
    const started = vi.spyOn(diary, "startPremiumTrial").mockResolvedValue(
      premium({ premium: true, state: "trial", until: "2027-01-15", days_left: 30, trial_used: true }));
    fireEvent.click(start);
    expect(await screen.findByText(/30 days left|Faltam 30 dias/)).toBeTruthy();
    expect(started).toHaveBeenCalledOnce();
  });

  it("does not offer a second trial", async () => {
    show(<PremiumSection />, premium({ state: "ended", trial_used: true }));
    expect(await screen.findByText(/Your Premium has ended|Seu Premium terminou/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /free|grátis/ })).toBeNull();
  });

  it("names the campaign a comp came from", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "comp", until: "2027-02-01", days_left: 46, comp_source: "campaign", comp_campaign: "Mulheres que Faturam" }));
    expect(await screen.findByText(/Mulheres que Faturam/)).toBeTruthy();
  });

  it("offers Premium on Today with one tap, and puts it away for a week", async () => {
    localStorage.clear();
    show(<PremiumOnToday today="2026-12-17" />, premium({}));
    const activate = await screen.findByRole("button", { name: /Activate free Premium|Ativar Premium grátis/ });
    const started = vi.spyOn(diary, "startPremiumTrial").mockResolvedValue(
      premium({ premium: true, state: "trial", until: "2027-01-15", days_left: 30, trial_used: true }));
    fireEvent.click(activate);
    expect(await screen.findByRole("link", { name: /30 days left|faltam 30 dias/ })).toBeTruthy();
    expect(started).toHaveBeenCalledOnce();
  });

  it("'Not now' hides the offer on Today", async () => {
    localStorage.clear();
    show(<PremiumOnToday today="2026-12-17" />, premium({}));
    fireEvent.click(await screen.findByRole("button", { name: /Not now|Agora não/ }));
    expect(screen.queryByRole("button", { name: /Activate free Premium|Ativar Premium grátis/ })).toBeNull();
    expect(localStorage.getItem("empowerfi.premium.later")).toBe("2026-12-23");
  });

  it("tells her on Today that she won Premium", async () => {
    show(<PremiumOnToday today="2026-12-17" />, premium({ premium: true, state: "comp", until: "2026-12-26", days_left: 10, comp_source: "console" }));
    expect(await screen.findByRole("link", { name: /Premium/ })).toBeTruthy();
  });

  it("reminds her on Today near the end of the trial", async () => {
    show(<PremiumOnToday today="2027-01-08" />, premium({ premium: true, state: "trial", until: "2027-01-15", days_left: 8, remind: true, trial_used: true }));
    expect(await screen.findByRole("link", { name: /8 days left|faltam 8 dias/ })).toBeTruthy();
  });

  it("shows on Desafios the milestones that give Premium", async () => {
    show(<PremiumMilestones />, premium({ milestones: [
      { code: "d10", title: "10 dias", threshold_days: 10, days: 30, earned: true },
      { code: "d20", title: "20 dias", threshold_days: 20, days: 30, earned: false },
    ] }));
    expect(await screen.findByText(/Extra reward|Prêmio extra/)).toBeTruthy();
    expect(screen.getByText(/^(Won|Ganhou)$/)).toBeTruthy();
    expect(screen.getByText("+30d")).toBeTruthy();
  });

  it("shows nothing where the database has no Premium yet", async () => {
    show(<PremiumOnToday today="2026-12-17" />, new Error("Could not find the function public.diary_premium"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Diário Premium, paying (20270212)", () => {
  const can = { can_subscribe: { monthly: true, annual: true }, has_payer: false, checkout: null, payments: [] };
  const sub: PremiumSubscription = {
    plan: "monthly", price_cents: 1990, starts_on: "2027-01-10", paid_until: "2027-02-09", renews: true,
    next_charge_on: "2027-02-10", failed: false, refund_until: null,
  };

  it("after the trial, she picks a plan, gives her CPF once and gets the Pix", async () => {
    show(<PremiumSection />, premium({ state: "ended", trial_used: true, ...can }));
    fireEvent.click(await screen.findByRole("button", { name: /Subscribe to Premium|Assinar o Premium/ }));
    expect(screen.getByText(/Save R\$ 39,80|Economize R\$ 39,80/)).toBeTruthy();
    const get = screen.getByRole("button", { name: /Get the Pix|Gerar o Pix/ });
    expect((get as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/CPF or CNPJ|CPF ou CNPJ/), { target: { value: "529.982.247-25" } });
    fireEvent.click(screen.getByLabelText(/Yearly|Anual/));
    const billing = vi.spyOn(diary, "premiumBilling").mockResolvedValue(premium({
      state: "ended", trial_used: true, ...can,
      checkout: {
        id: "c1", plan: "annual", price_cents: 19900, starts_on: "2027-01-10", paid_until: "2028-01-09",
        pix_payload: "000201PIX", payee: "Guessanti", expires_at: "2027-01-10T13:30:00Z", simulated: false,
      },
    }));
    fireEvent.click(get);
    expect(await screen.findByText(/Charged by Guessanti|Cobrança feita por Guessanti/)).toBeTruthy();
    expect(billing).toHaveBeenCalledWith({ action: "subscribe", plan: "annual", document: "52998224725" });
    expect(screen.getByRole("img", { name: /Pix QR code|QR Code Pix/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Copy the Pix code|Copiar o código Pix/ })).toBeTruthy();
  });

  it("does not ask for the CPF again", async () => {
    show(<PremiumSection />, premium({ state: "ended", trial_used: true, ...can, has_payer: true }));
    fireEvent.click(await screen.findByRole("button", { name: /Subscribe to Premium|Assinar o Premium/ }));
    expect(screen.queryByLabelText(/CPF or CNPJ|CPF ou CNPJ/)).toBeNull();
    expect((screen.getByRole("button", { name: /Get the Pix|Gerar o Pix/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the next charge, and cancels only after she confirms", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "active", until: "2027-02-09", days_left: 20, plan: "monthly",
      ...can, can_subscribe: { monthly: false, annual: false }, subscription: sub }));
    expect(await screen.findByText(/Next charge on 10 February|Próxima cobrança em 10 de fevereiro/)).toBeTruthy();
    const billing = vi.spyOn(diary, "premiumBilling").mockResolvedValue(premium({ premium: true, state: "active",
      until: "2027-02-09", days_left: 20, ...can, subscription: { ...sub, renews: false, next_charge_on: null } }));
    fireEvent.click(screen.getByRole("button", { name: /Cancel subscription|Cancelar assinatura/ }));
    expect(billing).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^(Cancel|Cancelar)$/ }));
    expect(await screen.findByText(/It does not renew|Não renova/)).toBeTruthy();
    expect(billing).toHaveBeenCalledWith({ action: "cancel" });
  });

  it("the price went down: she may switch with one new Pix; up, nothing changes", async () => {
    const active = { premium: true, state: "active" as const, until: "2027-02-09", days_left: 20, plan: "monthly" as const,
      ...can, has_payer: true, subscription: sub };
    show(<PremiumSection />, premium({ ...active, offer: { open: true, monthly_cents: 2490, annual_cents: 19900, trial_days: 30 },
      can_subscribe: { monthly: false, annual: false } }));
    expect(await screen.findByText(/Next charge on|Próxima cobrança em/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Switch to|Mudar para/ })).toBeNull();
    cleanup();
    show(<PremiumSection />, premium({ ...active, offer: { open: true, monthly_cents: 1490, annual_cents: 14900, trial_days: 30 } }));
    const billing = vi.spyOn(diary, "premiumBilling").mockResolvedValue(premium({ ...active,
      offer: { open: true, monthly_cents: 1490, annual_cents: 14900, trial_days: 30 },
      checkout: { id: "c2", plan: "monthly", price_cents: 1490, starts_on: "2027-02-10", paid_until: "2027-03-09",
        pix_payload: "000201PIX", payee: "Guessanti", expires_at: "2027-01-20T13:30:00Z", simulated: false } }));
    fireEvent.click(await screen.findByRole("button", { name: /Switch to R\$ 14,90 a month|Mudar para R\$ 14,90 por mês/ }));
    expect(await screen.findByText(/Charged by Guessanti|Cobrança feita por Guessanti/)).toBeTruthy();
    expect(billing).toHaveBeenCalledWith({ action: "subscribe", plan: "monthly" });
  });

  it("within 7 days, offers the money back", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "active", until: "2027-02-09", days_left: 30,
      ...can, subscription: { ...sub, refund_until: "2027-01-16" } }));
    fireEvent.click(await screen.findByRole("button", { name: /Get it back until|Receba de volta até/ }));
    expect(screen.getByText(/Premium ends today|O Premium termina hoje/)).toBeTruthy();
  });

  it("when the Pix failed, says how long it keeps trying", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "grace", until: "2027-02-17", days_left: 7,
      ...can, subscription: { ...sub, failed: true } }));
    expect(await screen.findByText(/did not go through|não foi pago/)).toBeTruthy();
    expect(screen.getByText(/17 (February|de fevereiro)/)).toBeTruthy();
  });

  it("paid in the trial: the subscription waits for the trial to end", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "trial", until: "2027-01-09", days_left: 5, trial_used: true,
      ...can, subscription: sub }));
    expect(await screen.findByText(/It starts on 10 January|Começa em 10 de janeiro/)).toBeTruthy();
  });

  it("the simulator shows only for a simulated subscription", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "active", until: "2027-02-09", days_left: 20, ...can,
      subscription: sub, simulated: true }));
    expect(await screen.findByText("Simulador (só no dev)")).toBeTruthy();
    const billing = vi.spyOn(diary, "premiumBilling").mockResolvedValue(premium({ premium: true, state: "active", ...can, subscription: sub, simulated: true }));
    fireEvent.click(screen.getByRole("button", { name: "Cobrança falhou (sem saldo)" }));
    await waitFor(() => expect(billing).toHaveBeenCalledWith({ action: "simulate", what: "charge_fails" }));
  });

  it("no simulator for a real one", async () => {
    show(<PremiumSection />, premium({ premium: true, state: "active", until: "2027-02-09", days_left: 20, ...can, subscription: sub }));
    await screen.findByText(/Next charge|Próxima cobrança/);
    expect(screen.queryByText("Simulador (só no dev)")).toBeNull();
  });

  it("her nota fiscal sits beside the receipt (20270215)", async () => {
    const paid: PremiumPayment = { plan: "monthly", amount_cents: 1990, due_on: "2027-01-10", paid_on: "2027-01-10", status: "received",
      starts_on: "2027-01-10", paid_until: "2027-02-09", receipt_url: "https://asaas/r" };
    show(<PremiumSection />, premium({ premium: true, state: "active", until: "2027-02-09", days_left: 20, ...can,
      can_subscribe: { monthly: false, annual: false }, subscription: sub,
      payments: [
        { ...paid, invoice: { number: "123", url: "https://asaas/nota.pdf" } },
        { ...paid, paid_on: "2026-12-10", invoice: { number: "SIM-000042", url: null } },
        { ...paid, paid_on: "2026-11-10", invoice: null },
      ] }));
    const link = await screen.findByRole("link", { name: /^(Invoice|Nota fiscal)$/ });
    expect(link.getAttribute("href")).toBe("https://asaas/nota.pdf");
    expect(screen.getAllByRole("link", { name: /^(Invoice|Nota fiscal)$/ })).toHaveLength(1);
    expect(screen.getByText(/SIM-000042/)).toBeTruthy();
  });
});
