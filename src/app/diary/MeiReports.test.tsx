import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MeiReports, { centsOrZero } from "./MeiReports";
import MeiReportPage from "./MeiReportPage";
import { BusinessContext } from "./businessState";
import { diary, type DasnDraft, type DiaryBusiness, type DiaryMei, type DiaryPremium, type MeiReport, type MeiReportDraft } from "./diary";

const business = { id: "b1", name: "Pães da Bia", formalization: "mei", is_first: true, archived: false } as unknown as DiaryBusiness;
const fiscal = {
  cnpj: "11222333000181", legal_name: "BIA PAES", cnae_code: "1091102", cnae_text: "Panificação", opened_on: "2025-03-01",
  is_mei: true, activities: ["comercio", "industria"] as ("comercio" | "industria" | "servicos")[], source: "typed" as const, updated_at: "2026-12-17T12:00:00Z",
};
const mei: DiaryMei = {
  business_id: "b1", fiscal, year: 2026, today: "2026-12-17", limit_cents: 8100000, proportional: false,
  sales_cents: 300000, months: [], shared_businesses: 1, level: "ok",
};
const premium = (on: boolean) => ({
  premium: on, state: on ? "trial" : "none", until: null, days_left: null, remind: false, trial_used: on, trial_started_on: null,
  trial_ends_on: null, plan: null, comp_source: null, comp_campaign: null, offer: { open: true, monthly_cents: 1990, annual_cents: 19900, trial_days: 30 },
}) as DiaryPremium;
const draft = (p: Partial<MeiReportDraft> = {}): MeiReportDraft => ({
  business_id: "b1", year: 2026, month: 11, total_cents: 300000, activities: ["comercio", "industria"], partial: false, saved: null, ...p,
});
const dasn = (p: Partial<DasnDraft> = {}): DasnDraft => ({
  business_id: "b1", year: 2026, total_cents: 400000, activities: ["comercio", "industria"], icms_cents: 300000,
  months_missing: [2], partial: true, deadline: "2027-05-31", saved: null, ...p,
});
const report: MeiReport = {
  id: "r1", kind: "month", business_id: "b1", cnpj: "11222333000181", legal_name: "BIA PAES", year: 2026, month: 11, total_cents: 300000,
  lines: {
    comercio: { total_cents: 100000, with_nf_cents: 0, without_nf_cents: 100000 },
    industria: { total_cents: 200000, with_nf_cents: 50000, without_nf_cents: 150000 },
  },
  partial: false, generated_at: "2026-12-17T15:00:00Z",
};

function show(on: boolean, d: MeiReportDraft, y: DasnDraft, m: DiaryMei = mei) {
  vi.spyOn(diary, "premium").mockResolvedValue(premium(on));
  vi.spyOn(diary, "meiReportDraft").mockResolvedValue(d);
  vi.spyOn(diary, "dasnDraft").mockResolvedValue(y);
  vi.spyOn(diary, "meiReports").mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BusinessContext.Provider value={{ all: [business], active: [business], current: business, select: () => undefined }}>
        <MemoryRouter initialEntries={["/app/diario/perfil/mei"]}>
          <Routes>
            <Route path="/app/diario/perfil/mei" element={<MeiReports m={m} />} />
            <Route path="/app/diario/mei/relatorio/:id" element={<p>opened report</p>} />
          </Routes>
        </MemoryRouter>
      </BusinessContext.Provider>
    </QueryClientProvider>,
  );
}

