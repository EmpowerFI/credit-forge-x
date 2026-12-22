import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CalendarMinus, ChevronDown, FileUp, Loader2, SlidersHorizontal, Undo2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { DayNotes } from "./DayNotes";
import {
  addDays, brl, cachedToday, categoryLabel, dayMoney, diary, diaryErrorText, type HistoryDay, type HistoryEntry, methodLabel, sessionsLabel,
  PAYMENT_METHODS, type PaymentMethod, PROFILE_KEY,
} from "./diary";
import { Money } from "./ui";
import { BusinessSwitcher } from "./business";

type Kind = "all" | "sale" | "expense";

const selectClass =
  "h-12 w-full rounded-lg border border-input bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** "Hoje, 2 de dezembro", "Ontem, 1 de dezembro", "30 de novembro". */
function dayTitle(day: string, today: string): string {
  const d = new Date(`${day}T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), {
    day: "numeric", month: "long", timeZone: "UTC", ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
  });
  if (day === today) return tr({ en: `Today, ${d}`, pt: `Hoje, ${d}` });
  if (day === addDays(today, -1)) return tr({ en: `Yesterday, ${d}`, pt: `Ontem, ${d}` });
  return d;
}

/** " · 2 atendimentos já pagos", or nothing. */
const sessionsDone = (d: HistoryDay) => {
  const n = d.sessions ?? 0;
  if (n <= 0) return "";
  return n === 1
    ? tr({ en: " · 1 paid session served", pt: " · 1 atendimento já pago" })
    : tr({ en: ` · ${n} paid sessions served`, pt: ` · ${n} atendimentos já pagos` });
};

const quietText = (d: HistoryDay) =>
  d.quiet_reason === "closed"
    ? tr({ en: "Business closed", pt: "Negócio fechado" })
    : d.quiet_reason === "prepaid"
      ? tr({ en: "Session already paid", pt: "Atendimento já pago" })
      : tr({ en: "No activity", pt: "Sem movimento" });

/**
 * The days she kept, newest first, each folded to its totals and opened on
 * a tap to its lines (design review, December 2026). Filters: the period,
 * sales or expenses, and how they were paid. Today's and yesterday's lines
 * can be taken back.
 */
export default function History() {
  const queryClient = useQueryClient();
  const today = cachedToday(queryClient.getQueriesData({ queryKey: PROFILE_KEY }));
  const [days, setDays] = useState<7 | 31>(7);
  const [filtering, setFiltering] = useState(false);
  const [kind, setKind] = useState<Kind>("all");
  const [method, setMethod] = useState<PaymentMethod | "all">("all");
  const [openDay, setOpenDay] = useState<string | null>(null);
  const history = useQuery({ queryKey: ["diary", "history", 31], queryFn: () => diary.history(31) });
  const [toVoid, setToVoid] = useState<HistoryEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const voidIt = async () => {
    if (!toVoid) return;
    setBusy(true);
    setError(null);
    try {
      await diary.voidEntry(toVoid.id);
      await queryClient.invalidateQueries({ queryKey: ["diary", "history"] });
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
      setToVoid(null);
    }
  };

  const from = addDays(today, -(days - 1));
  const filtered = kind !== "all" || method !== "all";
  const matches = (e: HistoryEntry) => (kind === "all" || e.kind === kind) && (method === "all" || e.payment_method === method);
  const kept = (history.data ?? [])
    .filter((d) => d.day >= from)
    // With a filter on, a day shows only if one of its lines matches it.
    .filter((d) => !filtered || d.entries.some((e) => !e.voided && matches(e)));

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-2xl font-semibold leading-tight">{tr({ en: "History", pt: "Histórico" })}</h1>
      <BusinessSwitcher includeArchived />

      <div className="grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="h-auto min-h-11 gap-1.5 whitespace-normal bg-card py-2 text-sm leading-snug">
          <Link to="/app/diario?dia=ontem"><CalendarMinus size={16} aria-hidden="true" />{tr({ en: "Record yesterday", pt: "Registrar ontem" })}</Link>
        </Button>
        <Button asChild variant="outline" className="h-auto min-h-11 gap-1.5 whitespace-normal bg-card py-2 text-sm leading-snug">
          <Link to="/app/diario/extrato"><FileUp size={16} aria-hidden="true" />{tr({ en: "Import a statement", pt: "Importar extrato" })}</Link>
        </Button>
      </div>

      <div className="flex items-stretch gap-2">
        <div role="group" aria-label={tr({ en: "Period", pt: "Período" })} className="grid flex-1 grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
          {([7, 31] as const).map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}
              className={`min-h-10 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                days === n ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}>
              {n === 7 ? tr({ en: "Last 7 days", pt: "Últimos 7 dias" }) : tr({ en: "Last 31 days", pt: "Últimos 31 dias" })}
            </button>
          ))}
        </div>
        <Button variant="outline" className="h-auto min-h-12 gap-1.5 bg-card" aria-expanded={filtering} aria-controls="history-filters"
          onClick={() => setFiltering(!filtering)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {tr({ en: "Filters", pt: "Filtros" })}
          {filtered && <span className="h-2 w-2 rounded-full bg-gold" aria-label={tr({ en: "(on)", pt: "(ativos)" })} />}
        </Button>
      </div>

      {filtering && (
        <div id="history-filters" className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-3">
          <div className="space-y-1.5">
            <Label htmlFor="filter-kind">{tr({ en: "Type", pt: "Tipo" })}</Label>
            <select id="filter-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="all">{tr({ en: "All", pt: "Todos" })}</option>
              <option value="sale">{tr({ en: "Sales", pt: "Vendas" })}</option>
              <option value="expense">{tr({ en: "Expenses", pt: "Gastos" })}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="filter-method">{tr({ en: "Payment", pt: "Pagamento" })}</Label>
            <select id="filter-method" className={selectClass} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | "all")}>
              <option value="all">{tr({ en: "All", pt: "Todas" })}</option>
              {PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          {filtered && (
            <Button variant="ghost" className="col-span-2 h-10" onClick={() => { setKind("all"); setMethod("all"); }}>
              {tr({ en: "Clear filters", pt: "Limpar filtros" })}
            </Button>
          )}
        </div>
      )}

      {history.isLoading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}</div>}
      {history.error && (
        <div role="alert" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
          <p>{diaryErrorText(history.error)}</p>
          <Button variant="outline" className="h-12" onClick={() => void history.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>
        </div>
      )}
      {history.data && kept.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {filtered
            ? tr({ en: "No day matches these filters.", pt: "Nenhum dia com esses filtros." })
            : tr({ en: "Nothing recorded in this period. Your days will show here.", pt: "Nada registrado neste período. Os seus dias aparecem aqui." })}
        </p>
      )}
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}

      <ul className="space-y-3">
        {kept.map((d) => {
          const money = dayMoney(d, 0);
          const open = openDay === d.day;
          const correctable = d.day === today || d.day === addDays(today, -1);
          const lines = filtered ? d.entries.filter(matches) : d.entries;
          const panel = `day-${d.day}`;
          return (
            <li key={d.day} className="rounded-xl border border-border bg-card">
              {d.no_activity ? (
                <div className="px-4 py-3">
                  <h2 className="font-semibold">{dayTitle(d.day, today)}</h2>
                  <p className="text-sm text-muted-foreground">
                    {d.quiet_reason === "prepaid" && (d.sessions ?? 0) > 0 ? sessionsDone(d).replace(/^ · /, "") : quietText(d) + sessionsDone(d)}
                  </p>
                </div>
              ) : (
                <>
                  <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpenDay(open ? null : d.day)}
                    className="flex w-full items-start justify-between gap-3 rounded-xl px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="min-w-0 space-y-0.5">
                      <span className="block font-semibold">{dayTitle(d.day, today)}</span>
                      <span className="flex flex-wrap gap-x-6 gap-y-0.5">
                        <span><span className="sr-only">{tr({ en: "Sales: ", pt: "Vendas: " })}</span><Money cents={money.sales} tone="sales" size="sm" signed={money.sales > 0} className="font-medium" /></span>
                        <span><span className="sr-only">{tr({ en: "Expenses: ", pt: "Gastos: " })}</span>
                          <span className="font-ui text-sm font-medium tabular-nums text-expense">− {brl(money.expenses)}</span>
                        </span>
                      </span>
                      {(d.sessions ?? 0) > 0 && <span className="block text-sm text-muted-foreground">{sessionsDone(d).replace(/^ · /, "")}</span>}
                    </span>
                    <ChevronDown size={20} className={`mt-0.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                  {open && (
                    <div id={panel} className="space-y-2 border-t border-border px-4 pb-3 pt-2">
                      <ul className="space-y-1">
                        {lines.map((e) => (
                          <li key={e.id} className={`flex items-center justify-between gap-2 text-sm ${e.voided ? "text-muted-foreground line-through" : ""}`}>
                            <span className="min-w-0">
                              {e.kind === "sale" ? methodLabel(e.payment_method) : categoryLabel(e.category)}
                              {e.kind === "expense" && <span className="text-muted-foreground"> · {methodLabel(e.payment_method)}</span>}
                              {e.sessions ? <span className="text-muted-foreground"> · {tr({ en: "package of ", pt: "pacote de " })}{sessionsLabel(e.sessions)}</span> : null}
                              {e.voided && <span className="sr-only">{tr({ en: " (taken back)", pt: " (desfeito)" })}</span>}
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span className={`font-ui font-semibold tabular-nums ${e.voided ? "" : e.kind === "sale" ? "text-sales" : "text-expense"}`}>
                                {brl(e.amount_cents)}
                              </span>
                              {correctable && !e.voided && (
                                <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => setToVoid(e)}
                                  aria-label={tr({ en: "Take this line back", pt: "Desfazer este lançamento" })}>
                                  <Undo2 aria-hidden="true" />
                                </Button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {money.takenHome > 0 && (
                        <p className="text-sm font-medium text-personal">{tr({ en: `Personal spending: ${brl(money.takenHome)}`, pt: `Gasto pessoal: ${brl(money.takenHome)}` })}</p>
                      )}
                      <DayNotes day={d} />
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <AlertDialog open={toVoid !== null} onOpenChange={(open) => { if (!open) setToVoid(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr({ en: "Take this line back?", pt: "Desfazer este lançamento?" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {toVoid && `${toVoid.kind === "sale" ? methodLabel(toVoid.payment_method) : categoryLabel(toVoid.category)}: ${brl(toVoid.amount_cents)}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr({ en: "Keep it", pt: "Manter" })}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void voidIt()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {tr({ en: "Take it back", pt: "Desfazer" })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
