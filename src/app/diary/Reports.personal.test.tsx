import { describe, expect, it } from "vitest";
import { render as rtl, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Statement, Summary } from "./Reports";
import { CATEGORIES, type MonthStatement } from "./diary";

const render = (ui: ReactElement) =>
  rtl(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

const month: MonthStatement = {
  period: "2026-11", first_day: "2026-11-01", last_day: "2026-11-30", to: "2026-11-30", complete: true, days_kept: 25,
  sales_cents: 200000, sales_by_method: { pix: 200000 },
  expenses_by_category: [{ category: "stock", group: "cogs", cents: 40000 }],
  expenses_cents: 40000, result_cents: 160000, salary_cents: null, profit_cents: null, taken_home_cents: 30000,
  receivable_cents: 0, payable_cents: 0, sold_on_terms: null, bought_on_terms: null, months: ["2026-11"],
};

describe("personal spending (category withdrawal)", () => {
  it("is called Gasto pessoal in the expense list", () => {
    expect(CATEGORIES.find((c) => c.id === "withdrawal")?.label).toMatch(/Personal spending|Gasto pessoal/);
  });

  it("has its own line in the month summary, with its share of sales", () => {
    render(<Summary s={month} refreshing={false} />);
    expect(screen.getByText(/Personal spending this month|Gasto pessoal no mês/)).toBeTruthy();
    expect(screen.getByText(/R\$\s?300,00/)).toBeTruthy();
    expect(screen.getByText(/15% (of your sales|das suas vendas)/)).toBeTruthy();
  });

  it("shows the line even at zero, so she sees the business kept its money", () => {
    render(<Summary s={{ ...month, taken_home_cents: 0 }} refreshing={false} />);
    expect(screen.getByText(/Personal spending this month|Gasto pessoal no mês/)).toBeTruthy();
    expect(screen.queryByText(/of your sales|das suas vendas/)).toBeNull();
  });

  it("puts the pay goal in the month card: progress once set, a link to set it before", () => {
    const { unmount } = render(<Summary s={{ ...month, salary_cents: 200000 }} refreshing={false} />);
    expect(screen.getByText(/80% (of your|da meta de)/)).toBeTruthy();
    expect(screen.getByText(/(R\$\s?400,00 to go|faltam R\$\s?400,00)/)).toBeTruthy();
    unmount();
    render(<Summary s={month} refreshing={false} />);
    expect(screen.getByText(/Set my pay goal|Definir minha meta/)).toBeTruthy();
  });

  it("stays out of the business's expenses in the detailed report", () => {
    render(<Statement s={month} />);
    expect(screen.getByText(/^(Personal spending|Gasto pessoal)$/)).toBeTruthy();
    expect(screen.queryByText(/Taken home|Retirada para casa|não é gasto/)).toBeNull();
  });
});
