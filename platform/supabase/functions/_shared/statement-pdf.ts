// statement-pdf — the model reads a bank statement PDF into movements
// (PLAN_DIARY_NEXT.md, feature 2, D6).
//
// A PDF cannot be read in the browser the way an OFX or a CSV is, so this is
// the one path where the statement leaves her phone. What keeps that honest:
//
//   * Only with the AI on (entrepreneurs.ai_reading), and only after she has
//     confirmed, for this file, that it goes to the AI to be read.
//   * Nothing is stored: not the file, not the movements. They go back to her
//     browser, where she confirms them exactly as she does an OFX's, and only
//     what she confirms becomes a line, without a description.
//   * The model is asked for the movements and nothing else, and its answer is
//     checked here line by line: a malformed movement is dropped, never fixed.
//
// Secrets: ANTHROPIC_API_KEY (without it, PDF reading is unavailable);
// optional ANTHROPIC_MODEL, the same model the readings use.

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
const MAX_MOVEMENTS = 1000;

export const STATEMENT_TOOL = {
  name: "record_statement",
  description: "Registra os movimentos lidos de um extrato bancário.",
  input_schema: {
    type: "object",
    properties: {
      is_statement: { type: "boolean", description: "false se o documento não for um extrato de conta ou fatura de cartão." },
      bank: { type: ["string", "null"], description: "O nome do banco, como aparece no extrato, ou null." },
      card_bill: { type: "boolean", description: "true se for fatura de cartão de crédito." },
      movements: {
        type: "array",
        description: "Todos os lançamentos, na ordem do extrato. Sem saldos, totais ou linhas de resumo.",
        items: {
          type: "object",
          properties: {
            day: { type: "string", description: "A data do lançamento, AAAA-MM-DD." },
            amount_cents: {
              type: "integer",
              description: "O valor em centavos. Positivo para dinheiro que entrou; negativo para o que saiu (numa fatura, compras são negativas e o pagamento da fatura fica de fora).",
            },
            description: { type: "string", description: "A descrição do lançamento, como está no extrato." },
          },
          required: ["day", "amount_cents", "description"],
          additionalProperties: false,
        },
      },
    },
    required: ["is_statement", "bank", "card_bill", "movements"],
    additionalProperties: false,
  },
} as const;

const SYSTEM = [
  "Você lê extratos bancários e faturas de cartão brasileiros e copia os lançamentos, sem interpretar.",
  "Copie cada lançamento uma vez, com a data, o valor e a descrição como estão no documento.",
  "Não inclua saldos (saldo do dia, saldo anterior, saldo final), totais, limites, juros projetados nem linhas de resumo.",
  "Se uma data não traz o ano, use o ano do período do extrato.",
  "Se o documento não for um extrato ou uma fatura, responda com is_statement false e nenhum movimento.",
  "Responda sempre chamando a ferramenta record_statement.",
].join("\n");

/** The request: the PDF as a document block, and the tool the answer must come through. */
export function statementPdfRequest(apiKey: string, model: string, pdfBase64: string): { url: string; init: RequestInit } {
  return {
    url: "https://api.anthropic.com/v1/messages",
    init: {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        output_config: { effort: "low" },
        system: SYSTEM,
        tools: [STATEMENT_TOOL],
        tool_choice: { type: "tool", name: STATEMENT_TOOL.name },
        messages: [{
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBase64 } },
            { type: "text", text: "Copie os lançamentos deste extrato." },
          ],
        }],
      }),
    },
  };
}

export interface PdfMovement { id: string; day: string; amount_cents: number; memo: string }
export interface PdfStatement { bank: string | null; from: string; to: string; card_bill: boolean; movements: PdfMovement[] }

const isDay = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/**
 * The model's answer, checked. A movement with a bad date, a zero or
 * implausible amount, or no description is dropped. Throws "not_a_statement"
 * when the model says the file is not one, "no_movements" when nothing is left.
 */
export function checkStatement(input: unknown, today: string): PdfStatement {
  const x = input as { is_statement?: unknown; bank?: unknown; card_bill?: unknown; movements?: unknown };
  if (!x || x.is_statement !== true) throw new Error("not_a_statement");
  const raw = Array.isArray(x.movements) ? x.movements.slice(0, MAX_MOVEMENTS) : [];
  const movements: PdfMovement[] = [];
  raw.forEach((m, i) => {
    const r = m as { day?: unknown; amount_cents?: unknown; description?: unknown };
    if (!isDay(r.day) || r.day > today || r.day < "2000-01-01") return;
    if (typeof r.amount_cents !== "number" || !Number.isInteger(r.amount_cents)) return;
    if (r.amount_cents === 0 || Math.abs(r.amount_cents) > 100_000_000_00) return;
    const memo = typeof r.description === "string" ? r.description.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    if (!memo) return;
    movements.push({ id: `pdf:${i}`, day: r.day, amount_cents: r.amount_cents, memo });
  });
  if (movements.length === 0) throw new Error("no_movements");
  const days = movements.map((m) => m.day).sort();
  const bank = typeof x.bank === "string" && x.bank.trim() ? x.bank.trim().slice(0, 60) : null;
  return { bank, from: days[0], to: days[days.length - 1], card_bill: x.card_bill === true, movements };
}
