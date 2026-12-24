import { diaryDb } from "./db";
import { DiaryError } from "./diary";

// The pricing assistant (Diário Premium, 20270215100000): what the diary
// already knows, the prices she saved, the market range near her, and the
// arithmetic of a price.

/** What the diary already knows about the business (diary_pricing_context). */
export interface PricingContext {
  premium: boolean;
  business_id: string;
  city: string | null;
  state: string | null;
  open_days: number[];
  pro_labore_cents: number | null;
  /** Complete months recorded among the last three; the averages below are over them. */
  months: number;
  expenses_cents: number | null;
  sales_cents: number | null;
  /** The card fee her mix of payments implies, in basis points; null without sales. */
  fee_bps: number | null;
  das_cents: number | null;
  research: { limit: number; left: number };
}

export interface MarketRange {
  found: boolean;
  unit: string | null;
  low_cents: number | null;
  typical_cents: number | null;
  high_cents: number | null;
  sources: { url: string; title: string }[];
  note: string | null;
  researched_at?: string;
}

export type PriceKind = "product" | "service";

export interface SavedPrice {
  id: string;
  name: string;
  kind: PriceKind;
  unit: string | null;
  material_cents: number;
  hours: number | null;
  minimum_cents: number | null;
  suggested_cents: number | null;
  price_cents: number;
  market: MarketRange | null;
  updated_at: string;
}

export type PriceInput = Omit<SavedPrice, "id" | "updated_at"> & { id?: string };

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const rpc = diaryDb.rpc as unknown as (this: typeof diaryDb, f: string, a?: Record<string, unknown>) =>
    Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc.call(diaryDb, fn, args);
  if (error) throw new DiaryError(error.message);
  return data as T;
}

export const pricingApi = {
  context: (businessId?: string) => call<PricingContext>("diary_pricing_context", businessId ? { p_business_id: businessId } : {}),
  list: (businessId?: string) => call<SavedPrice[]>("diary_prices", businessId ? { p_business_id: businessId } : {}),
  save: (p: PriceInput, businessId?: string) =>
    call<SavedPrice[]>("diary_price_save", { p_price: p, ...(businessId ? { p_business_id: businessId } : {}) }),
  remove: (id: string) => call<null>("diary_price_delete", { p_id: id }),
  /** The market range near her city: kept for 30 days for everyone, ten new searches a month (price-research). */
  research: async (item: string, kind: PriceKind, businessId?: string) => {
    const { data, error } = await diaryDb.functions.invoke<{ cached: boolean; result: MarketRange }>("price-research", {
      method: "POST", body: { item, kind, business_id: businessId ?? null },
    });
    if (error) {
      const context = (error as { context?: Response }).context;
      const code = await context?.json().then((b: { error?: string }) => b?.error).catch(() => undefined);
      throw new DiaryError(code ?? "unavailable");
    }
    if (!data) throw new DiaryError("unavailable");
    return data;
  },
};

/** What a price is made of. Amounts in cents, rates in basis points (1% = 100). */
export interface PriceParts {
  kind: PriceKind;
  /** Materials for one unit, or used in one job. */
  material_cents: number;
  /** A service: hours one job takes, and hours she works a day. */
  hours_per_job?: number;
  hours_per_day?: number;
  /** Days her business opens a week. */
  days_per_week: number;
  expenses_cents: number;
  pro_labore_cents: number;
  das_cents: number;
  /** A product: what she sells a month, over which the month's costs are spread. */
  sales_cents: number;
  fee_bps: number;
  margin_bps: number;
}

export type PriceResult =
  | { status: "ok"; minimum_cents: number; suggested_cents: number }
  /** A product: the month's costs and the fee take all she sells, so no markup can cover them. */
  | { status: "costs_exceed_sales" }
  | { status: "missing"; field: "material" | "sales" | "hours" };

/** Up to the next ten cents: a price is never below what it must cover. */
const up = (cents: number) => Math.ceil(cents / 10) * 10;
const WEEKS_A_MONTH = 4.33;

/**
 * The minimum (covers materials, the month's costs, the DAS, her pró-labore and
 * the card fee) and the suggested price (the minimum with her margin).
 *
 * A product spreads the month's costs over what she sells: price = materials /
 * (1 − costs ÷ sales − fee − margin). A service charges its hours at what an
 * hour of her month costs: price = (materials + hours × hour cost) / (1 − fee − margin).
 */
export function priceOf(p: PriceParts): PriceResult {
  const fixed = Math.max(0, p.expenses_cents) + Math.max(0, p.pro_labore_cents) + Math.max(0, p.das_cents);
  const fee = Math.max(0, p.fee_bps) / 10000;
  const margin = Math.max(0, p.margin_bps) / 10000;
  if (p.kind === "product") {
    if (p.material_cents <= 0) return { status: "missing", field: "material" };
    if (p.sales_cents <= 0) return { status: "missing", field: "sales" };
    const keep = 1 - fixed / p.sales_cents - fee;
    if (keep <= 0.05) return { status: "costs_exceed_sales" };
    const minimum = up(p.material_cents / keep);
    const withMargin = keep - margin;
    const suggested = withMargin > 0.05 ? up(p.material_cents / withMargin) : minimum;
    return { status: "ok", minimum_cents: minimum, suggested_cents: Math.max(suggested, minimum) };
  }
  const hours = p.hours_per_job ?? 0;
  const perDay = p.hours_per_day ?? 0;
  if (hours <= 0 || perDay <= 0 || p.days_per_week <= 0) return { status: "missing", field: "hours" };
  const hourCost = fixed / (perDay * p.days_per_week * WEEKS_A_MONTH);
  const base = Math.max(0, p.material_cents) + hours * hourCost;
  if (base <= 0) return { status: "missing", field: "material" };
  const minimum = up(base / Math.max(0.05, 1 - fee));
  const suggested = up(base / Math.max(0.05, 1 - fee - margin));
  return { status: "ok", minimum_cents: minimum, suggested_cents: Math.max(suggested, minimum) };
}
