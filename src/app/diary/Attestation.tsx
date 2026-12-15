import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { BusinessSwitcher } from "./business";
import { businessLabel, useBusiness } from "./businessState";
import { type Attestation as Data, brl, categoryLabel, diary, diaryErrorText, methodLabel } from "./diary";

/**
 * Her Atestado de engajamento, under Minha conta (founder, 14/12/2026): a page
 * of a passport that fills as she keeps her diary. Issued at sixty days,
 * complete at ninety. It attests that she kept the diary, never that she is
 * ready for credit: there is no financial model yet.
 */
export default function Attestation({ name }: { name: string | null }) {
  const { all, current } = useBusiness();
  const q = useQuery({ queryKey: ["diary", "attestation", current?.id ?? "first"], queryFn: diary.attestation });

  return (
    <div className="space-y-4">
      {all.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{tr({ en: "Business on the attestation:", pt: "Negócio no atestado:" })}</p>
          <BusinessSwitcher />
        </div>
      )}
      {q.data ? <Page a={q.data} name={name} />
        : q.isError ? <p role="alert" className="text-sm text-destructive">{diaryErrorText(q.error)}</p>
        : <Skeleton className="h-[32rem] w-full rounded-xl" />}
      <p className="text-xs text-muted-foreground">
        {tr({
          en: "This attestation shows that you kept your diary. It is not a credit analysis and does not promise a loan. The figures are the ones you wrote down.",
          pt: "Este atestado mostra que você manteve o seu diário. Não é análise de crédito e não promete empréstimo. Os números são os que você anotou.",
        })}
      </p>
    </div>
  );
}

const date = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

