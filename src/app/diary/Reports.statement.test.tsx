import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { Statement } from "./Reports";
import type { MonthStatement } from "./diary";

const month: MonthStatement = {
  period: "2026-11", first_day: "2026-11-01", last_day: "2026-11-30", to: "2026-11-30", complete: true, days_kept: 25,
  sales_cents: 200000, sales_by_method: { pix: 200000 },
  expenses_by_category: [
    { category: "rent_utilities", group: "opex", cents: 50000 },
    { category: "stock", group: "cogs", cents: 40000 },
    { category: "marketing", group: "opex", cents: 10000 },
  ],
  expenses_cents: 100000, result_cents: 100000, salary_cents: null, profit_cents: null, taken_home_cents: 0,
  receivable_cents: 0, payable_cents: 0, sold_on_terms: null, bought_on_terms: null, months: ["2026-11"],
};

/** The block of lines under a kind's heading, from its total line to the next kind. */
function block(label: RegExp) {
  const total = screen.getByText(label);
  return total.closest("div.space-y-1") as HTMLElement;
}

describe("the month report's marketing", () => {
  it("is a variable expense by default", () => {
    render(<Statement s={month} />);
    expect(within(block(/Variable expenses|Gastos variáveis/)).getByText(/Advertising|Divulgação/)).toBeTruthy();
    expect(within(block(/Fixed expenses|Gastos fixos/)).queryByText(/Advertising|Divulgação/)).toBeNull();
  });

  it("is fixed when she spent about the same on it three months running", () => {
    render(<Statement s={{ ...month, marketing_fixed: true }} />);
    const fixed = block(/Fixed expenses|Gastos fixos/);
    expect(within(fixed).getAllByText(/Advertising|Divulgação/).length).toBeGreaterThan(0);
    expect(within(block(/Variable expenses|Gastos variáveis/)).queryByText(/Advertising|Divulgação/)).toBeNull();
  });

  it("is not explained: the lines speak for themselves", () => {
    render(<Statement s={{ ...month, marketing_fixed: true }} />);
    expect(screen.queryByText(/up and down|Sobem e descem|whether you sell|vendendo ou não|De cada R\$ 100|Of every R\$ 100|últimos três meses/)).toBeNull();
  });
});
