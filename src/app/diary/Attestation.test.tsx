import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import Attestation from "./Attestation";
import { type Attestation as Data, diary } from "./diary";

const base: Data = {
  status: "building", days_kept: 42, issue_days: 60, complete_days: 90,
  since: "2026-09-01", to: "2026-12-15", issued_on: null, completed_on: null,
  business: { name: "Doces da Iara", sector: null, city: "Recife", state: "PE" },
  months: [
    { period: "2026-10", complete: true, days_kept: 20, sales_cents: 100000, expenses_cents: 40000, result_cents: 60000 },
    { period: "2026-11", complete: true, days_kept: 22, sales_cents: 150000, expenses_cents: 50000, result_cents: 100000 },
  ],
  payment: { method: "pix", lines: 30, cents: 90000, total_lines: 45 },
  biggest_fixed: { category: "rent_utilities", cents: 30000 },
  biggest_variable: { category: "stock", cents: 45000 },
};

function show(a: Data) {
  vi.spyOn(diary, "attestation").mockResolvedValue(a);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}><Attestation name="Iara Souza" /></QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("Atestado de engajamento", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("says how many days are left while it is being built", async () => {
    show(base);
    expect(await screen.findByText(/18 (more days|dias)/)).toBeTruthy();
    expect(screen.queryByRole("img", { name: /stamp|carimbo|selo/i })).toBeNull();
  });

  it("is stamped once issued, and names the day", async () => {
    show({ ...base, status: "issued", days_kept: 61, issued_on: "2026-12-14" });
    expect(await screen.findByRole("img", { name: /issued|emitido/i })).toBeTruthy();
    expect(screen.getByText(/14/)).toBeTruthy();
  });

  it("gets the three-month stamp at ninety", async () => {
    show({ ...base, status: "complete", days_kept: 95, issued_on: "2026-11-01", completed_on: "2026-12-01" });
    expect(await screen.findByRole("img", { name: /three-month|três meses/i })).toBeTruthy();
  });

  it("shows the journey: months, how clients pay, the biggest expenses", async () => {
    show(base);
    expect(await screen.findByText(/50%/)).toBeTruthy();
    expect(screen.getByText(/30 (of|de) 45/)).toBeTruthy();
    expect(screen.getByText(/Rent|Aluguel/)).toBeTruthy();
    expect(screen.getByText(/Goods|Mercadoria/)).toBeTruthy();
  });

  it("never reads as credit", async () => {
    show({ ...base, status: "complete", days_kept: 95, issued_on: "2026-11-01", completed_on: "2026-12-01" });
    expect(await screen.findByText(/not a credit analysis|Não é análise de crédito/)).toBeTruthy();
  });
});
