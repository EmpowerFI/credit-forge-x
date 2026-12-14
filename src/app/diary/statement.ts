import type { Category, HistoryDay, Line, PaymentMethod } from "./diary";

// A bank statement, read in her browser (PLAN_DIARY_NEXT.md, feature 2). The
// file never leaves the phone: only the movements she confirms as her
// business's are sent, as ordinary lines, without their descriptions. A Pix
// description carries other people's names, so it is shown to her and never
// stored (LGPD minimisation).

/** One movement of the statement, as the bank wrote it. amount_cents is signed: money in is positive. */
export interface Movement {
  id: string;
  day: string;
  amount_cents: number;
  memo: string;
}

export interface Statement {
  bank: string | null;
  from: string;
  to: string;
  movements: Movement[];
}

/** A movement, as the diary suggests it: what she confirms or sets aside. */
export interface Suggestion {
  id: string;
  day: string;
  memo: string;
  amount_cents: number;
  kind: "sale" | "expense";
  payment_method: PaymentMethod;
  category?: Category;
  /** Hers to send: her business's. Personal movements stay on the phone. */
  business: boolean;
  /** A line already in the diary on that day, for that amount and direction. */
  duplicate: boolean;
  /** Before her business joined the diary, or a day to come: cannot be recorded. */
  outOfRange: boolean;
}

export class StatementError extends Error {}

// ------------------------------------------------------------------ OFX

/** The banks Brazilian OFX files name by their COMPE code. */
const BANKS: Record<string, string> = {
  "001": "Banco do Brasil", "033": "Santander", "077": "Inter", "104": "Caixa", "208": "BTG Pactual",
  "212": "Banco Original", "237": "Bradesco", "260": "Nubank", "290": "PagBank", "323": "Mercado Pago",
  "336": "C6 Bank", "341": "Itaú", "380": "PicPay", "403": "Cora", "748": "Sicredi", "756": "Sicoob",
};

/** OFX files are mostly Windows-1252 in Brazil; newer ones are UTF-8. The header says which. */
export function decodeOfx(bytes: ArrayBuffer): string {
  const head = new TextDecoder("ascii").decode(bytes.slice(0, 512));
  const latin = /CHARSET:\s*(1252|ISO-8859-1|8859-1)/i.test(head) || /encoding="(windows-1252|iso-8859-1)"/i.test(head);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  // A file that claims nothing but is not valid UTF-8 is read as Windows-1252.
  return latin || utf8.includes("�") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** An OFX amount: "-50.00", or "-50,00" from some Brazilian banks, or "1.234,56". */
export function ofxCents(raw: string): number | null {
  let s = raw.trim().replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** An OFX date, "20261201" or "20261201120000[-3:BRT]", as an ISO day. */
function ofxDay(raw: string | null): string | null {
  const m = raw?.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** A tag's value, in the SGML form (no closing tag) and the XML one. */
function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"));
  const v = m?.[1]?.trim();
  return v ? v : null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// One pass, so "&amp;lt;" comes back as "&lt;" and is not unescaped twice.
const unescape = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos);/gi, (_, e: string) => ENTITIES[e.toLowerCase()]);

export function parseOfx(text: string): Statement {
  if (!/<OFX>/i.test(text)) throw new StatementError("not_ofx");
  const blocks = text.split(/<STMTTRN>/i).slice(1)
    .map((b) => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0]);
  const movements: Movement[] = [];
  blocks.forEach((b, i) => {
    const day = ofxDay(tag(b, "DTPOSTED"));
    const cents = ofxCents(tag(b, "TRNAMT") ?? "");
    if (!day || cents === null || cents === 0) return;
    const memo = unescape([tag(b, "NAME"), tag(b, "MEMO")].filter(Boolean).join(" · ") || tag(b, "TRNTYPE") || "");
    movements.push({ id: `${tag(b, "FITID") ?? "line"}:${i}`, day, amount_cents: cents, memo });
  });
  if (movements.length === 0) throw new StatementError("no_movements");
  const days = movements.map((m) => m.day).sort();
  const code = tag(text, "BANKID")?.replace(/\D/g, "").padStart(3, "0").slice(-3);
  return {
    bank: tag(text, "ORG") ?? (code ? BANKS[code] ?? null : null),
    from: ofxDay(tag(text, "DTSTART")) ?? days[0],
    to: ofxDay(tag(text, "DTEND")) ?? days[days.length - 1],
    movements,
  };
}

