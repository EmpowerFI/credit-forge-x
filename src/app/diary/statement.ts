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
  /** Set when the file itself says how it was paid (a credit card bill). */
  method?: PaymentMethod;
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
  /**
   * What she makes of it: the business's (a sale or an expense), personal (an
   * expense becomes Gasto pessoal, category withdrawal, so she sees what left
   * the business; a personal income is not recorded), or not recorded at all.
   */
  use: "business" | "personal" | "skip";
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

// ------------------------------------------------------------------ CSV

/**
 * A CSV statement. Each bank writes its own, so the columns are found by
 * their names rather than by bank: a date, then either one signed amount, an
 * unsigned amount with a credit/debit column, or a credit and a debit column;
 * the description is optional. The separator, the date form and the decimal
 * mark are read from the file. A few banks are named by their header.
 */
export function parseCsv(text: string): Statement {
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((r) => r.trim() !== "");
  const sep = [";", ",", "\t"]
    .map((c) => ({ c, n: rows.slice(0, 20).reduce((t, r) => t + splitRow(r, c).length - 1, 0) }))
    .sort((a, b) => b.n - a.n)[0].c;
  // The header is the first row, among the first fifteen, that names a date and an amount.
  let at = -1;
  let cols: Columns | null = null;
  for (let i = 0; i < Math.min(rows.length, 15) && !cols; i++) {
    cols = columns(splitRow(rows[i], sep));
    at = i;
  }
  if (!cols) throw new StatementError("csv_columns");
  const header = splitRow(rows[at], sep).map(fold).join("|");
  const card = header === "date|title|amount"; // Nubank's credit card bill: purchases are positive.
  const movements: Movement[] = [];
  rows.slice(at + 1).forEach((r, i) => {
    const f = splitRow(r, sep);
    const day = csvDay(f[cols.date] ?? "");
    if (!day) return;
    const memo = cols.memo.map((c) => (f[c] ?? "").trim()).filter(Boolean).join(" · ");
    if (/^s ?a ?l ?d ?o\b|saldo (do dia|anterior|final|em conta)/.test(fold(memo))) return;
    let cents: number | null;
    if (cols.amount != null) {
      cents = csvCents(f[cols.amount] ?? "");
      if (cents !== null && cols.type != null) {
        const t = fold(f[cols.type] ?? "");
        if (/^(d|deb|debito|saida|s)$/.test(t)) cents = -Math.abs(cents);
        else if (/^(c|cred|credito|entrada|e)$/.test(t)) cents = Math.abs(cents);
      }
    } else {
      const inn = csvCents(f[cols.credit!] ?? "");
      const out = csvCents(f[cols.debit!] ?? "");
      cents = inn ? Math.abs(inn) : out ? -Math.abs(out) : null;
    }
    if (cents === null || cents === 0) return;
    if (card) {
      if (/pagamento recebido|pagamento (da )?fatura/.test(fold(memo))) return;
      movements.push({ id: `csv:${i}`, day, amount_cents: -cents, memo, method: "credit_card" });
    } else {
      movements.push({ id: `csv:${i}`, day, amount_cents: cents, memo });
    }
  });
  if (movements.length === 0) throw new StatementError("no_movements");
  const days = movements.map((m) => m.day).sort();
  return { bank: csvBank(header), from: days[0], to: days[days.length - 1], movements };
}

interface Columns { date: number; amount?: number; type?: number; credit?: number; debit?: number; memo: number[] }

function columns(cells: string[]): Columns | null {
  const names = cells.map((c) => fold(c).trim());
  const find = (re: RegExp, not?: RegExp) => {
    const i = names.findIndex((n) => re.test(n) && !(not && not.test(n)));
    return i < 0 ? undefined : i;
  };
  const date = find(/^(data|date|dt\b|release_date|dia\b)/, /vencimento|saldo/);
  if (date === undefined) return null;
  const amount = find(/^(valor|amount|quantia|montante|transaction_net_amount)/, /saldo|balance/);
  const credit = find(/^(credito|entrada|creditos|entradas)( \(r\$\))?$/);
  const debit = find(/^(debito|saida|debitos|saidas)( \(r\$\))?$/);
  if (amount === undefined && (credit === undefined || debit === undefined)) return null;
  const type = find(/^(tipo|natureza|d\/c|c\/d|tipo de lancamento)$/);
  const memo = names
    .map((n, i) => (/descri|histori|lancamento|title|titulo|identifica|detalhe|memo|transaction_type|estabelecimento|favorecido/.test(n)
      && i !== date && !/^(data|date)/.test(n) ? i : -1))
    .filter((i) => i >= 0 && !/^identificador$/.test(names[i]));
  return { date, amount, type, credit, debit, memo };
}

