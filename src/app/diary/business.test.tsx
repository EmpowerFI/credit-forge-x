import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BusinessSwitcher } from "./business";
import { BusinessContext, type BusinessState, businessLabel } from "./businessState";
import type { DiaryBusiness } from "./diary";

const biz = (over: Partial<DiaryBusiness>): DiaryBusiness => ({
  id: "b1", name: null, sector: null, city: null, state_uf: null, months_operating: null, formalization: null,
  is_first: true, archived: false,
  open_days: [1, 2, 3, 4, 5, 6, 7], monthly_need_cents: null, created_at: "2026-12-01T00:00:00Z", ...over,
});
const lunches = biz({ id: "b1", name: "Marmitas", is_first: true });
const cakes = biz({ id: "b2", name: "Bolos", is_first: false });
const shoes = biz({ id: "b3", name: "Sapatos", is_first: false, archived: true });

function withBusinesses(all: DiaryBusiness[], current: DiaryBusiness, includeArchived = false, settings = false) {
  const state: BusinessState = { all, active: all.filter((b) => !b.archived), current, select: () => undefined };
  return render(
    <MemoryRouter>
      <BusinessContext.Provider value={state}>
        <BusinessSwitcher includeArchived={includeArchived} settings={settings} />
      </BusinessContext.Provider>
    </MemoryRouter>,
  );
}

describe("BusinessSwitcher", () => {
  it("shows nothing to a woman with one business", () => {
    withBusinesses([lunches], lunches);
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("offers each business, the open one checked", () => {
    withBusinesses([lunches, cakes], cakes);
    const options = screen.getAllByRole("radio");
    expect(options.map((o) => o.textContent)).toEqual(["Marmitas", "Bolos"]);
    expect(screen.getByRole("radio", { checked: true }).textContent).toBe("Bolos");
  });

  it("leaves an archived business out of Hoje, and keeps it in the reports", () => {
    withBusinesses([lunches, cakes, shoes], lunches);
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("lists an archived business, marked, where its history is read", () => {
    withBusinesses([lunches, cakes, shoes], lunches, true);
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByText(/arquivado|archived/)).toBeTruthy();
  });

  it("on Hoje, leads to the chosen business's own settings", () => {
    withBusinesses([lunches, cakes], cakes, false, true);
    const link = screen.getByRole("link", { name: /Bolos/ });
    expect(link.getAttribute("href")).toBe("/app/diario/perfil/negocio");
  });
});

describe("businessLabel", () => {
  it("is her name for it, else what it sells, else 'my business'", () => {
    expect(businessLabel({ name: "Bolos", sector: "Alimentação" })).toBe("Bolos");
    expect(businessLabel({ name: null, sector: "Alimentação" })).toBe("Alimentação");
    expect(businessLabel({ name: null, sector: null })).toMatch(/business|negócio/);
  });
});
