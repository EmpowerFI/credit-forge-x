import { getLocale, tr } from "../i18n";
import { categoryLabel, methodLabel, type MonthExport } from "./diary";

/**
 * Her month as a .csv (PLAN_DIARY_NEXT.md, feature 4). It is built in the
 * browser from diary_month_export, the server's gate.
 *
 * In Portuguese, the file is what a Brazilian Excel opens with a double click,
 * with no import wizard: a UTF-8 BOM (or the accents break), ";" between
 * fields, a decimal comma and no thousands separator (so each amount is a
 * number the spreadsheet can add), and dd/mm/aaaa dates. In English it is the
 * plain form: "," between fields, a decimal point and ISO dates. Google Sheets
 * and Numbers read both.
 */
export function monthCsv(x: MonthExport): string {
  if (x.status !== "ok" || !x.lines || !x.summary) throw new Error("month_not_exportable");
  const pt = getLocale() === "pt";
  const sep = pt ? ";" : ",";
  const money = (cents: number) => {
    const v = (cents / 100).toFixed(2);
    return pt ? v.replace(".", ",") : v;
  };
  const date = (iso: string) => (pt ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);
  const row = (cells: (string | number | null | undefined)[]) => cells.map((c) => cell(c, sep)).join(sep);

  const written = tr({ en: "Written", pt: "Anotada" });
  const statement = tr({ en: "Bank statement", pt: "Extrato" });
  const lines: { day: string; cells: (string | number | null)[] }[] = x.lines.map((l) => ({
    day: l.day,
    cells: [
      date(l.day),
      l.kind === "sale" ? tr({ en: "Sale", pt: "Venda" }) : tr({ en: "Expense", pt: "Gasto" }),
      l.category ? categoryLabel(l.category) : "",
      methodLabel(l.payment_method),
      money(l.amount_cents),
      l.installments,
      l.due_on ? date(l.due_on) : "",
      l.sessions ?? "",
      l.from_statement ? statement : written,
    ],
  }));
  for (const day of x.quiet_days ?? []) {
    lines.push({ day, cells: [date(day), tr({ en: "No activity", pt: "Sem movimento" }), "", "", "", "", "", "", written] });
  }
  // Stable: a day's lines keep the order she wrote them in, and a quiet day sorts on its own date.
  lines.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

  const s = x.summary;
  const summary: [string, string | number][] = [
    [tr({ en: "Sales received", pt: "Vendas recebidas" }), money(s.sales_cents)],
    [tr({ en: "Business expenses", pt: "Gastos do negócio" }), money(s.expenses_cents)],
    [tr({ en: "Business result (before your owner's pay)", pt: "Resultado do negócio (antes do seu pró-labore)" }), money(s.result_cents)],
  ];
  if (s.salary_cents != null) summary.push([tr({ en: "Your monthly owner's pay", pt: "Seu pró-labore mensal" }), money(s.salary_cents)]);
  if (s.profit_cents != null) summary.push([tr({ en: "Left after your owner's pay", pt: "O que sobrou depois do seu pró-labore" }), money(s.profit_cents)]);
  summary.push(
    [tr({ en: "Personal spending", pt: "Gasto pessoal" }), money(s.taken_home_cents)],
    [tr({ en: "Still to receive, in later months", pt: "A receber nos próximos meses" }), money(s.receivable_cents)],
    [tr({ en: "Still to pay, in later months", pt: "A pagar nos próximos meses" }), money(s.payable_cents)],
    [tr({ en: "Days recorded", pt: "Dias anotados" }), x.recorded],
  );

  const out = [
    row([tr({ en: `EmpowerFI diary · ${x.period}`, pt: `Diário EmpowerFI · ${x.period}` })]),
    "",
    row([
      tr({ en: "Date", pt: "Data" }),
      tr({ en: "Type", pt: "Tipo" }),
      tr({ en: "Category", pt: "Categoria" }),
      tr({ en: "Payment", pt: "Forma de pagamento" }),
      tr({ en: "Amount (R$)", pt: "Valor (R$)" }),
      tr({ en: "Instalments", pt: "Parcelas" }),
      tr({ en: "First due date", pt: "1º vencimento" }),
      tr({ en: "Sessions", pt: "Sessões" }),
      tr({ en: "Source", pt: "Origem" }),
    ]),
    ...lines.map((l) => row(l.cells)),
    "",
    row([tr({ en: "Month summary (money that came in and went out this month)", pt: "Resumo do mês (dinheiro que entrou e saiu no mês)" })]),
    row([tr({
      en: "A sale or purchase in instalments counts in the month each instalment falls due, so it may differ from the sum of the lines above.",
      pt: "Uma venda ou compra parcelada conta no mês em que cada parcela vence, por isso o resumo pode ser diferente da soma das linhas acima.",
    })]),
    ...summary.map(([k, v]) => row([k, v])),
  ];
  return "\uFEFF" + out.join("\r\n") + "\r\n";
}

/** One field: quoted when it holds the separator, a quote or a line break. */
function cell(value: string | number | null | undefined, sep: string): string {
  const s = value == null ? "" : String(value);
  return s.includes(sep) || s.includes('"') || s.includes("\n") || s.includes("\r") ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The file's name; with more than one business, the business's name goes in it too. */
export const monthCsvName = (period: string, business?: string) => {
  const slug = (business ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return slug ? `empowerfi-diario-${slug}-${period}.csv` : `empowerfi-diario-${period}.csv`;
};

/** Saves the file on her phone or computer. */
export function downloadCsv(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
