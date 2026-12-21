import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MeiSection, { MeiLimitAlert } from "./Mei";
import { BusinessContext } from "./businessState";
import { diary, type DiaryBusiness, type DiaryMei } from "./diary";

const business = { id: "b1", name: "Pães da Bia", formalization: "mei", is_first: true, archived: false } as unknown as DiaryBusiness;
const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, cents: i === 0 ? 300000 : 0 }));
const base: DiaryMei = {
  business_id: "b1", fiscal: null, year: 2026, today: "2026-12-17", limit_cents: 8100000, proportional: false,
  sales_cents: 300000, months, shared_businesses: 1, level: "ok",
};
const fiscal = {
  cnpj: "11222333000181", legal_name: "BIA PAES", cnae_code: "1091102", cnae_text: "Panificação",
  opened_on: "2026-04-10", is_mei: true, activities: ["industria" as const], source: "brasilapi" as const, updated_at: "2026-12-17T12:00:00Z",
};

function show(node: React.ReactNode, m: DiaryMei, url = "/") {
  vi.spyOn(diary, "mei").mockResolvedValue(m);
  vi.spyOn(diary, "meiDas").mockRejectedValue(new Error("not in this test"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <BusinessContext.Provider value={{ all: [business], active: [business], current: business, select: () => undefined }}>
        <MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>
      </BusinessContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("Meu MEI", () => {
  it("asks for the CNPJ first, and looks it up in the registry", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      status: 200, ok: true,
      json: async () => ({ razao_social: "BIA PAES", cnae_fiscal: 1091102, cnae_fiscal_descricao: "Panificação", data_inicio_atividade: "2026-04-10", opcao_pelo_mei: true }),
    } as Response);
    show(<MeiSection />, base);
    const cnpj = await screen.findByLabelText("CNPJ");
    fireEvent.change(cnpj, { target: { value: "11222333000181" } });
    expect((cnpj as HTMLInputElement).value).toBe("11.222.333/0001-81");
    fireEvent.click(screen.getByRole("button", { name: /Look up|Buscar/ }));
    await waitFor(() => expect((screen.getByLabelText(/Legal name|Razão social/) as HTMLInputElement).value).toBe("BIA PAES"));
    expect((screen.getByLabelText(/Main CNAE|CNAE principal/) as HTMLInputElement).value).toBe("1091-1/02");
    expect((screen.getByRole("checkbox", { name: /Manufacturing|Indústria/ }) as HTMLInputElement).checked).toBe(true);

    const after = { ...base, fiscal, limit_cents: 6075000, proportional: true };
    const saved = vi.spyOn(diary, "setFiscal").mockResolvedValue(after);
    vi.spyOn(diary, "mei").mockResolvedValue(after);
    fireEvent.click(screen.getByRole("button", { name: /^(Save|Salvar)$/ }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith("b1", expect.objectContaining({ cnpj: "11222333000181", cnae_code: "1091102", is_mei: true, source: "brasilapi" })));
    expect(await screen.findByText(/Proportional limit|Limite proporcional/)).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Overview|Resumo/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("refuses a CNPJ with wrong check digits before asking anyone", async () => {
    show(<MeiSection />, base);
    fireEvent.change(await screen.findByLabelText("CNPJ"), { target: { value: "11222333000182" } });
    expect(screen.getByText(/not valid|não é válido/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Look up|Buscar/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("explains going over the limit", async () => {
    show(<MeiSection />, { ...base, fiscal, sales_cents: 9000000, level: "over" });
    expect(await screen.findByText(/up to 20%|até 20%/)).toBeTruthy();
  });

  it("shows the MEI limit only for a MEI", async () => {
    show(<MeiSection />, { ...base, fiscal: { ...fiscal, is_mei: false }, sales_cents: 9000000, level: "over" });
    expect(await screen.findByText(/only for a MEI|é para MEI/)).toBeTruthy();
    expect(screen.queryByText(/up to 20%|até 20%/)).toBeNull();
  });

  it("shows the tutorial video, with captions and its transcript, to a MEI only", async () => {
    const { container } = show(<MeiSection />, { ...base, fiscal, sales_cents: 100000, level: "ok" }, "/?aba=declaracoes");
    expect(await screen.findByText(/What the MEI reports are for|Para que servem os relatórios do MEI/)).toBeTruthy();
    const track = container.querySelector("video track");
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.hasAttribute("default")).toBe(true);
    expect(screen.getByText(/A EmpowerFI nunca envia nada ao governo/)).toBeTruthy();
  });

  it("keeps the tutorial out of the overview, in Declarações", async () => {
    show(<MeiSection />, { ...base, fiscal, sales_cents: 100000, level: "ok" });
    expect(await screen.findByRole("tab", { name: /Declarations|Declarações/ })).toBeTruthy();
    expect(screen.queryByText(/What the MEI reports are for|Para que servem os relatórios do MEI/)).toBeNull();
    expect(screen.queryByLabelText("CNPJ")).toBeNull();
  });

  it("Preparar on the overview opens the DASN that is due", async () => {
    vi.spyOn(diary, "premium").mockResolvedValue({ premium: false, state: "none", offer: { open: false } } as never);
    vi.spyOn(diary, "meiReportDraft").mockRejectedValue(new Error("not in this test"));
    vi.spyOn(diary, "meiReports").mockResolvedValue([]);
    const dasnDraft = vi.spyOn(diary, "dasnDraft").mockRejectedValue(new Error("not in this test"));
    show(<MeiSection />, { ...base, fiscal: { ...fiscal, opened_on: "2024-02-01" }, year: 2026, today: "2026-12-21", sales_cents: 0, level: "ok" });
    vi.spyOn(diary, "meiDas").mockResolvedValue({
      business_id: "b1", cnpj: "11222333000181", today: "2026-12-21", activities: ["industria"], pgmei_url: "#", dasn_url: "#",
      next: { year: 2026, month: 11, due_on: "2026-12-21", value: null, paid_on: null, reserved_cents: 0, weeks_left: 1, per_week_cents: 0 },
      overdue: null, dasn: { year: 2025, deadline: "2026-05-31", sent_on: null }, alerts: { enabled: true, has_device: true },
    } as never);
    fireEvent.click(await screen.findByRole("button", { name: /Prepare|Preparar/ }));
    await waitFor(() => expect(dasnDraft).toHaveBeenCalledWith(2025));
  });

  it("no tutorial when the CNPJ is not a MEI", async () => {
    show(<MeiSection />, { ...base, fiscal: { ...fiscal, is_mei: false }, sales_cents: 0, level: "ok" });
    await screen.findByText(/only for a MEI|é para MEI/);
    expect(screen.queryByText(/What the MEI reports are for|Para que servem os relatórios do MEI/)).toBeNull();
  });

  it("no limit alert on Today when the CNPJ is not a MEI", async () => {
    show(<MeiLimitAlert />, { ...base, fiscal: { ...fiscal, is_mei: false }, sales_cents: 9000000, level: "over" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("alerts on Today past 80% of the limit, and not before", async () => {
    show(<MeiLimitAlert />, { ...base, fiscal, sales_cents: 6600000, level: "near" });
    expect(await screen.findByRole("link", { name: /81%/ })).toBeTruthy();
  });

  it("says nothing on Today within the limit", async () => {
    show(<MeiLimitAlert />, { ...base, fiscal });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link")).toBeNull();
  });
});
