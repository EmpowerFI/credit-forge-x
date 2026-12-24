import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ diaryDb: {} }));

const { priceOf } = await import("./pricing");

const month = { days_per_week: 5, expenses_cents: 100000, pro_labore_cents: 200000, das_cents: 8000, fee_bps: 125, margin_bps: 2000 };

describe("priceOf", () => {
  it("a product spreads the month's costs over what she sells", () => {
    // Costs R$ 3.080 over R$ 4.000 sold: 77%. Fee 1,25%. Keeps 21,75% before margin.
    const r = priceOf({ ...month, kind: "product", material_cents: 400, sales_cents: 400000 });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.minimum_cents).toBe(1840); // 4,00 / 0,2175 = 18,39 -> 18,40
    expect(r.suggested_cents).toBe(1840); // 20% margin would leave 1,75%: no room, so the minimum
  });

  it("with room, the margin goes on top", () => {
    const r = priceOf({ ...month, kind: "product", material_cents: 400, sales_cents: 1000000 });
    // Costs 30,8% + fee 1,25% -> keeps 67,95%; with 20% margin 47,95%.
    expect(r).toEqual({ status: "ok", minimum_cents: 590, suggested_cents: 840 });
  });

  it("says so when the month's costs take everything she sells", () => {
    expect(priceOf({ ...month, kind: "product", material_cents: 400, sales_cents: 300000 })).toEqual({ status: "costs_exceed_sales" });
  });

  it("a service charges its hours at what an hour of her month costs", () => {
    // R$ 3.080 over 8h x 5 days x 4,33 weeks = 173,2h: R$ 17,78 an hour. 2h + R$ 10 of materials = R$ 45,57.
    const r = priceOf({ ...month, kind: "service", material_cents: 1000, hours_per_job: 2, hours_per_day: 8, sales_cents: 0 });
    expect(r).toEqual({ status: "ok", minimum_cents: 4620, suggested_cents: 5790 });
  });

  it("asks for what is missing", () => {
    expect(priceOf({ ...month, kind: "product", material_cents: 0, sales_cents: 400000 })).toEqual({ status: "missing", field: "material" });
    expect(priceOf({ ...month, kind: "product", material_cents: 400, sales_cents: 0 })).toEqual({ status: "missing", field: "sales" });
    expect(priceOf({ ...month, kind: "service", material_cents: 0, sales_cents: 0 })).toEqual({ status: "missing", field: "hours" });
  });
});