const month = (period: string) => {
  const s = new Date(`${period}-01T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "short", year: "2-digit", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1).replace(".", "");
};

/** A passport field: a small-caps label over its value. */
function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <p className="label-ui text-[0.625rem] text-muted-foreground">{label}</p>
      <div className="break-words font-medium">{children}</div>
    </div>
  );
}

function Page({ a, name }: { a: Data; name: string | null }) {
  const issued = a.status !== "building";
  const left = Math.max(0, a.issue_days - a.days_kept);
  // Whole months only: the month her diary began counts only if it began on the 1st.
  const done = a.months.filter((m) => m.complete && m.days_kept > 0 && (m.period !== a.since.slice(0, 7) || a.since.endsWith("-01")));
  const first = done[0];
  const last = done[done.length - 1];
  const change = first && last && first !== last && first.sales_cents > 0
    ? Math.round(((last.sales_cents - first.sales_cents) / first.sales_cents) * 100) : null;
  const shown = a.months.filter((m) => m.days_kept > 0 || m.sales_cents > 0 || m.expenses_cents > 0);

  return (
    <article aria-label={tr({ en: "Engagement attestation", pt: "Atestado de engajamento" })}
      className="relative overflow-hidden rounded-xl border border-[hsl(var(--gold)/0.5)] bg-[hsl(40_45%_96%)] text-foreground shadow-sm"
      style={{
        backgroundImage:
          "repeating-radial-gradient(circle at 50% -20%, hsl(var(--gold) / 0.07) 0 1px, transparent 1px 9px)," +
          "repeating-linear-gradient(135deg, hsl(var(--primary) / 0.025) 0 1px, transparent 1px 7px)",
      }}>
      <header className="flex items-start justify-between gap-3 bg-primary px-4 py-3 text-primary-foreground">
        <div>
          <p className="label-ui text-[0.625rem] text-[hsl(var(--gold))]">EmpowerFI</p>
          <h2 className="font-heading text-xl font-semibold leading-tight">{tr({ en: "Engagement attestation", pt: "Atestado de engajamento" })}</h2>
        </div>
        <p className="shrink-0 pt-1 font-mono text-[0.625rem] tracking-widest opacity-80">{tr({ en: "PAGE", pt: "FOLHA" })} 01</p>
      </header>

      <div className="space-y-5 p-4">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={tr({ en: "Holder", pt: "Titular" })} className="col-span-2">{name || "—"}</Field>
          <Field label={tr({ en: "Business", pt: "Negócio" })} className="col-span-2">
            {a.business ? businessLabel({ name: a.business.name, sector: a.business.sector }) : "—"}
            {a.business?.city && <span className="text-muted-foreground"> · {a.business.city}{a.business.state ? `/${a.business.state}` : ""}</span>}
          </Field>
          <Field label={tr({ en: "Diary since", pt: "Diário desde" })}>{date(a.since)}</Field>
          <Field label={tr({ en: "Status", pt: "Situação" })}>
            {a.status === "complete" ? tr({ en: "Complete", pt: "Completo" })
              : a.status === "issued" ? tr({ en: "Issued", pt: "Emitido" })
              : tr({ en: "Being built", pt: "Em construção" })}
          </Field>
        </div>

        <Days a={a} />

        <div className="flex items-center gap-4">
          <Stamp a={a} />
          <p className="text-sm">
            {a.status === "complete"
              ? tr({ en: `Three months of diary, completed on ${date(a.completed_on!)}.`, pt: `Três meses de diário, completados em ${date(a.completed_on!)}.` })
              : issued
                ? tr({ en: `Issued on ${date(a.issued_on!)}. At ${a.complete_days} days it gets the three-month stamp.`,
                       pt: `Emitido em ${date(a.issued_on!)}. Aos ${a.complete_days} dias ele ganha o selo de três meses.` })
                : left === 1
                  ? tr({ en: "1 more day of diary and your attestation is issued.", pt: "Falta 1 dia de diário para o seu atestado ser emitido." })
                  : tr({ en: `${left} more days of diary and your attestation is issued.`, pt: `Faltam ${left} dias de diário para o seu atestado ser emitido.` })}
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="label-ui text-[0.6875rem] text-[hsl(var(--accent))]">{tr({ en: "Your business over the period", pt: "Evolução do negócio no período" })}</h3>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tr({ en: "No sales or expenses written down yet.", pt: "Ainda não há vendas nem gastos anotados." })}</p>
          ) : (
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-left text-[0.6875rem] text-muted-foreground">
                  <th scope="col" className="py-1 font-medium">{tr({ en: "Month", pt: "Mês" })}</th>
                  <th scope="col" className="py-1 text-right font-medium">{tr({ en: "Sales", pt: "Vendas" })}</th>
                  <th scope="col" className="py-1 text-right font-medium">{tr({ en: "Expenses", pt: "Gastos" })}</th>
                  <th scope="col" className="py-1 text-right font-medium">{tr({ en: "Balance", pt: "Saldo" })}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--foreground)/0.1)]">
                {shown.map((m) => (
                  <tr key={m.period}>
                    <th scope="row" className="py-1.5 text-left font-medium">
                      {month(m.period)}{!m.complete && <span className="block text-[0.6875rem] font-normal text-muted-foreground">{tr({ en: "so far", pt: "até agora" })}</span>}
                    </th>
                    <td className="py-1.5 text-right text-[hsl(var(--sales))]">{brl(m.sales_cents)}</td>
                    <td className="py-1.5 text-right text-[hsl(var(--expense))]">{brl(m.expenses_cents)}</td>
                    <td className={`py-1.5 text-right font-semibold ${m.result_cents >= 0 ? "text-[hsl(var(--positive))]" : "text-destructive"}`}>{brl(m.result_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {change !== null && (
            <p className="text-sm">
              {tr({
                en: `From ${month(first.period)} to ${month(last.period)}, your sales ${change >= 0 ? "grew" : "fell"} ${Math.abs(change)}%.`,
                pt: `De ${month(first.period)} a ${month(last.period)}, suas vendas ${change >= 0 ? "cresceram" : "caíram"} ${Math.abs(change)}%.`,
              })}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {tr({ en: "Balance is sales minus expenses, not profit. What you took home is not an expense.", pt: "Saldo é vendas menos gastos, não é lucro. A retirada para casa não entra como gasto." })}
          </p>
        </section>

        <section className="grid grid-cols-1 gap-3 border-t border-[hsl(var(--gold)/0.4)] pt-4 sm:grid-cols-3">
          <Field label={tr({ en: "Clients pay most by", pt: "As clientes mais pagam com" })}>
            {a.payment ? (
              <>
                {methodLabel(a.payment.method)}
                <span className="block text-xs font-normal text-muted-foreground">
                  {tr({ en: `${a.payment.lines} of ${a.payment.total_lines} sales`, pt: `${a.payment.lines} de ${a.payment.total_lines} vendas` })}
                </span>
              </>
            ) : "—"}
          </Field>
          <Field label={tr({ en: "Biggest fixed expense", pt: "Maior gasto fixo" })}>
            {a.biggest_fixed ? (
              <>{categoryLabel(a.biggest_fixed.category)}<span className="block text-xs font-normal text-muted-foreground tabular-nums">{brl(a.biggest_fixed.cents)}</span></>
            ) : "—"}
          </Field>
          <Field label={tr({ en: "Biggest variable expense", pt: "Maior gasto variável" })}>
            {a.biggest_variable ? (
              <>{categoryLabel(a.biggest_variable.category)}<span className="block text-xs font-normal text-muted-foreground tabular-nums">{brl(a.biggest_variable.cents)}</span></>
            ) : "—"}
          </Field>
        </section>
      </div>

      {/* The machine-readable strip of a passport page: decoration only. */}
      <div aria-hidden="true" className="select-none overflow-hidden whitespace-nowrap border-t border-[hsl(var(--gold)/0.4)] px-4 py-2 font-mono text-[0.625rem] leading-relaxed tracking-[0.18em] text-muted-foreground/70">
        <p>{`ATESTADO<<ENGAJAMENTO<<EMPOWERFI${"<".repeat(20)}`}</p>
        <p>{`${String(a.days_kept).padStart(3, "0")}DIAS<<${a.since.replace(/-/g, "")}<<${a.to.replace(/-/g, "")}${"<".repeat(20)}`}</p>
      </div>
    </article>
  );
}

/** Her days against the two marks: sixty issues it, ninety completes it. */
function Days({ a }: { a: Data }) {
  const pct = (n: number) => `${Math.min(100, (n / a.complete_days) * 100)}%`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="label-ui text-[0.625rem] text-muted-foreground">{tr({ en: "Days of engagement", pt: "Dias de engajamento" })}</p>
        <p className="font-heading text-3xl font-semibold tabular-nums leading-none">{a.days_kept}</p>
      </div>
      <div className="relative h-2 rounded-full bg-[hsl(var(--foreground)/0.1)]"
        role="progressbar" aria-valuemin={0} aria-valuemax={a.complete_days} aria-valuenow={Math.min(a.days_kept, a.complete_days)}
        aria-label={tr({ en: "Days of engagement", pt: "Dias de engajamento" })}>
        <div className="h-full rounded-full bg-[hsl(var(--gold))]" style={{ width: pct(a.days_kept) }} />
        <span className="absolute top-1/2 h-3.5 w-0.5 -translate-y-1/2 bg-primary" style={{ left: pct(a.issue_days) }} />
      </div>
      <div className="relative h-4 text-[0.6875rem] text-muted-foreground">
        <span className="absolute -translate-x-1/2" style={{ left: pct(a.issue_days) }}>{a.issue_days}</span>
        <span className="absolute right-0">{a.complete_days}</span>
      </div>
    </div>
  );
}

/** The stamp: dashed and empty while it is being built, inked once issued, gold at three months. */
function Stamp({ a }: { a: Data }) {
  const base = "flex h-20 w-20 shrink-0 -rotate-12 flex-col items-center justify-center rounded-full border-[3px] text-center font-ui uppercase leading-tight";
  if (a.status === "building") {
    return (
      <div className={`${base} border-dashed border-[hsl(var(--foreground)/0.25)] text-[hsl(var(--foreground)/0.35)]`} aria-hidden="true">
        <span className="text-[0.625rem] tracking-widest">{a.issue_days}</span>
        <span className="text-[0.5625rem] tracking-wider">{tr({ en: "days", pt: "dias" })}</span>
      </div>
    );
  }
  const complete = a.status === "complete";
  return (
    <div className={`${base} ${complete ? "border-[hsl(var(--accent))] text-[hsl(var(--accent))]" : "border-primary/80 text-primary/80"}`}
      role="img" aria-label={complete ? tr({ en: "Three-month stamp", pt: "Selo de três meses" }) : tr({ en: "Issued stamp", pt: "Carimbo de emitido" })}>
      <span className="text-[0.5625rem] tracking-widest">{complete ? tr({ en: "3 months", pt: "3 meses" }) : tr({ en: "Issued", pt: "Emitido" })}</span>
      <span className="font-heading text-lg font-bold normal-case">{complete ? a.complete_days : a.issue_days}</span>
      <span className="text-[0.5625rem] tracking-wider">{tr({ en: "days", pt: "dias" })}</span>
    </div>
  );
}
