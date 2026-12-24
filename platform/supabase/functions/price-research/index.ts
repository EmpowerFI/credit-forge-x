// price-research — the market range for the pricing assistant (Diário Premium, 20270215100000).
//
// POST + her session, { item, kind: "product" | "service", business_id? }:
//   price_research_begin, as her: Premium, her city, the kept result for the
//   same item and city (any subscriber's, up to 30 days old) or a slot of her
//   ten a month. For a slot, the model searches the web near her city
//   (_shared/pricing.ts) and price_research_finish keeps what it found; a
//   failure gives the slot back.
//
// Only the item, its kind and her city are sent to the model. The log has
// counts and statuses, never the item.
//
// Secrets: ANTHROPIC_API_KEY (as diary-reading); optional ANTHROPIC_PRICING_MODEL.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY from the runtime.

import { createClient } from "@supabase/supabase-js";
import {
  checkedRange, PRICING_MODEL, readResponse, type ResearchAsk, researchCostMicroUsd, researchRequest, searchedUrls,
} from "../_shared/pricing.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const KNOWN = new Set(["premium_required", "pricing_needs_city", "pricing_item_invalid", "pricing_research_limit", "no_such_business"]);

/** Up to three rounds: a long search can pause its turn (pause_turn) and is resumed as it was. */
async function research(apiKey: string, ask: ResearchAsk) {
  const model = Deno.env.get("ANTHROPIC_PRICING_MODEL") || PRICING_MODEL;
  const prior: unknown[] = [];
  const urls = new Set<string>();
  let inputTokens = 0, outputTokens = 0, searches = 0;
  for (let round = 0; round < 3; round++) {
    const { url, init } = researchRequest(apiKey, ask, model, prior);
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error(`anthropic ${res.status}`);
    const r = readResponse(await res.json());
    inputTokens += r.inputTokens;
    outputTokens += r.outputTokens;
    searches += r.searches;
    for (const u of searchedUrls(r.content)) urls.add(u);
    if (r.report !== null) {
      return { range: checkedRange(r.report, urls), cost: researchCostMicroUsd(inputTokens, outputTokens, searches) };
    }
    if (r.stop !== "pause_turn") break;
    prior.push({ role: "assistant", content: r.content });
  }
  // No report: nothing it can stand behind.
  return { range: checkedRange(null, urls), cost: researchCostMicroUsd(inputTokens, outputTokens, searches) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "not_signed_in" }, 401);

  try {
    const body = await req.json().catch(() => ({})) as { item?: unknown; kind?: unknown; business_id?: unknown };
    if (typeof body.item !== "string" || (body.kind !== "product" && body.kind !== "service")) return json({ error: "bad_request" }, 400);

    const asCaller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const { data: begun, error: beginError } = await asCaller.rpc("price_research_begin", {
      p_item: body.item,
      p_kind: body.kind,
      p_business_id: typeof body.business_id === "string" ? body.business_id : null,
    });
    if (beginError) {
      const code = KNOWN.has(beginError.message) ? beginError.message : null;
      if (!code) console.error("price-research: begin failed", beginError.code);
      return json({ error: code ?? "unavailable" }, code ? 409 : 503);
    }
    const b = begun as { cached: boolean; result?: unknown; research_id?: string } & ResearchAsk;
    if (b.cached) return json({ cached: true, result: b.result });

    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    let outcome: Awaited<ReturnType<typeof research>> | null = null;
    try {
      outcome = await research(env("ANTHROPIC_API_KEY"), { item: b.item, kind: b.kind, city: b.city, state: b.state });
    } catch (e) {
      console.error("price-research: search failed", e instanceof Error ? e.message : "unknown");
    }
    const { data: kept, error: finishError } = await db.rpc("price_research_finish", {
      p_research_id: b.research_id,
      p_result: outcome ? outcome.range : null,
      p_cost_micro_usd: outcome ? outcome.cost : null,
    });
    if (finishError) console.error("price-research: finish failed", finishError.code);
    if (!outcome) return json({ error: "unavailable" }, 503);
    console.log(`price-research: found=${outcome.range.found} sources=${outcome.range.sources.length} cost_micro_usd=${outcome.cost}`);
    return json({ cached: false, result: kept ?? outcome.range });
  } catch (e) {
    console.error("price-research:", e instanceof Error ? e.message : e);
    return json({ error: "unavailable" }, 503);
  }
});
