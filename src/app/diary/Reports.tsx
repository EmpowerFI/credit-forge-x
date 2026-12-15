import { type ReactNode, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { Bar, Card, Money, MoreLink } from "./ui";
import { AllReadings } from "./Reading";
import { downloadCsv, monthCsv, monthCsvName } from "./monthCsv";
import { BusinessSwitcher } from "./business";
import { businessLabel, useBusiness } from "./businessState";
import {
  brl, cachedToday, categoryLabel, diary, PROFILE_KEY, WEEKLY_TIP_PARKED, sessionsLabel, sessionsToDeliver, diaryErrorText, goalProgress, methodLabel, type MonthStatement, type OnTerms, PAYMENT_METHODS,
} from "./diary";

/**
 * Her reports: the month at a glance first, then, on a tap, the statement in
 * plain words -- what came in, what went out (variable, fixed, other) and
 * what was left before she takes her pay -- and her weekly readings. Her pay
 * is a goal the result moves towards, never a cost (design review, December
 * 2026). The month counts money as "Seu mês" does, so the two agree.
 */
export default function Reports() {
  const { all, current } = useBusiness();
  const [period, setPeriod] = useState<string | undefined>(undefined);
  const [detailed, setDetailed] = useState(false);
  // Under ["diary", "history"]: whatever refreshes her days after a record refreshes this too.
  const statement = useQuery({ queryKey: ["diary", "history", "statement", period ?? "now"], queryFn: () => diary.statement(period) });
  const s = statement.data;

  return (
    <div className="space-y-4">
      <BusinessSwitcher includeArchived />
      <div className="flex items-end justify-between gap-3">
        <h1 className="font-heading text-2xl font-semibold leading-tight">
          {all.length > 1 ? businessLabel(current) : tr({ en: "My business", pt: "Meu negócio" })}
        </h1>
        {s && s.months.length > 1 && (
          <div>
            <Label htmlFor="statement-month" className="sr-only">{tr({ en: "Month", pt: "Mês" })}</Label>
            <select id="statement-month" value={s.period} onChange={(e) => setPeriod(e.target.value)}
              className="h-11 rounded-lg border border-input bg-card px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {s.months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          </div>
        )}
      </div>

      <section className="space-y-3" aria-label={tr({ en: "How your month went", pt: "Como foi o seu mês" })} aria-busy={statement.isFetching}>
        {statement.isLoading && <Skeleton className="h-80 w-full rounded-xl" />}
        {statement.error && (
          <div role="alert" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
            <p>{diaryErrorText(statement.error)}</p>
            <Button variant="outline" className="h-12" onClick={() => void statement.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>
          </div>
        )}
        {s && <Summary s={s} refreshing={statement.isFetching && !statement.isLoading} />}
        {s && (
          <>
            <Button variant="outline" className="h-12 w-full bg-card hover:bg-secondary hover:text-foreground" aria-expanded={detailed} aria-controls="statement-detail"
              onClick={() => setDetailed(!detailed)}>
              {tr({ en: "Detailed statement", pt: "Demonstrativo detalhado" })}
              <ChevronDown className={`transition-transform ${detailed ? "rotate-180" : ""}`} aria-hidden="true" />
            </Button>
            {detailed && <div id="statement-detail"><Statement s={s} /></div>}
            <MonthDownload period={s.period} complete={s.complete} />
          </>
        )}
      </section>

      {!WEEKLY_TIP_PARKED && <AllReadings />}
    </div>
  );
}

/**
 * The month as a spreadsheet (.csv), for a month she registered. The server
 * decides (diary_month_export): the month has ended and no week is missing
 * more than one day, a day her business does not open not being missing. When
 * it says no, she reads why instead of a button.
 */
function MonthDownload({ period, complete }: { period: string; complete: boolean }) {
  const { all, current } = useBusiness();
  const x = useQuery({ queryKey: ["diary", "history", "export", period], queryFn: () => diary.monthExport(period), enabled: complete });
  const note = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>;

  if (!complete) {
    return note(tr({
      en: "This month's spreadsheet (.csv) is ready once the month ends, if no week has more than one day left blank.",
      pt: "A planilha (.csv) deste mês fica pronta quando ele terminar, se nenhuma semana tiver mais de um dia em branco.",
    }));
  }
  if (x.isLoading) return <Skeleton className="h-12 w-full rounded-lg" />;
  if (x.error) return note(diaryErrorText(x.error));
  const d = x.data;
  if (!d) return null;
  if (d.status === "ok") {
    return (
      <Button variant="outline" className="h-12 w-full bg-card hover:bg-secondary hover:text-foreground"
        onClick={() => downloadCsv(monthCsvName(d.period, all.length > 1 ? businessLabel(current) : undefined), monthCsv(d))}>
        <Download aria-hidden="true" />
        {tr({ en: "Download spreadsheet (.csv)", pt: "Baixar planilha (.csv)" })}
      </Button>
    );
  }
  if (d.recorded === 0) return note(tr({ en: "No day was recorded this month, so there is no spreadsheet.", pt: "Nenhum dia foi anotado neste mês, então não há planilha." }));
  return note(tr({
    en: `The spreadsheet is for a registered month: no week with more than one day left blank. This month, ${d.weeks_short} ${d.weeks_short === 1 ? "week was" : "weeks were"} short.`,
    pt: `A planilha é para o mês registrado: nenhuma semana com mais de um dia em branco. Neste mês, ${d.weeks_short} ${d.weeks_short === 1 ? "semana ficou" : "semanas ficaram"} com mais.`,
  }));
}

/** "1 a 2 de dezembro", or the whole month once it is over. */
function span(s: MonthStatement): string {
  const a = new Date(`${s.first_day}T12:00:00Z`);
  const b = new Date(`${s.to}T12:00:00Z`);
  const month = b.toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "long", timeZone: "UTC" });
  return a.getUTCDate() === b.getUTCDate()
    ? tr({ en: `${b.getUTCDate()} ${month}`, pt: `${b.getUTCDate()} de ${month}` })
    : tr({ en: `${a.getUTCDate()} to ${b.getUTCDate()} ${month}`, pt: `${a.getUTCDate()} a ${b.getUTCDate()} de ${month}` });
}