function page(r: MeiReport) {
  vi.spyOn(diary, "meiReport").mockResolvedValue(r);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/app/diario/mei/relatorio/${r.id}`]}>
        <Routes><Route path="/app/diario/mei/relatorio/:id" element={<MeiReportPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("MEI monthly report and DASN", () => {
  it("reads amounts, and empty as zero", () => {
    expect(centsOrZero("")).toBe(0);
    expect(centsOrZero("0,00")).toBe(0);
    expect(centsOrZero("1.250,50")).toBe(125050);
    expect(centsOrZero("abc")).toBeNull();
  });

  it("without Premium shows the month but not the button", async () => {
    show(false, draft(), dasn());
    await waitFor(() => expect(screen.getAllByText(/part of Diário Premium|faz parte do Diário Premium/)).toHaveLength(2));
    expect(screen.queryByRole("button", { name: /Make the report|Gerar o relatório/ })).toBeNull();
  });

  it("asks for the split between activities, fills the last with the rest, then opens the report", async () => {
    show(true, draft(), dasn());
    const make = await screen.findByRole("button", { name: /Make the report|Gerar o relatório/ });
    // Nothing typed yet: the whole month goes to the last activity and the button works.
    expect((make as HTMLButtonElement).disabled).toBe(false);
    const totals = screen.getAllByLabelText(/Sales in this activity|Vendas nesta atividade/);
    expect(totals).toHaveLength(1);
    const nf = screen.getAllByLabelText(/How much had a nota fiscal|Quanto teve nota fiscal/);
    fireEvent.change(totals[0], { target: { value: "3.500" } });
    expect(screen.getByText(/add up to R\$ 3\.500,00|somam R\$ 3\.500,00/)).toBeTruthy();
    expect((make as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(totals[0], { target: { value: "1.000" } });
    expect(screen.getAllByText("R$ 2.000,00")).toHaveLength(2); // the rest, and its "sem nota"
    fireEvent.change(nf[1], { target: { value: "500" } });
    expect(screen.getByText("R$ 1.500,00")).toBeTruthy();
    const saved = vi.spyOn(diary, "meiReportSave").mockResolvedValue(report);
    fireEvent.click(make);
    await waitFor(() => expect(saved).toHaveBeenCalledWith("b1", 2026, 11, {
      comercio: { total_cents: 100000, with_nf_cents: 0 },
      industria: { total_cents: 200000, with_nf_cents: 50000 },
    }));
    expect(await screen.findByText("opened report")).toBeTruthy();
  });

  it("with one activity only asks how much had a nota", async () => {
    show(true, draft({ activities: ["servicos"] }), dasn({ activities: ["servicos"], icms_cents: 0 }),
      { ...mei, fiscal: { ...fiscal, activities: ["servicos"] } });
    await screen.findByRole("button", { name: /Make the report|Gerar o relatório/ });
    expect(screen.queryByLabelText(/Sales in this activity|Vendas nesta atividade/)).toBeNull();
    expect(screen.getByText(/only provides services|só presta serviços/)).toBeTruthy();
  });

  it("points out a month that changed since its report", async () => {
    show(true, draft({ saved: { ...report, total_cents: 250000 } }), dasn());
    expect(await screen.findByText(/sales changed since you made|mudaram desde que você gerou/)).toBeTruthy();
  });

  it("prepares the DASN once she says whether she had an employee", async () => {
    show(true, draft(), dasn());
    expect(await screen.findByText(/report of february|relatório mensal de fevereiro/i)).toBeTruthy();
    const prep = screen.getByRole("button", { name: /Prepare the DASN|Preparar a DASN/ });
    expect((prep as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /^(No|Não)$/ }));
    const saved = vi.spyOn(diary, "dasnSave").mockResolvedValue({ ...report, id: "d1", kind: "dasn", month: null });
    fireEvent.click(prep);
    await waitFor(() => expect(saved).toHaveBeenCalledWith("b1", 2026, { icms_cents: 300000, had_employee: false }));
  });

  it("prints the monthly report in the official layout", async () => {
    page(report);
    expect(await screen.findByText(/Relatório mensal das receitas brutas/i)).toBeTruthy();
    expect(screen.getByText("11.222.333/0001-81")).toBeTruthy();
    const total = screen.getByText(/Total das receitas com venda de produtos industrializados/).closest("tr")!;
    expect(total.textContent).toContain("R$ 2.000,00");
    const without = screen.getByText(/Venda de produtos industrializados com dispensa/).closest("tr")!;
    expect(without.textContent).toContain("R$ 1.500,00");
    expect(screen.getByText(/Total geral das receitas brutas no mês/).closest("tr")!.textContent).toContain("R$ 3.000,00");
    expect(screen.getByRole("button", { name: /Print or save as PDF|Imprimir ou salvar em PDF/ })).toBeTruthy();
  });

  it("prints the DASN numbers", async () => {
    page({ ...report, id: "d1", kind: "dasn", month: null, total_cents: 400000, lines: { icms_cents: 250000, iss_cents: 150000, had_employee: false } });
    expect(await screen.findByText(/Possuiu empregado/)).toBeTruthy();
    expect(screen.getByText(/serviços \(ISS\)/).closest("tr")!.textContent).toContain("R$ 1.500,00");
    expect(screen.getByText(/31\/05\/2027/)).toBeTruthy();
  });
});
