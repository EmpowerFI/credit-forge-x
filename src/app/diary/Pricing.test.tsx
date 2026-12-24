import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Pricing from "./Pricing";
import { BusinessContext } from "./businessState";
import type { DiaryBusiness } from "./diary";
import { type PricingContext, pricingApi } from "./pricing";

const business = { id: "b1", name: "Doces da Bia", formalization: "mei", is_first: true, archived: false } as unknown as DiaryBusiness;
const context: PricingContext = {
  premium: true, business_id: "b1", city: "Recife", state: "PE", open_days: [1, 2, 3, 4, 5, 6, 7],
  pro_labore_cents: null, months: 2, expenses_cents: 100000, sales_cents: 400000, fee_bps: 125, das_cents: 7660,
  research: { limit: 10, left: 10 },
};

function show(c: PricingContext = context) {
  vi.spyOn(pricingApi, "context").mockResolvedValue(c);
  vi.spyOn(pricingApi, "list").mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <BusinessContext.Provider value={{ all: [business], active: [business], current: business, select: () => undefined }}>
        <MemoryRouter><Pricing /></MemoryRouter>
      </BusinessContext.Provider>
    </QueryClientProvider>,
  );
}

const next = () => fireEvent.click(screen.getByRole("button", { name: /^(Continue|Continuar)$/ }));

async function toResult() {
  fireEvent.click(await screen.findByRole("button", { name: /Work out a price|Calcular um preço/ }));
  fireEvent.change(screen.getByLabelText(/^(Name|Nome)$/), { target: { value: "Bolo de pote" } });
  next();
  fireEvent.change(screen.getByLabelText(/Materials or purchase cost|Material ou custo de compra/), { target: { value: "10" } });
  next();
  expect((screen.getByLabelText(/Business expenses|Despesas do negócio/) as HTMLInputElement).value).toBe("1.000,00");
  next();
}

afterEach(() => vi.restoreAllMocks());

describe("Preços", () => {
  it("locks the assistant without Premium", async () => {
    show({ ...context, premium: false });
    expect(await screen.findByText(/See Premium|Conhecer o Premium/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Work out a price|Calcular um preço/ })).toBeNull();
  });

  it("works out a product's price from her month and saves the one she picks", async () => {
    show();
    await toResult();
    // keep = 1 − (1000 + 76,60) ÷ 4000 − 1,25% = 71,8%: R$ 10 ÷ 0,718 → R$ 14,00; with 20% → R$ 19,30.
    expect(screen.getByText(/14,00/)).toBeTruthy();
    expect(screen.getByText(/19,30/)).toBeTruthy();
    const price = screen.getByLabelText(/The price you charge|O preço que você vai cobrar/) as HTMLInputElement;
    expect(price.value).toBe("19,30");
    fireEvent.change(price, { target: { value: "20" } });
    const save = vi.spyOn(pricingApi, "save").mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: /Save price|Salvar preço/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      name: "Bolo de pote", kind: "product", material_cents: 1000, minimum_cents: 1400, suggested_cents: 1930, price_cents: 2000,
    }), "b1"));
  });

  it("shows the market range near her, with its sources", async () => {
    show();
    await toResult();
    const research = vi.spyOn(pricingApi, "research").mockResolvedValue({
      cached: false,
      result: {
        found: true, unit: "unidade", low_cents: 1200, typical_cents: 1500, high_cents: 2200, note: null,
        sources: [{ url: "https://exemplo.com.br/bolo", title: "Bolo de pote" }],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Search prices in Recife|Pesquisar preços em Recife/ }));
    await waitFor(() => expect(research).toHaveBeenCalledWith("Bolo de pote", "product", "b1"));
    expect(await screen.findByText(/22,00/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Bolo de pote/ }).getAttribute("href")).toBe("https://exemplo.com.br/bolo");
  });

  it("asks for the city before searching", async () => {
    show({ ...context, city: null });
    await toResult();
    expect(screen.queryByRole("button", { name: /Search prices|Pesquisar preços/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Your business|O seu negócio/ }).getAttribute("href")).toBe("/app/diario/perfil/negocio");
  });

  it("shows the tutorial video, with captions, above the list and not inside the assistant", async () => {
    const { container } = show();
    await screen.findByRole("button", { name: /Work out a price|Calcular um preço/ });
    expect(container.querySelector("video track")?.getAttribute("src")).toBe("/app/diario-tutoriais/precos-tutorial.pt.vtt");
    fireEvent.click(screen.getByRole("button", { name: /Work out a price|Calcular um preço/ }));
    expect(container.querySelector("video")).toBeNull();
  });
});
