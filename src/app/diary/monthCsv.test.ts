import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import type { MonthExport, MonthStatement, PeriodExport } from "./diary";
import { monthCsv, monthCsvName, periodCsv, periodCsvName } from "./monthCsv";

const summary = {
  period: "2026-11", first_day: "2026-11-01", last_day: "2026-11-30", to: "2026-11-30", complete: true, days_kept: 3,
  sales_cents: 123456, sales_by_method: {}, expenses_by_category: [], expenses_cents: 2000, result_cents: 121456,
  salary_cents: null, profit_cents: null, taken_home_cents: 0, receivable_cents: 5000, payable_cents: 0,
  sold_on_terms: null, bought_on_terms: null, months: ["2026-11"],
} satisfies MonthStatement;

const ok: MonthExport = {
  period: "2026-11", first_day: "2026-11-01", last_day: "2026-11-30", status: "ok",
  days: 30, recorded: 3, closed: 8, missing: 4, worst_week_missing: 1, weeks_short: 0,
  lines: [
    { day: "2026-11-03", kind: "sale", category: null, payment_method: "pix", amount_cents: 123456, installments: 1, due_on: null, sessions: null },
    { day: "2026-11-05", kind: "expense", category: "packaging", payment_method: "credit_card", amount_cents: 2000, installments: 3, due_on: "2026-12-05", sessions: null, from_statement: true },
  ],
  quiet_days: ["2026-11-04"],
  summary,
};

const rows = (csv: string) => csv.replace(/^\uFEFF/, "").split("\r\n");

afterEach(() => setCurrentLocale("en"));

describe("monthCsv", () => {
  it("opens in a Brazilian Excel: BOM, semicolons, decimal comma, dd/mm/aaaa", () => {
    setCurrentLocale("pt");
    const csv = monthCsv(ok);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const r = rows(csv);
    expect(r[2]).toBe("Data;Tipo;Categoria;Forma de pagamento;Valor (R$);Parcelas;1º vencimento;Sessões;Origem");
    expect(r[3]).toBe("03/11/2026;Venda;;Pix;1234,56;1;;;Anotada");
    expect(r[5]).toBe("05/11/2026;Gasto;Embalagem;Cartão de crédito;20,00;3;05/12/2026;;Extrato");
  });

  it("puts a quiet day in its place among the lines", () => {
    setCurrentLocale("pt");
    expect(rows(monthCsv(ok))[4]).toBe("04/11/2026;Sem movimento;;;;;;;Anotada");
  });

  it("ends with the month's summary, without the salary lines when she set none", () => {
    setCurrentLocale("pt");
    const r = rows(monthCsv(ok));
    expect(r).toContain("Vendas recebidas;1234,56");
    expect(r).toContain("A receber nos próximos meses;50,00");
    expect(r).toContain("Dias anotados;3");
    expect(r.some((x) => x.startsWith("Seu pró-labore"))).toBe(false);
  });

  it("adds her salary and what was left when she set one", () => {
    setCurrentLocale("pt");
    const r = rows(monthCsv({ ...ok, summary: { ...summary, salary_cents: 100000, profit_cents: 21456 } }));
    expect(r).toContain("Seu pró-labore mensal;1000,00");
    expect(r).toContain("O que sobrou depois do seu pró-labore;214,56");
  });

  it("quotes a field that holds the separator", () => {
    setCurrentLocale("en");
    const r = rows(monthCsv(ok));
    expect(r[2]).toBe("Date,Type,Category,Payment,Amount (R$),Instalments,First due date,Sessions,Source");
    expect(r[3]).toBe("2026-11-03,Sale,,Pix,1234.56,1,,,Written");
    expect(r.find((x) => x.startsWith('"A sale or purchase'))).toBeDefined();
  });

  it("refuses a month the server did not open", () => {
    expect(() => monthCsv({ ...ok, status: "not_kept", lines: undefined, summary: undefined })).toThrow("month_not_exportable");
  });

  it("names the file after the month, and the business when there is more than one", () => {
    expect(monthCsvName("2026-11")).toBe("empowerfi-diario-2026-11.csv");
    expect(monthCsvName("2026-11", "Bolos da Cá & Filhas")).toBe("empowerfi-diario-bolos-da-ca-filhas-2026-11.csv");
  });
});

describe("periodCsv (Premium)", () => {
  const { lines, quiet_days, summary: _s, ...nov } = ok;
  const period: PeriodExport = {
    from: "2026-11", to: "2026-12",
    months: [
      { ...nov, summary },
      { ...nov, period: "2026-12", status: "not_ended", recorded: 2, summary: { ...summary, period: "2026-12", sales_cents: 1000, expenses_cents: 0, result_cents: 1000 } },
    ],
    lines: lines!, quiet_days: quiet_days!,
  };

  it("has every line, then one row per month marked registered or in progress", () => {
    setCurrentLocale("pt");
    const r = rows(periodCsv(period));
    expect(r[0]).toBe("Diário EmpowerFI · 2026-11 a 2026-12");
    expect(r[3]).toBe("03/11/2026;Venda;;Pix;1234,56;1;;;Anotada");
    expect(r[4]).toBe("04/11/2026;Sem movimento;;;;;;;Anotada");
    expect(r).toContain("2026-11;Registrado;3;1234,56;20,00;1214,56;0,00;50,00;0,00");
    expect(r).toContain("2026-12;Em andamento;2;10,00;0,00;10,00;0,00;50,00;0,00");
  });

  it("is named after its months", () => {
    expect(periodCsvName("2026-01", "2026-12")).toBe("empowerfi-diario-2026-01-a-2026-12.csv");
    expect(periodCsvName("2026-05", "2026-05", "Bia Bolos")).toBe("empowerfi-diario-bia-bolos-2026-05.csv");
  });
});
