import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PremiumSection, { PremiumReminder, premiumVisible } from "./Premium";
import { diary, type DiaryPremium } from "./diary";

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

  it("reminds her on Today only near the end of the trial", async () => {
    show(<PremiumReminder />, premium({ premium: true, state: "trial", until: "2027-01-15", days_left: 8, remind: true, trial_used: true }));
    expect(await screen.findByRole("link", { name: /8 days left|Faltam 8 dias/ })).toBeTruthy();
  });

  it("shows nothing where the database has no Premium yet", async () => {
    show(<PremiumReminder />, new Error("Could not find the function public.diary_premium"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
