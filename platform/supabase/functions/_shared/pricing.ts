// The market range for the pricing assistant (20270215100000): what the model
// is asked, and how its answer is checked. Kept apart from price-research so
// the rules can be tested without a network.
//
// Only the item, whether it is a product or a service, and her city leave the
// diary. The model searches the web and reports prices it found; every source
// it gives must be one of the pages the search returned, and a range needs at
// least two prices, or it says it found nothing. It never makes a number up.

export const PRICING_MODEL = "claude-haiku-5-5";
/** Searches per research: enough for a range, cheap enough at US$ 10 per 1,000. */
export const PRICING_MAX_SEARCHES = 3;
/** US$ per 1,000 searches, for the cost kept with each research. */
export const USD_PER_SEARCH = 0.01;

export interface ResearchAsk {
  item: string;
  kind: "product" | "service";
  city: string;
  state: string | null;
}

export interface MarketSource {
  url: string;
  title: string;
}

export interface MarketRange {
  found: boolean;
  unit: string | null;
  low_cents: number | null;
  typical_cents: number | null;
  high_cents: number | null;
  sources: MarketSource[];
  note: string | null;
}

export const REPORT_PRICES_TOOL = {
  name: "report_prices",
  description:
    "Report the price range found in the web search results. Call it once, at the end. If fewer than two prices for this item in or near the city were found, report found=false.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["found", "unit", "low_reais", "typical_reais", "high_reais", "sources", "note"],
    properties: {
      found: { type: "boolean", description: "True only if at least two prices for this item were found in the results." },
      unit: { type: ["string", "null"], description: "What one price buys, in Portuguese (e.g. 'unidade', 'kg', 'hora', 'atendimento')." },
      low_reais: { type: ["number", "null"], description: "The lowest price found, in reais." },
      typical_reais: { type: ["number", "null"], description: "The most common or middle price found, in reais." },
      high_reais: { type: ["number", "null"], description: "The highest price found, in reais." },
      sources: {
        type: "array",
        description: "Up to 5 pages from the search results where the prices were seen.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "title"],
          properties: { url: { type: "string" }, title: { type: "string" } },
        },
      },
      note: { type: ["string", "null"], description: "One short sentence in Portuguese about what the range covers, or null." },
    },
  },
} as const;

const SYSTEM = [
  "You research typical retail prices in Brazil for a small business owner who is setting her own price.",
  "Search the web for what this item sells for in or near the given city, in reais. Prefer local sellers, then the state, then Brazil.",
  "Use only prices you saw in the search results; never estimate one. Ignore wholesale prices and prices for clearly different items.",
  "When done, call report_prices once. Do not write any other text.",
].join(" ");

export function researchPrompt(a: ResearchAsk): string {
  const kind = a.kind === "service" ? "serviço" : "produto";
  const place = a.state ? `${a.city} - ${a.state}` : a.city;
  return `Item (${kind}): ${a.item}\nCidade: ${place}, Brasil`;
}

/** The Messages API request: web search, near her city, then the report tool. */
export function researchRequest(apiKey: string, a: ResearchAsk, model = PRICING_MODEL, prior: unknown[] = []): { url: string; init: RequestInit } {
  const messages = [{ role: "user", content: researchPrompt(a) }, ...prior];
  return {
    url: "https://api.anthropic.com/v1/messages",
    init: {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 4000,
        system: SYSTEM,
        output_config: { effort: "low" },
        tools: [
          {
            type: "web_search_20260318",
            name: "web_search",
            max_uses: PRICING_MAX_SEARCHES,
            allowed_callers: ["direct"],
            user_location: { type: "approximate", city: a.city, ...(a.state ? { region: a.state } : {}), country: "BR", timezone: "America/Sao_Paulo" },
          },
          REPORT_PRICES_TOOL,
        ],
        tool_choice: { type: "auto" },
        messages,
      }),
    },
  };
}

interface Block {
  type?: string;
  name?: string;
  input?: unknown;
  content?: unknown;
}

/** Every page the searches in a response returned. */
export function searchedUrls(content: Block[]): Set<string> {
  const urls = new Set<string>();
  for (const b of content) {
    if (b?.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content as { url?: unknown }[]) if (typeof r?.url === "string") urls.add(r.url);
    }
  }
  return urls;
}

const cents = (reais: unknown): number | null =>
  typeof reais === "number" && Number.isFinite(reais) && reais > 0 && reais < 1_000_000 ? Math.round(reais * 100) : null;

const NOT_FOUND: MarketRange = { found: false, unit: null, low_cents: null, typical_cents: null, high_cents: null, sources: [], note: null };

/**
 * The range out of the model's report, checked: sources only from the search
 * results (https only), numbers in order, at least two distinct prices and one
 * source. Anything short of that is "not found", never a guess.
 */
export function checkedRange(report: unknown, urls: Set<string>): MarketRange {
  const r = report as Record<string, unknown> | null;
  if (!r || r.found !== true) return NOT_FOUND;
  const low = cents(r.low_reais), typical = cents(r.typical_reais), high = cents(r.high_reais);
  const sources = (Array.isArray(r.sources) ? r.sources : [])
    .map((s) => s as { url?: unknown; title?: unknown })
    .filter((s): s is MarketSource => typeof s.url === "string" && typeof s.title === "string")
    .filter((s) => urls.has(s.url) && s.url.startsWith("https://"))
    .filter((s, i, all) => all.findIndex((x) => x.url === s.url) === i)
    .slice(0, 5)
    .map((s) => ({ url: s.url, title: s.title.slice(0, 120) }));
  if (low === null || high === null || low >= high || sources.length === 0) return NOT_FOUND;
  const mid = typical !== null && typical >= low && typical <= high ? typical : null;
  return {
    found: true,
    unit: typeof r.unit === "string" && r.unit.trim() ? r.unit.trim().slice(0, 30) : null,
    low_cents: low,
    typical_cents: mid,
    high_cents: high,
    sources,
    note: typeof r.note === "string" && r.note.trim() ? r.note.trim().slice(0, 200) : null,
  };
}

/** The report tool's input, the searches made and the tokens, out of one response. */
export function readResponse(body: unknown): {
  report: unknown | null;
  content: Block[];
  stop: string | null;
  searches: number;
  inputTokens: number;
  outputTokens: number;
} {
  const b = body as {
    content?: Block[];
    stop_reason?: string;
    usage?: { input_tokens?: number; output_tokens?: number; server_tool_use?: { web_search_requests?: number } };
  };
  const content = Array.isArray(b?.content) ? b.content : [];
  const tool = content.find((c) => c?.type === "tool_use" && c?.name === REPORT_PRICES_TOOL.name);
  return {
    report: tool ? tool.input ?? null : null,
    content,
    stop: typeof b?.stop_reason === "string" ? b.stop_reason : null,
    searches: b?.usage?.server_tool_use?.web_search_requests ?? 0,
    inputTokens: b?.usage?.input_tokens ?? 0,
    outputTokens: b?.usage?.output_tokens ?? 0,
  };
}

/** Haiku 5.5 at US$ 0,10 / 0,50 per million tokens plus the searches, in micro-dollars. */
export function researchCostMicroUsd(inputTokens: number, outputTokens: number, searches: number): number {
  return Math.round(inputTokens * 0.1 + outputTokens * 0.5 + searches * USD_PER_SEARCH * 1_000_000);
}
