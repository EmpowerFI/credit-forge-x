import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { checkStatement, scrub, STATEMENT_TOOL, statementTextRequest } from "./statement-pdf.ts";

const TODAY = "2026-12-14";

Deno.test("the request sends the text, never a document, and forces the tool", () => {
  const { url, init } = statementTextRequest("k", "claude-haiku-5-5", "01/12/2026 PIX RECEBIDO 180,00");
  assertEquals(url, "https://api.anthropic.com/v1/messages");
  const body = JSON.parse(String(init.body));
  assertEquals(body.tool_choice, { type: "tool", name: STATEMENT_TOOL.name });
  assertEquals(body.messages[0].content.length, 1);
  assertEquals(body.messages[0].content[0].type, "text");
  assertEquals(body.messages[0].content[0].text.includes("01/12/2026 PIX RECEBIDO 180,00"), true);
});

Deno.test("scrub hides e-mail, CPF, CNPJ, CEP and phone, and keeps dates and amounts", () => {
  assertEquals(
    scrub("CPF 123.456.789-01 / ***.456.789-** CNPJ 12.345.678/0001-90 ana@x.com.br CEP 01310-100 (11) 98765-4321"),
    "CPF [oculto] / [oculto] CNPJ [oculto] [oculto] CEP [oculto] [oculto]",
  );
  assertEquals(scrub("01/12/2026 PIX RECEBIDO 1.180,00 2026-12-02 -64,30"), "01/12/2026 PIX RECEBIDO 1.180,00 2026-12-02 -64,30");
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
