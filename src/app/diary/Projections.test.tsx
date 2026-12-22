import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PremiumProjections, { PeriodDownload } from "./Projections";
import * as csv from "./monthCsv";
import { BusinessContext } from "./businessState";
import { diary, type DiaryBusiness, type DiaryPremium, type PeriodExport, type Projection } from "./diary";

const business = { id: "b1", name: "Bia Bolos", formalization: "mei", is_first: true, archived: false } as unknown as DiaryBusiness;
const premium = (on: boolean, open = true) => ({
  premium: on, state: on ? "trial" : "none", until: null, days_left: null, remind: false, trial_used: on, trial_started_on: null,
  trial_ends_on: null, plan: null, comp_source: null, comp_campaign: null, offer: { open, monthly_cents: 1990, annual_cents: 19900, trial_days: 30 },
}) as DiaryPremium;
const month = (period: string, i: number, o: number) => ({
  period, done_in_cents: 0, done_out_cents: 0, scheduled_in_cents: 0, scheduled_out_cents: 0,
  usual_in_cents: i, usual_out_cents: o, in_cents: i, out_cents: o, balance_cents: i - o,
});
const projection = (year: Partial<Projection["year"]> = {}): Projection => ({
  business_id: "b1", today: "2027-03-15", is_mei: true,
  year: {
    status: "ok", year: 2027, since: "2027-01-04", sales_cents: 3000000, projected_cents: 15295775, limit_cents: 8100000,
    crosses_on: "2027-07-14", room_per_month_cents: 510000, level: "will_cross", ...year,
  },
  cash: {
    history_months: 2, usual_in_cents: 1000000, usual_out_cents: 100000,
    months: [month("2027-03", 1716129, 51613), month("2027-04", 1200000, 250000), month("2027-05", 100000, 250000)],
  },
});

function show(on: boolean, p: Projection = projection(), open = true, node: React.ReactNode = <PremiumProjections />) {
  vi.spyOn(diary, "premium").mockResolvedValue(premium(on, open));
  const proj = vi.spyOn(diary, "projection").mockResolvedValue(p);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <BusinessContext.Provider value={{ all: [business], active: [business], current: business, select: () => undefined }}>
        <MemoryRouter>{node}</MemoryRouter>
      </BusinessContext.Provider>
    </QueryClientProvider>,
  );
  return { proj, view };
}

afterEach(() => vi.restoreAllMocks());

describe("Premium on Meu negócio: projections and export", () => {
  it("projects the year against the MEI limit, with the day it passes and the room per month", async () => {
    show(true);
    expect(await screen.findByText("R$ 152.957,75")).toBeTruthy();
    expect(screen.getByText(/14 (de )?(July|julho)/)).toBeTruthy();
    expect(screen.getByText("R$ 5.100,00")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });

  it("within the limit, it says nothing more than the numbers", async () => {
    show(true, projection({ projected_cents: 4000000, level: "ok", crosses_on: null }));
    expect(await screen.findByText("R$ 40.000,00")).toBeTruthy();
    expect(screen.queryByText(/pace|ritmo|Para ficar|stay within/)).toBeNull();
  });

  it("waits for four weeks of diary before projecting the year", async () => {
    show(true, projection({ status: "too_early", projected_cents: undefined, level: undefined }));
    expect(await screen.findByText(/4 (weeks|semanas)/)).toBeTruthy();
  });

  it("shows the next three months of cash, a negative month in red", async () => {
    show(true);
    expect(await screen.findByRole("rowheader", { name: /March|Março/ })).toBeTruthy();
    expect(screen.getByText("R$ 9.500,00")).toBeTruthy();
    expect(screen.getByText("−R$ 1.500,00").className).toContain("text-alert");
  });

  it("downloads from the month she is looking at, or the months she chooses", async () => {
    show(true, projection(), true, <PeriodDownload months={["2027-03", "2027-02", "2027-01", "2026-12"]} initial="2027-02" />);
    const file: PeriodExport = { from: "2027-01", to: "2027-02", months: [], lines: [], quiet_days: [] };
    const get = vi.spyOn(diary, "periodExport").mockResolvedValue(file);
    const down = vi.spyOn(csv, "downloadCsv").mockImplementation(() => undefined);
    const from = await screen.findByLabelText(/^(From|De)$/);
    expect((from as HTMLSelectElement).value).toBe("2027-02");
    expect((screen.getByLabelText(/^(To|Até)$/) as HTMLSelectElement).value).toBe("2027-02");
    fireEvent.change(from, { target: { value: "2027-01" } });
    fireEvent.click(screen.getByRole("button", { name: /Download spreadsheet|Baixar planilha/ }));
    await waitFor(() => expect(get).toHaveBeenCalledWith("2027-01", "2027-02"));
    await waitFor(() => expect(down).toHaveBeenCalledWith("empowerfi-diario-2027-01-a-2027-02.csv", expect.any(String)));
  });

  it("without Premium, one card points to it and nothing is asked of the server", async () => {
    const { proj } = show(false);
    expect(await screen.findByRole("link", { name: /See Premium|Conhecer o Premium/ })).toBeTruthy();
    expect(proj).not.toHaveBeenCalled();
  });

  it("shows nothing while Premium is not offered", async () => {
    const { view } = show(false, projection(), false);
    await waitFor(() => expect(diary.premium).toHaveBeenCalled());
    expect(view.container.textContent).toBe("");
  });
});
