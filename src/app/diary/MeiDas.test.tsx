import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MeiDas, { DasnSend, MeiAlertsToggle } from "./MeiDas";
import { BusinessContext } from "./businessState";
import { diary, type DiaryBusiness, type DiaryPremium, type MeiDas as MeiDasData } from "./diary";

const business = { id: "b1", name: "Bia Bolos", formalization: "mei", is_first: true, archived: false } as unknown as DiaryBusiness;
const premium = (on: boolean) => ({
  premium: on, state: on ? "trial" : "none", until: null, days_left: null, remind: false, trial_used: on, trial_started_on: null,
  trial_ends_on: null, plan: null, comp_source: null, comp_campaign: null, offer: { open: true, monthly_cents: 1990, annual_cents: 19900, trial_days: 30 },
}) as DiaryPremium;
const das = (p: Partial<MeiDasData> = {}, next: Partial<MeiDasData["next"]> = {}): MeiDasData => ({
  business_id: "b1", cnpj: "11222333000181", today: "2026-12-17", activities: ["comercio", "servicos"],
  pgmei_url: "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao",
  dasn_url: "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/dasnsimei.app/Identificacao",
  next: {
    year: 2026, month: 11, due_on: "2026-12-21",
    value: { year: 2026, from_year: 2026, estimated: false, inss_cents: 8105, icms_cents: 100, iss_cents: 500, extra_cents: 0, total_cents: 8705 },
    paid_on: null, reserved_cents: 0, weeks_left: 1, per_week_cents: 8705, ...next,
  },
  overdue: null,
  dasn: { year: 2025, deadline: "2026-05-31", sent_on: null },
  alerts: { enabled: true, has_device: true },
  ...p,
});

function show(d: MeiDasData, on = false, node: React.ReactNode = <MeiDas />) {
  vi.spyOn(diary, "premium").mockResolvedValue(premium(on));
  vi.spyOn(diary, "meiDas").mockResolvedValue(d);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BusinessContext.Provider value={{ all: [business], active: [business], current: business, select: () => undefined }}>
        <MemoryRouter>{node}</MemoryRouter>
      </BusinessContext.Provider>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("Meu MEI: DAS and DASN", () => {
  it("shows the next DAS, its value and due date, and links to the PGMEI", async () => {
    show(das());
    expect(await screen.findByText("R$ 87,05")).toBeTruthy();
    expect(screen.getByText(/21\/12/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /Get the DAS|Gerar o DAS/ });
    expect(link.getAttribute("href")).toContain("receita.fazenda.gov.br");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("marks the DAS paid, for free", async () => {
    show(das());
    const paid = vi.spyOn(diary, "meiDasPaid").mockResolvedValue(das({}, { paid_on: "2026-12-17", per_week_cents: 0 }));
    fireEvent.click(await screen.findByRole("button", { name: /I paid this DAS|Paguei este DAS/ }));
    await waitFor(() => expect(paid).toHaveBeenCalledWith("b1", 2026, 11, true));
    expect(await screen.findByText(/Paid on 17\/12|Pago em 17\/12/)).toBeTruthy();
  });

  it("says when the value is an estimate", async () => {
    show(das({}, { year: 2027, month: 1, value: { year: 2027, from_year: 2026, estimated: true, inss_cents: 8105, icms_cents: 100, iss_cents: 500, extra_cents: 0, total_cents: 8705 } }));
    expect(await screen.findByText(/\((estimate|estimado)\)/)).toBeTruthy();
  });

  it("without Premium the reserve is locked", async () => {
    show(das());
    expect(await screen.findByText(/With Premium, the diary tells you|Com o Premium, o diário mostra/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /I set it aside|Separei/ })).toBeNull();
  });

  it("with Premium she adds to the reserve and sees the weekly amount", async () => {
    show(das({}, { weeks_left: 2, per_week_cents: 4353 }), true);
    expect(await screen.findByText(/R\$ 43,53/)).toBeTruthy();
    const add = vi.spyOn(diary, "meiDasReserve").mockResolvedValue(das({}, { reserved_cents: 3000, per_week_cents: 2853 }));
    fireEvent.change(screen.getByLabelText(/Amount|Valor/), { target: { value: "30,00" } });
    fireEvent.click(screen.getByRole("button", { name: /I set it aside|Separei/ }));
    await waitFor(() => expect(add).toHaveBeenCalledWith("b1", 2026, 11, 3000));
  });

  it("asks about an overdue DAS not marked paid", async () => {
    show(das({ overdue: { year: 2026, month: 10, due_on: "2026-11-23" } }));
    expect(await screen.findByText(/fell due on 23\/11|venceu em 23\/11/)).toBeTruthy();
    const paid = vi.spyOn(diary, "meiDasPaid").mockResolvedValue(das());
    fireEvent.click(screen.getByRole("button", { name: /I already paid it|Já paguei/ }));
    await waitFor(() => expect(paid).toHaveBeenCalledWith("b1", 2026, 10, true));
  });

  it("last year's DASN can be sent on the government's site and marked", async () => {
    show(das(), false, <DasnSend year={2025} />);
    expect(await screen.findByRole("link", { name: /Send on gov.br|Enviar no gov.br/ })).toBeTruthy();
    const sent = vi.spyOn(diary, "meiDasnSent").mockResolvedValue(das({ dasn: { year: 2025, deadline: "2026-05-31", sent_on: "2026-12-17" } }));
    fireEvent.click(screen.getByRole("button", { name: /I sent it|Já enviei/ }));
    await waitFor(() => expect(sent).toHaveBeenCalledWith("b1", 2025, true));
  });

  it("points to Reminders when no phone is subscribed", async () => {
    show(das({ alerts: { enabled: true, has_device: false } }), false, <MeiAlertsToggle />);
    expect(await screen.findByRole("link", { name: /Reminders|Lembretes/ })).toBeTruthy();
  });
});

describe("Meu MEI: the DASN nudge on the overview", () => {
  it("shows the DASN due on the overview, with a way to prepare it", async () => {
    show(das());
    expect(await screen.findByText("DASN-SIMEI 2025")).toBeTruthy();
  });

  it("hides it once sent", async () => {
    show(das({ dasn: { year: 2025, deadline: "2026-05-31", sent_on: "2026-03-01" } }));
    await screen.findByText("R$ 87,05");
    expect(screen.queryByText("DASN-SIMEI 2025")).toBeNull();
  });
});
