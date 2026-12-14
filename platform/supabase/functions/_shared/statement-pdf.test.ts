import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { checkStatement, statementPdfRequest, STATEMENT_TOOL } from "./statement-pdf.ts";

const TODAY = "2026-12-14";

Deno.test("the request sends the PDF as a document and forces the tool", () => {
  const { url, init } = statementPdfRequest("k", "claude-haiku-5-5", "JVBERi0x");
  assertEquals(url, "https://api.anthropic.com/v1/messages");
  const body = JSON.parse(String(init.body));
  assertEquals(body.tool_choice, { type: "tool", name: STATEMENT_TOOL.name });
  assertEquals(body.messages[0].content[0], { type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0x" } });
});

Deno.test("keeps well-formed movements and drops the rest", () => {
  const s = checkStatement({
    is_statement: true, bank: " Banco do Brasil ", card_bill: false,
    movements: [
      { day: "2026-12-01", amount_cents: 15000, description: "PIX RECEBIDO  MARIA" },
      { day: "2026-12-02", amount_cents: -4290, description: "COMPRA ATACADAO" },
      { day: "2026-02-30", amount_cents: -100, description: "data impossível" },
      { day: "2026-12-20", amount_cents: -100, description: "no futuro" },
      { day: "2026-12-03", amount_cents: 0, description: "zero" },
      { day: "2026-12-03", amount_cents: 12.5, description: "não é centavo" },
      { day: "2026-12-03", amount_cents: -100, description: "   " },
    ],
  }, TODAY);
  assertEquals(s.bank, "Banco do Brasil");
  assertEquals(s.movements.map((m) => [m.day, m.amount_cents, m.memo]), [
    ["2026-12-01", 15000, "PIX RECEBIDO MARIA"], ["2026-12-02", -4290, "COMPRA ATACADAO"],
  ]);
  assertEquals([s.from, s.to], ["2026-12-01", "2026-12-02"]);
});

Deno.test("refuses what is not a statement, or one with nothing usable", () => {
  assertThrows(() => checkStatement({ is_statement: false, bank: null, card_bill: false, movements: [] }, TODAY), Error, "not_a_statement");
  assertThrows(() => checkStatement(null, TODAY), Error, "not_a_statement");
  assertThrows(() => checkStatement({ is_statement: true, bank: null, card_bill: false, movements: [{ day: "x" }] }, TODAY), Error, "no_movements");
});
