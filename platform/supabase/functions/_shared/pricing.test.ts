import { assert, assertEquals } from "jsr:@std/assert@1";
import { checkedRange, readResponse, researchCostMicroUsd, researchPrompt, researchRequest, searchedUrls } from "./pricing.ts";

const ask = { item: "Bolo de pote", kind: "product" as const, city: "Recife", state: "PE" };

Deno.test("only the item, its kind and her city are sent", () => {
  const { init } = researchRequest("k", ask);
  const body = JSON.parse(init.body as string);
  assertEquals(body.messages, [{ role: "user", content: "Item (produto): Bolo de pote\nCidade: Recife - PE, Brasil" }]);
  const search = body.tools.find((t: { name: string }) => t.name === "web_search");
  assertEquals(search.max_uses, 3);
  assertEquals(search.user_location, { type: "approximate", city: "Recife", region: "PE", country: "BR", timezone: "America/Sao_Paulo" });
  assertEquals(researchPrompt({ ...ask, kind: "service", state: null }), "Item (serviço): Bolo de pote\nCidade: Recife, Brasil");
});

const searched = new Set(["https://a.example/bolo", "https://b.example/bolos"]);

Deno.test("a range keeps only sources the search returned, in cents and in order", () => {
  const r = checkedRange({
    found: true, unit: "unidade", low_reais: 8, typical_reais: 10.5, high_reais: 15,
    sources: [
      { url: "https://a.example/bolo", title: "Bolos A" },
      { url: "https://invented.example/x", title: "Not searched" },
      { url: "https://a.example/bolo", title: "Again" },
    ],
    note: "Preços de confeitarias de Recife.",
  }, searched);
  assertEquals(r, {
    found: true, unit: "unidade", low_cents: 800, typical_cents: 1050, high_cents: 1500,
    sources: [{ url: "https://a.example/bolo", title: "Bolos A" }], note: "Preços de confeitarias de Recife.",
  });
});

Deno.test("anything short of a real range is not found, never a guess", () => {
  const base = { found: true, unit: null, low_reais: 8, typical_reais: 9, high_reais: 12, sources: [{ url: "https://a.example/bolo", title: "A" }], note: null };
  assertEquals(checkedRange({ ...base, found: false }, searched).found, false);
  assertEquals(checkedRange({ ...base, sources: [{ url: "https://invented.example", title: "x" }] }, searched).found, false);
  assertEquals(checkedRange({ ...base, low_reais: 12, high_reais: 12 }, searched).found, false);
  assertEquals(checkedRange({ ...base, low_reais: null }, searched).found, false);
  assertEquals(checkedRange(null, searched).found, false);
  assertEquals(checkedRange({ ...base, typical_reais: 50 }, searched).typical_cents, null);
});

Deno.test("a response gives the report, the pages searched and what it cost", () => {
  const body = {
    stop_reason: "tool_use",
    content: [
      { type: "server_tool_use", name: "web_search", input: { query: "bolo de pote preço recife" } },
      { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://a.example/bolo", title: "A" }] },
      { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "unavailable" } },
      { type: "tool_use", name: "report_prices", input: { found: false } },
    ],
    usage: { input_tokens: 20000, output_tokens: 400, server_tool_use: { web_search_requests: 2 } },
  };
  const r = readResponse(body);
  assertEquals(r.report, { found: false });
  assertEquals([...searchedUrls(r.content)], ["https://a.example/bolo"]);
  assertEquals(r.searches, 2);
  assertEquals(researchCostMicroUsd(r.inputTokens, r.outputTokens, r.searches), 2000 + 200 + 20000);
  assert(readResponse({}).report === null);
});