// ------------------------------------------------------------------ guesses

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** What a description makes obvious about an expense's category. First match wins. */
const CATEGORY_HINTS: [RegExp, Category][] = [
  [/\bifood|rappi|99 ?food|aiqfome|uber ?eats|tarifa (de )?venda|mercado ?livre|shopee|elo7/, "app_fees"],
  [/emprestimo|financiamento|juros|parcela|fatura/, "debt"],
  [/tarifa|taxa|iof|anuidade|mensalidade (do )?pacote|cesta de servicos/, "fees"],
  [/aluguel|condominio|energia|\bluz\b|enel|cemig|copel|light|coelba|celpe|equatorial|sabesp|cedae|copasa|compesa|agua|internet|vivo|claro|\btim\b|\boi\b|telefon/, "rent_utilities"],
  [/\buber\b|\b99\b|99app|posto|combust|gasolina|ipiranga|shell|petrobras|estacionamento|pedagio|sem parar|onibus|metro/, "transport"],
  [/facebk|facebook|meta ?ads|instagram|google ?ads|tiktok ads|panfleto|grafica/, "marketing"],
  [/embalag|sacola|caixas? de papel/, "packaging"],
  [/atacad|assai|makro|fornecedor|distribuid|ceasa|mercado(?! ?(pago|livre))|supermerc|hortifruti|acougue|padaria/, "stock"],
  [/maquina|equipamento|ferramenta/, "equipment"],
  [/salario|diarista|ajudante|funcionari/, "staff"],
];

export function guessCategory(memo: string): Category {
  const m = fold(memo);
  return CATEGORY_HINTS.find(([re]) => re.test(m))?.[1] ?? "other";
}

/** Card acquirers: money in from them is a card sale. */
const ACQUIRER = /stone|cielo|getnet|\brede\b|sumup|pagseguro|pagbank|mercado ?pago|\bton\b|infinitepay|maquininha|safrapay|vero/;

export function guessMethod(memo: string, kind: "sale" | "expense"): PaymentMethod {
  const m = fold(memo);
  if (/\bpix\b/.test(m)) return "pix";
  if (/saque|dinheiro|deposito em especie/.test(m)) return "cash";
  if (kind === "sale" && ACQUIRER.test(m)) return /credito/.test(m) ? "credit_card" : "debit_card";
  if (/credito|cartao de credito/.test(m)) return "credit_card";
  if (/debito|compra (com )?cartao|cartao/.test(m)) return "debit_card";
  return "pix";
}

// ------------------------------------------------------------------ suggestions

/**
 * The statement's movements as suggestions. A movement matching a line
 * already in the diary (same day, amount and direction) is marked as a
 * duplicate and set aside, one line for one movement. A day before `since`
 * (her business joined the diary) or after `today` cannot be recorded.
 */
export function suggest(statement: Statement, history: HistoryDay[], since: string, today: string): Suggestion[] {
  const kept = new Map<string, number>();
  const key = (day: string, kind: string, cents: number) => `${day}|${kind}|${cents}`;
  for (const d of history) {
    for (const e of d.entries) {
      if (e.voided) continue;
      const k = key(d.day, e.kind, e.amount_cents);
      kept.set(k, (kept.get(k) ?? 0) + 1);
    }
  }
  return [...statement.movements]
    .sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? -1 : 1))
    .map((m) => {
      const kind = m.amount_cents > 0 ? "sale" as const : "expense" as const;
      const cents = Math.abs(m.amount_cents);
      const k = key(m.day, kind, cents);
      const duplicate = (kept.get(k) ?? 0) > 0;
      if (duplicate) kept.set(k, (kept.get(k) ?? 0) - 1);
      const outOfRange = m.day < since || m.day > today;
      return {
        id: m.id, day: m.day, memo: m.memo, amount_cents: cents, kind,
        payment_method: guessMethod(m.memo, kind),
        category: kind === "expense" ? guessCategory(m.memo) : undefined,
        business: !duplicate && !outOfRange,
        duplicate, outOfRange,
      };
    });
}

/** What she confirmed, one call per day: the lines, without any description. */
export function confirmedDays(list: Suggestion[]): { day: string; lines: Line[] }[] {
  const byDay = new Map<string, Line[]>();
  for (const s of list) {
    if (!s.business || s.outOfRange) continue;
    const line: Line = { kind: s.kind, amount_cents: s.amount_cents, payment_method: s.payment_method };
    if (s.kind === "expense") line.category = s.category ?? "other";
    byDay.set(s.day, [...(byDay.get(s.day) ?? []), line]);
  }
  return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, lines]) => ({ day, lines }));
}
