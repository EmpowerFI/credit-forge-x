import { describe, expect, it, vi } from "vitest";

vi.mock("../diary/db", () => ({ diaryDb: {} }));

const { hasOwnGoals, newMilestoneCode, onboardingRates, rewardsProblem } = await import("./impacto");

const ok = { code: "m_1", threshold_days: 7, title: "Kit", how_to_redeem: "Cupom REDE10", redeem_url: "" };

describe("a sponsor's rewards, before they go", () => {
  it("accepts a gift with its code and an https link", () => {
    expect(rewardsProblem([ok, { ...ok, code: "m_2", threshold_days: 14, redeem_url: "https://rede.org/cupom" }])).toBeNull();
  });
  it("accepts no reward at all", () => {
    expect(rewardsProblem([])).toBeNull();
  });
  it("needs to say how to redeem it", () => {
    expect(rewardsProblem([{ ...ok, how_to_redeem: "  " }])).toMatch(/resgatar|redeem/);
  });
  it("refuses two rewards on the same day", () => {
    expect(rewardsProblem([ok, { ...ok, code: "m_2" }])).toMatch(/mesmo dia|same day/);
  });
  it("refuses a link that is not https", () => {
    expect(rewardsProblem([{ ...ok, redeem_url: "http://rede.org" }])).toMatch(/https/);
  });
  it("refuses days out of range", () => {
    expect(rewardsProblem([{ ...ok, threshold_days: 0 }])).not.toBeNull();
    expect(rewardsProblem([{ ...ok, threshold_days: 1.5 }])).not.toBeNull();
  });
  it("makes codes the database accepts", () => {
    expect(newMilestoneCode()).toMatch(/^[a-z0-9_]{2,40}$/);
  });
});

const { cohortSales } = await import("./impacto");
const month = (m: string, mean: number, median: number, suppressed = false) =>
  suppressed ? { month: m, suppressed: true, women: null } : { month: m, suppressed: false, women: 6, mean_sales_cents: mean, median_sales_cents: median };

describe("the cohort's sales", () => {
  it("compares the last two complete months, by the median", () => {
    const c = cohortSales([month("2026-09-01", 150000, 120000), month("2026-10-01", 180000, 132000), month("2026-11-01", 50000, 40000)], "2026-11-04");
    expect(c).toMatchObject({ month: "2026-10-01", mean_cents: 180000, median_cents: 132000, trend: "up", change_bps: 1000 });
  });
  it("says down, and steady within 1%", () => {
    expect(cohortSales([month("2026-09-01", 1, 100000), month("2026-10-01", 1, 90000)], "2026-11-04")?.trend).toBe("down");
    expect(cohortSales([month("2026-09-01", 1, 100000), month("2026-10-01", 1, 100500)], "2026-11-04")?.trend).toBe("steady");
  });
  it("counts the month in progress once it is over", () => {
    expect(cohortSales([month("2026-10-01", 1, 100000), month("2026-11-01", 1, 120000)], "2026-11-30")?.month).toBe("2026-11-01");
  });
  it("has no trend without the month just before, or with it hidden", () => {
    expect(cohortSales([month("2026-08-01", 1, 100000), month("2026-10-01", 1, 120000)], "2026-11-04")?.trend).toBeUndefined();
    expect(cohortSales([month("2026-09-01", 0, 0, true), month("2026-10-01", 1, 120000)], "2026-11-04")?.trend).toBeUndefined();
    expect(cohortSales([month("2026-11-01", 1, 1)], "2026-11-04")).toBeNull();
  });
});

describe("engagement from the WhatsApp onboarding", () => {
  const participation = {
    authorised: 100, enrolled: 90, started: 60, active_7d: 45, days_recorded: 0, quiet_days: 0,
    days_per_week: null, median_streak: null, goals_set: 0, goals_met: 0,
  };
  const funnel = [{ key: "kept_7" as const, n: 30 }];
  const onboarding = { interested: 200, onboarded: 120, counted_at: "2026-12-04T12:00:00Z" };

  it("measures each step against the onboarding", () => {
    const rates = onboardingRates({ onboarding, participation, funnel });
    expect(rates.map((r) => [r.key, r.n, r.of])).toEqual([
      ["finished", 120, 200],
      ["enrolled", 90, 120],
      ["first_day", 60, 120],
      ["active_7d", 45, 120],
      ["kept_7", 30, 120],
      ["end_to_end", 30, 200],
    ]);
  });
  it("shows nothing without totals", () => {
    expect(onboardingRates({ participation, funnel })).toEqual([]);
  });
  it("leaves out a rate whose base is missing or zero", () => {
    const rates = onboardingRates({ onboarding: { ...onboarding, onboarded: null }, participation, funnel });
    expect(rates.map((r) => r.key)).toEqual(["end_to_end"]);
    expect(onboardingRates({ onboarding: { interested: 0, onboarded: 0, counted_at: null }, participation, funnel })).toEqual([]);
  });
  it("still measures the onboarding before the campaign starts", () => {
    expect(onboardingRates({ onboarding }).map((r) => r.key)).toEqual(["finished"]);
  });
});

describe("hasOwnGoals", () => {
  const g = (kind: "goal" | "completion" | "perk") =>
    ({ code: kind, title: null, kind, threshold_days: 5, on: "2027-01-22", past: false, apt: 0, reward_cents: null });
  it("tells a campaign with goals of its own from one with milestones", () => {
    expect(hasOwnGoals({ women: 3, goals: [g("goal"), g("completion")] })).toBe(true);
    expect(hasOwnGoals({ women: 3, goals: [g("perk"), g("completion")] })).toBe(false);
    expect(hasOwnGoals(null)).toBe(false);
  });
});