/** One row, with quoted fields ("a;b" and "" for a quote). */
function splitRow(row: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (quoted) {
      if (ch === '"' && row[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** "01/12/2026", "01/12/26", "01-12-2026" or "2026-12-01", with or without a time. */
function csvDay(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/);
  if (!m) return null;
  const [d, mo] = [Number(m[1]), Number(m[2])];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * An amount as a bank writes it: "-1.234,56", "R$ -50,00", "-R$ 50,00",
 * "1,234.56", "-50.00", "(50,00)", "50,00 D" or "50,00-". Of a comma and a
 * point, the last one is the decimal mark; a lone point before three digits
 * is a thousands separator.
 */
export function csvCents(raw: string): number | null {
  let s = raw.trim().replace(/R\$|\s/gi, "");
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/[dD]$/.test(s)) { neg = true; s = s.slice(0, -1); } else if (/[cC]$/.test(s)) s = s.slice(0, -1);
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  if (/^[+-]/.test(s)) { neg = neg || s[0] === "-"; s = s.slice(1); }
  const comma = s.lastIndexOf(",");
  const point = s.lastIndexOf(".");
  if (comma > point) s = s.replace(/\./g, "").replace(",", ".");
  else if (point > comma && comma >= 0) s = s.replace(/,/g, "");
  else if (comma < 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return neg ? -cents : cents;
}

/** The banks whose CSV header we know. */
function csvBank(header: string): string | null {
  if (header === "data|valor|identificador|descricao" || header === "date|title|amount") return "Nubank";
  if (header.startsWith("data lancamento|historico|descricao|valor")) return "Inter";
  if (header.includes("release_date") && header.includes("transaction_net_amount")) return "Mercado Pago";
  return null;
}

// ------------------------------------------------------------------ PDF

/** A PDF starts with "%PDF". Its text is taken out on her phone (pdfText.ts); only masked lines go to statement-pdf. */
export const isPdf = (bytes: ArrayBuffer) => new TextDecoder("ascii").decode(bytes.slice(0, 1024)).includes("%PDF");

/** What statement-pdf answers. */
export interface PdfAnswer {
  bank: string | null;
  from: string;
  to: string;
  card_bill: boolean;
  movements: { id: string; day: string; amount_cents: number; memo: string }[];
}

/** The function's answer as a statement, like an OFX's: a card bill's purchases are credit card expenses. */
export function statementFromPdf(a: PdfAnswer): Statement {
  return {
    bank: a.bank,
    from: a.from,
    to: a.to,
    movements: a.movements.map((m) => (a.card_bill && m.amount_cents < 0 ? { ...m, method: "credit_card" as const } : { ...m })),
  };
}

/** One piece of a PDF page's text, where it sits: what pdf.js gives. */
export interface TextPiece { str: string; x: number; y: number; page: number }

/** The pieces as the lines a person reads: grouped by page and height, left to right. */
export function linesFromPieces(pieces: TextPiece[]): string[] {
  const rows: { page: number; y: number; parts: { x: number; str: string }[] }[] = [];
  for (const p of pieces) {
    if (!p.str.trim()) continue;
    const row = rows.find((r) => r.page === p.page && Math.abs(r.y - p.y) <= 3);
    if (row) row.parts.push({ x: p.x, str: p.str });
    else rows.push({ page: p.page, y: p.y, parts: [{ x: p.x, str: p.str }] });
  }
  rows.sort((a, b) => a.page - b.page || b.y - a.y);
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((q) => q.str.trim()).join(" ").replace(/\s+/g, " "));
}

export const HIDDEN = "[oculto]";
const MAX_TEXT_CHARS = 200_000;
const AMOUNT = /\d[.,]\d{2}(?!\d)/;
const DATE = /\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\s*(?:de\s+)?(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)/i;
const HEADING = /\b(?:fatura|extrato|cart[aã]o de cr[eé]dito|banco)\b/i;
const NAME_JOINERS = new Set(["da", "de", "do", "das", "dos", "del", "e"]);
const ACCENTS: Record<string, string> = { a: "aáàâãä", e: "eéèêë", i: "iíìîï", o: "oóòôõö", u: "uúùûü", c: "cç" };

/** Her name, word by word, matched with or without accents. */
function nameMatcher(name: string | null | undefined): RegExp | null {
  const words = fold(name ?? "").split(/[^a-z]+/).filter((w) => w.length >= 3 && !NAME_JOINERS.has(w));
  if (words.length === 0) return null;
  const alt = words.map((w) => [...w].map((ch) => (ACCENTS[ch] ? `[${ACCENTS[ch]}]` : ch)).join(""));
  return new RegExp(`(?<!\\p{L})(?:${alt.join("|")})(?!\\p{L})`, "giu");
}

/** Hides what identifies her or her account in one line. */
function maskLine(line: string, name: RegExp | null): string {
  let s = line
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, HIDDEN)
    .replace(/(?<![\d*])[\d*]{2}\.?[\d*]{3}\.?[\d*]{3}\/?[\d*]{4}-?[\d*]{2}(?![\d*])/g, HIDDEN)
    .replace(/(?<![\d*])[\d*]{3}\.[\d*]{3}\.[\d*]{3}-[\d*]{2}(?![\d*])/g, HIDDEN)
    .replace(/\b\d{5}-\d{3}\b/g, HIDDEN)
    .replace(/(\(?\b\d{2}\)?\s?)?\b9?\d{4}-\d{4}\b/g, HIDDEN)
    .replace(/\b(ag[eê]ncia|ag\.?|conta(?:\s+corrente)?|c\/c|cc)(\s*(?:n[º°o.]*)?\s*:?\s*)[\dxX][\dxX.\-/]*/gi, `$1$2${HIDDEN}`)
    // Any other run of five digits or more, unless it is a date: account and
    // card numbers, transaction codes. Amounts (",dd" or ".dd" at the end) are left alone.
    .replace(/(?<![\d.,/])\d[\d.\-/]{3,}\d(?![\d,])/g, (run) =>
      (run.replace(/\D/g, "").length < 5 || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$|^\d{4}-\d{2}-\d{2}$|^\d+\.\d{2}$/.test(run) ? run : HIDDEN));
  if (name) s = s.replace(name, HIDDEN);
  return s;
}

/**
 * What of a statement PDF's text may go to the AI: only the lines with a
 * date, an amount or the kind of document, each with her name, CPF/CNPJ,
 * agency and account, e-mail, phone, CEP and long numbers hidden. Her address
 * and the rest of the header have neither a date nor an amount and stay here.
 */
export function maskStatement(lines: string[], name: string | null | undefined): string {
  const matcher = nameMatcher(name);
  const kept = lines.filter((l) => AMOUNT.test(l) || DATE.test(l) || HEADING.test(l)).map((l) => maskLine(l, matcher));
  const text = kept.join("\n").slice(0, MAX_TEXT_CHARS);
  if (!AMOUNT.test(text)) throw new StatementError("pdf_no_text");
  return text;
}

// ------------------------------------------------------------------ either

/** Reads the file she picked: an OFX or a CSV, whatever its extension says. */
export function parseStatement(bytes: ArrayBuffer): { format: "ofx" | "csv"; statement: Statement } {
  const text = decodeOfx(bytes);
  if (/<OFX>|OFXHEADER/i.test(text)) return { format: "ofx", statement: parseOfx(text) };
  if (/^\s*%PDF/.test(text)) throw new StatementError("pdf_not_yet");
  return { format: "csv", statement: parseCsv(text) };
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
        payment_method: m.method ?? guessMethod(m.memo, kind),
        category: kind === "expense" ? guessCategory(m.memo) : undefined,
        use: duplicate || outOfRange ? "skip" as const : "business" as const,
        duplicate, outOfRange,
      };
    });
}

/** What she confirmed, one call per day: the lines, without any description. */
export function confirmedDays(list: Suggestion[]): { day: string; lines: Line[] }[] {
  const byDay = new Map<string, Line[]>();
  for (const s of list) {
    if (s.outOfRange || s.use === "skip") continue;
    if (s.use === "personal" && s.kind !== "expense") continue;
    const line: Line = { kind: s.kind, amount_cents: s.amount_cents, payment_method: s.payment_method };
    if (s.kind === "expense") line.category = s.use === "personal" ? "withdrawal" : s.category ?? "other";
    byDay.set(s.day, [...(byDay.get(s.day) ?? []), line]);
  }
  return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, lines]) => ({ day, lines }));
}