/**
 * The month at a glance, before any statement: what came in and went out,
 * what is left before she takes her pay, how close that is to her pay goal,
 * how her customers paid and what is still to come in.
 */
function Summary({ s, refreshing }: { s: MonthStatement; refreshing: boolean }) {
  const result = s.result_cents;
  const methods = PAYMENT_METHODS.filter((m) => (s.sales_by_method[m.id] ?? 0) > 0)
    .sort((a, b) => (s.sales_by_method[b.id] ?? 0) - (s.sales_by_method[a.id] ?? 0));
  const top = Math.max(1, ...methods.map((m) => s.sales_by_method[m.id] ?? 0));
  const spentShare = s.sales_cents > 0 ? s.expenses_cents / s.sales_cents : s.expenses_cents > 0 ? 1 : 0;
  const goal = s.salary_cents !== null ? goalProgress(result, s.salary_cents) : null;

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        {span(s)} · {s.days_kept === 1 ? tr({ en: "1 day recorded", pt: "1 dia registrado" }) : tr({ en: `${s.days_kept} days recorded`, pt: `${s.days_kept} dias registrados` })}
        {refreshing && <Loader2 size={14} className="animate-spin" aria-label={tr({ en: "Updating", pt: "Atualizando" })} />}
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">{tr({ en: "Came in", pt: "Entrou" })}</p>
          <Money cents={s.sales_cents} tone="sales" size="md" />
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">{tr({ en: "Went out", pt: "Saiu" })}</p>
          <Money cents={s.expenses_cents} tone="expense" size="md" />
        </div>
      </div>

      <Card labelledBy="result-title" className="space-y-2">
        <h2 id="result-title" className="text-sm text-muted-foreground">{tr({ en: "Cash result before your pay", pt: "Resultado de caixa antes da retirada" })}</h2>
        <Money cents={result} size="xl" tone={result < 0 ? "alert" : "positive"} />
        {s.sales_cents > 0 || s.expenses_cents > 0 ? (
          <>
            {/* Expenses, then what is left, side by side: each segment named below, never by colour alone. */}
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
              <div className="h-full rounded-l-full bg-expense" style={{ width: `${Math.min(1, spentShare) * 100}%` }} />
              {spentShare < 1 && <div className="h-full flex-1 rounded-r-full bg-positive" />}
            </div>
            <p className="flex justify-between gap-3 text-sm">
              <span className="text-muted-foreground">{tr({ en: `Expenses: ${pct(spentShare)}`, pt: `Gastos: ${pct(spentShare)}` })}</span>
              {spentShare <= 1
                ? <span className="font-semibold">{tr({ en: `Left: ${pct(1 - spentShare)}`, pt: `Restante: ${pct(1 - spentShare)}` })}</span>
                : <span className="font-semibold text-alert">{tr({ en: "Expenses above sales", pt: "Gastos acima das vendas" })}</span>}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{tr({ en: "No sales or expenses this month.", pt: "Nenhuma venda ou gasto neste mês." })}</p>
        )}
        {s.taken_home_cents > 0 && (
          <p className="text-sm text-muted-foreground">
            {tr({ en: `Taken home this month: ${brl(s.taken_home_cents)}`, pt: `Retirada para casa no mês: ${brl(s.taken_home_cents)}` })}
          </p>
        )}
      </Card>

      <Card labelledBy="goal-title" className="space-y-2">
        <h2 id="goal-title" className="font-heading text-lg font-semibold">{tr({ en: "My pay goal", pt: "Minha meta de remuneração" })}</h2>
        {goal && s.salary_cents !== null ? (
          <>
            <p className="flex justify-between gap-3 text-sm">
              <span className="font-ui tabular-nums text-muted-foreground">{brl(Math.max(0, result))}</span>
              <span className="font-ui font-semibold tabular-nums">{tr({ en: `of ${brl(s.salary_cents)}`, pt: `de ${brl(s.salary_cents)}` })}</span>
            </p>
            <Bar share={goal.share} label={tr({ en: "Towards your monthly pay goal", pt: "Rumo à sua meta mensal" })}
              valueText={tr({ en: `${goal.pct}% of the goal`, pt: `${goal.pct}% da meta` })} />
            <p className="text-sm text-muted-foreground">
              {tr({ en: `${goal.pct}% of the goal reached`, pt: `${goal.pct}% da meta alcançada` })}
              {goal.missing > 0 && <> · {tr({ en: `${brl(goal.missing)} to go`, pt: `faltam ${brl(goal.missing)}` })}</>}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {tr({
              en: "Set how much you want to earn from your business a month, in your profile, to follow it here.",
              pt: "Diga quanto você quer receber do seu negócio por mês, no seu perfil, para acompanhar aqui.",
            })}{" "}
            <MoreLink to="/app/diario/perfil/negocio">{tr({ en: "Set my goal", pt: "Definir minha meta" })}</MoreLink>
          </p>
        )}
      </Card>

      {methods.length > 0 && (
        <Card labelledBy="methods-title" className="space-y-3">
          <h2 id="methods-title" className="font-heading text-lg font-semibold">{tr({ en: "How your customers paid", pt: "Como suas clientes pagaram" })}</h2>
          <ul className="space-y-3">
            {methods.map((m) => {
              const cents = s.sales_by_method[m.id] ?? 0;
              return (
                <li key={m.id} className="space-y-1">
                  <p className="flex justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">{methodLabel(m.id)}</span>
                    <span className="font-ui font-semibold tabular-nums">{brl(cents)}</span>
                  </p>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                    <div className="h-full rounded-full bg-sales" style={{ width: `${(cents / top) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <SessionsCard />

      {(s.receivable_cents > 0 || s.payable_cents > 0) && (
        <Card labelledBy="coming-title" className="space-y-2">
          <h2 id="coming-title" className="font-heading text-lg font-semibold">{tr({ en: "Coming up", pt: "Próximos recebimentos" })}</h2>
          {s.receivable_cents > 0 && (
            <div>
              <Money cents={s.receivable_cents} />
              <p className="text-sm text-muted-foreground">{tr({ en: "Sales you will still receive", pt: "Vendas que você ainda vai receber" })}</p>
            </div>
          )}
          {s.payable_cents > 0 && (
            <p className="flex justify-between gap-3 border-t border-border pt-2 text-sm">
              <span className="text-muted-foreground">{tr({ en: "Purchases you will still pay", pt: "Compras que você ainda vai pagar" })}</span>
              <span className="font-ui font-semibold tabular-nums text-expense">{brl(s.payable_cents)}</span>
            </p>
          )}
        </Card>
      )}
    </div>
  );
}

const pct = (share: number) => `${Math.round(Math.max(0, share) * 100)}%`;

/** "Outubro de 2026": only the first letter capitalised, so "de" stays lower case. */
function monthName(period: string) {
  const name = new Date(`${period}-01T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "long", year: "numeric", timeZone: "UTC" });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Her expenses in three kinds she can tell apart without accounting words:
 * those that follow her sales (more sales, more of them), those that come every
 * month whether she sells or not, and the rest (equipment, anything without a
 * category). A loan instalment comes every month, so it is fixed. Marketing
 * is variable unless the server finds she spent about the same on it in each
 * of the last three complete months (marketing_fixed, 20270204).
 */
const KINDS = [
  {
    id: "variable",
    categories: ["stock", "packaging", "fees", "app_fees", "transport", "marketing"],
    label: { en: "Variable expenses", pt: "Gastos variáveis" },
    hint: { en: "Go up and down with your sales", pt: "Sobem e descem junto com as vendas" },
  },
  {
    id: "fixed",
    categories: ["rent_utilities", "staff", "debt"],
    label: { en: "Fixed expenses", pt: "Gastos fixos" },
    hint: { en: "Come every month, whether you sell or not", pt: "Vêm todo mês, vendendo ou não" },
  },
  {
    id: "other",
    categories: ["equipment", "other", null],
    label: { en: "Other expenses", pt: "Outros gastos" },
    hint: { en: "Equipment and what has no category", pt: "Equipamentos e o que ficou sem categoria" },
  },
] as const;

type Kind = (typeof KINDS)[number];
type Lines = MonthStatement["expenses_by_category"];

/** Packages of sessions she was paid for and has not delivered yet; only once she has sold one. */
function SessionsCard() {
  const queryClient = useQueryClient();
  const today = cachedToday(queryClient.getQueriesData({ queryKey: PROFILE_KEY }));
  const counts = useQuery({ queryKey: ["diary", "sessions", today], queryFn: () => diary.sessions(today) });
  const c = counts.data;
  if (!c || c.sold <= 0) return null;
  return (
    <Card labelledBy="sessions-title" className="space-y-1">
      <h2 id="sessions-title" className="font-heading text-lg font-semibold">{tr({ en: "Paid sessions still to deliver", pt: "Sessões já pagas a realizar" })}</h2>
      <p className="font-ui text-2xl font-semibold tabular-nums">{sessionsLabel(sessionsToDeliver(c))}</p>
      <p className="text-sm text-muted-foreground">
        {tr({ en: `Of ${c.sold} sold in packages, ${Math.min(c.delivered, c.sold)} delivered. The money was counted on the day you were paid.`,
          pt: `De ${c.sold} vendidas em pacotes, ${Math.min(c.delivered, c.sold)} realizadas. O dinheiro já entrou no dia em que você recebeu.` })}
      </p>
    </Card>
  );
}

export function Statement({ s }: { s: MonthStatement }) {
  const kindOf = (category: string | null): Kind["id"] => {
    if (category === "marketing" && s.marketing_fixed) return "fixed";
    // A category this screen does not know yet still counts, under "Outros".
    return KINDS.find((k) => (k.categories as readonly (string | null)[]).includes(category))?.id ?? "other";
  };
  const linesOf = (k: Kind): Lines => s.expenses_by_category.filter((e) => kindOf(e.category) === k.id);
  const steadyMarketing = s.marketing_fixed && linesOf(KINDS[1]).some((e) => e.category === "marketing");
  const variable = linesOf(KINDS[0]).reduce((n, e) => n + e.cents, 0);
  const methods = PAYMENT_METHODS.filter((m) => (s.sales_by_method[m.id] ?? 0) > 0);
  const empty = s.sales_cents === 0 && s.expenses_cents === 0;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">

      {empty ? (
        <p className="py-4 text-sm text-muted-foreground">{tr({ en: "No sales or expenses this month.", pt: "Nenhuma venda ou gasto neste mês." })}</p>
      ) : (
        <>
          <p className="rounded-lg bg-secondary/60 p-3 text-sm [&_b]:whitespace-nowrap [&_b]:font-semibold [&_b]:tabular-nums">{inShort(s)}</p>

          <div className="space-y-1 text-sm">
            <Heading>{tr({ en: "What came in", pt: "O que entrou" })}</Heading>
            <dl className="space-y-1">
              <Line strong tone="sales" label={tr({ en: "Sales received", pt: "Vendas recebidas" })} cents={s.sales_cents} />
              {methods.map((m) => <Line key={m.id} sub label={methodLabel(m.id)} cents={s.sales_by_method[m.id] ?? 0} />)}
            </dl>

            {s.expenses_cents > 0 && <Heading>{tr({ en: "What went out", pt: "O que saiu" })}</Heading>}
            {KINDS.map((k) => (
              <KindLines key={k.id} kind={k} lines={linesOf(k)}>
                {k.id === "fixed" && steadyMarketing && (
                  <p className="pl-4 text-xs text-muted-foreground">
                    {tr({
                      en: "Advertising is here because you spent about the same on it in each of the last three months.",
                      pt: "Divulgação está aqui porque você gastou quase o mesmo valor com ela em cada um dos últimos três meses.",
                    })}
                  </p>
                )}
                {k.id === "variable" && variable > 0 && s.sales_cents > 0 && (
                  <p className="pl-4 text-xs text-muted-foreground">
                    {tr({
                      en: `Of every R$ 100 you sold, R$ ${per100(variable, s.sales_cents)} went on these.`,
                      pt: `De cada R$ 100 que você vendeu, R$ ${per100(variable, s.sales_cents)} foram para estes gastos.`,
                    })}
                  </p>
                )}
              </KindLines>
            ))}

            <dl className="space-y-1 pt-2">
              <Line total label={tr({ en: "Result before your pay", pt: "Resultado antes da retirada" })} cents={s.result_cents} />
            </dl>
          </div>
        </>
      )}

      {s.bought_on_terms && <OnTermsBlock kind="expense" t={s.bought_on_terms} complete={s.complete} />}
      {s.sold_on_terms && <OnTermsBlock kind="sale" t={s.sold_on_terms} complete={s.complete} />}

      {(s.taken_home_cents > 0 || s.receivable_cents > 0 || s.payable_cents > 0) && (
        <div className="space-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
          {s.taken_home_cents > 0 && (
            <>
              <dl><Line plain label={tr({ en: "Taken home (not a cost)", pt: "Retirada para casa (não é gasto)" })} cents={s.taken_home_cents} /></dl>
              <p className="pb-1 text-xs">
                {tr({
                  en: "Money you took from the business for yourself. It is not an expense of the business.",
                  pt: "Dinheiro que você tirou do negócio para você. Não é um gasto do negócio.",
                })}
              </p>
            </>
          )}
          <dl className="space-y-1">
          {s.receivable_cents > 0 && <Line plain label={s.complete
            ? tr({ en: "Still to receive, in later months", pt: "A receber nos próximos meses" })
            : tr({ en: "Still to receive, after today", pt: "A receber depois de hoje" })} cents={s.receivable_cents} />}
          {s.payable_cents > 0 && <Line plain label={s.complete
            ? tr({ en: "Still to pay, in later months", pt: "A pagar nos próximos meses" })
            : tr({ en: "Still to pay, after today", pt: "A pagar depois de hoje" })} cents={s.payable_cents} />}
          </dl>
        </div>
      )}
    </div>
  );
}

/** "R$ 38": a share of R$ 100, whole reais. */
const per100 = (part: number, whole: number) => String(Math.round((part / whole) * 100));

/**
 * The month in one sentence, before the lines: sold, spent, and what was left,
 * each amount in the colour its line wears below -- sales blue, expenses
 * terracotta, what was left green and a shortfall red -- and in bold, so the
 * colour is never the only thing that marks it.
 */
function inShort(s: MonthStatement): ReactNode {
  const sold = <b className="text-sales">{brl(s.sales_cents)}</b>;
  const spent = <b className="text-expense">{brl(s.expenses_cents)}</b>;
  const good = (cents: number) => <b className="text-positive">{brl(cents)}</b>;
  const bad = (cents: number) => <b className="text-alert">{brl(cents)}</b>;
  return s.result_cents >= 0
    ? tr({
      en: <>You sold {sold} and spent {spent} on the business: {good(s.result_cents)} was left before your pay.</>,
      pt: <>Você vendeu {sold} e gastou {spent} no negócio: sobraram {good(s.result_cents)} antes da sua retirada.</>,
    })
    : tr({
      en: <>You sold {sold} and spent {spent} on the business: the expenses were {bad(-s.result_cents)} more than the sales.</>,
      pt: <>Você vendeu {sold} e gastou {spent} no negócio: os gastos passaram as vendas em {bad(-s.result_cents)}.</>,
    });
}

function Heading({ children }: { children: string }) {
  return <h3 className="pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:pt-0">{children}</h3>;
}

/** One kind of expense: its total, what it means in a few words, and each category in it. */
function KindLines({ kind, lines, children }: { kind: Kind; lines: Lines; children?: ReactNode }) {
  if (!lines.length) return null;
  return (
    <div className="space-y-1 pt-1">
      <dl className="space-y-1">
        <Line minus tone="expense" label={tr(kind.label)} cents={lines.reduce((n, e) => n + e.cents, 0)} />
      </dl>
      <p className="pl-4 text-xs text-muted-foreground">{tr(kind.hint)}</p>
      <dl className="space-y-1">
        {lines.map((e) => (
          <Line key={e.category ?? "none"} sub label={e.category ? categoryLabel(e.category) : tr({ en: "No category", pt: "Sem categoria" })} cents={e.cents} />
        ))}
      </dl>
      {children}
    </div>
  );
}

/**
 * What she bought (or sold) in the month in instalments or to pay later: the whole
 * amount, and how it splits between this month's statement and later ones, so a
 * purchase whose instalments fall due later does not look missing.
 */
function OnTermsBlock({ kind, t, complete }: { kind: "sale" | "expense"; t: OnTerms; complete: boolean }) {
  const buy = kind === "expense";
  return (
    <dl className="space-y-1 rounded-lg bg-secondary/60 p-3 text-sm">
      <Line tone={buy ? "expense" : "sales"} label={buy
        ? tr({ en: `Bought in instalments or to pay later (${t.lines})`, pt: `Compras parceladas ou a prazo (${t.lines})` })
        : tr({ en: `Sold in instalments or to receive later (${t.lines})`, pt: `Vendas parceladas ou a prazo (${t.lines})` })} cents={t.total_cents} />
      <Line sub label={buy
        ? tr({ en: "In this month's expenses", pt: "Entram nos gastos deste mês" })
        : tr({ en: "In this month's sales", pt: "Entram nas vendas deste mês" })} cents={t.in_month_cents} />
      <Line sub label={complete
        ? tr({ en: "Fall due in later months", pt: "Vencem nos próximos meses" })
        : tr({ en: "Fall due after today", pt: "Vencem depois de hoje" })} cents={t.later_cents} />
    </dl>
  );
}

/**
 * One row of the statement. Sales in blue, costs in orange, a subtotal green when it is a
 * profit and red when it is a loss. A sub-row is indented and quieter; a total has a rule above it.
 */
function Line({ label, cents, strong, sub, total, minus, plain, tone }: {
  label: string; cents: number; strong?: boolean; sub?: boolean; total?: boolean; minus?: boolean; plain?: boolean; tone?: "sales" | "expense";
}) {
  const color = tone === "sales" ? "text-sales" : tone === "expense" ? "text-expense" : "";
  if (total) {
    return (
      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-1.5">
        <dt className="font-semibold">= {label}</dt>
        <dd className={`shrink-0 whitespace-nowrap font-semibold tabular-nums ${cents < 0 ? "text-alert" : "text-positive"}`}>{cents < 0 ? `−${brl(-cents)}` : brl(cents)}</dd>
      </div>
    );
  }
  return (
    <div className={`flex items-baseline justify-between gap-3 ${sub ? "pl-4 text-muted-foreground" : ""}`}>
      <dt className={`${strong || (!sub && !plain) ? "font-medium" : ""} ${sub || plain ? "" : color}`}>
        {minus && !sub && <span aria-hidden="true">− </span>}{label}
      </dt>
      <dd className={`shrink-0 whitespace-nowrap tabular-nums ${sub || plain ? "" : `font-semibold ${color}`}`}>{brl(cents)}</dd>
    </div>
  );
}
