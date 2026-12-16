import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tr } from "../i18n";
import { brl, BUSINESSES_KEY, diary, diaryErrorText, goalProgress, MONTH_KEY, NEED_QUESTION, parseReais, signedBrl } from "./diary";
import { Bar, Card, CardTitle, Money, MoreLink } from "./ui";

const DISMISS_KEY = "empowerfi-diary-need-later";
const dismissed = () => {
  try {
    return localStorage.getItem(DISMISS_KEY) !== null;
  } catch {
    return false;
  }
};

/**
 * A profit or a loss, never by colour alone: the word ("Lucro" or
 * "Prejuízo"), the sign, an arrow, and green or red.
 */
export function ProfitValue({ cents, className = "" }: { cents: number; className?: string }) {
  const loss = cents < 0;
  const Icon = loss ? TrendingDown : TrendingUp;
  return (
    <span className={`inline-flex items-center gap-1.5 tabular-nums ${loss ? "text-alert" : "text-positive"} ${className}`}>
      <Icon size={18} aria-hidden="true" className="shrink-0" />
      {signedBrl(cents)}
    </span>
  );
}

/**
 * Her pay target: "Quanto você quer receber do seu negócio por mês?". It is a
 * goal the month's result moves towards, never a cost already incurred
 * (design review, December 2026). Stored where her monthly salary was.
 */
export function NeedForm({ current, onDone, onLater }: { current: number | null; onDone: () => void; onLater?: () => void }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(current ? (current / 100).toFixed(2).replace(".", ",") : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const cents = parseReais(value);
    if (cents === null) {
      setError(tr({ en: "Write the amount, for example 2.000.", pt: "Escreva o valor, por exemplo 2.000." }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await diary.setMonthlyNeed(cents);
      await queryClient.invalidateQueries({ queryKey: MONTH_KEY });
      await queryClient.invalidateQueries({ queryKey: BUSINESSES_KEY });
      onDone();
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="space-y-1">
        <Label htmlFor="monthly-need">{tr({ en: "Amount a month (R$)", pt: "Valor por mês (R$)" })}</Label>
        <Input id="monthly-need" inputMode="decimal" autoComplete="off" placeholder="2.000,00" value={value}
          onChange={(e) => setValue(e.target.value)} className="h-12 font-ui text-base" aria-invalid={error !== null} />
      </div>
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Button type="submit" className="h-12" disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {tr({ en: "Save", pt: "Salvar" })}
        </Button>
        <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={onLater ?? onDone}>
          {onLater ? tr({ en: "Not now", pt: "Agora não" }) : tr({ en: "Cancel", pt: "Cancelar" })}
        </Button>
      </div>
    </form>
  );
}


/**
 * "Seu mês" on Hoje: what the business has left before she takes anything
 * home (sales less expenses), and how far that goes towards her pay target.
 * A real negative result shows as one; her target is never subtracted as a
 * loss. Until she says her target, the card asks, once.
 */
export function MonthCard() {
  const month = useQuery({ queryKey: MONTH_KEY, queryFn: diary.month });
  const [editing, setEditing] = useState(false);
  const [later, setLater] = useState(dismissed);
  const m = month.data;
  if (!m) return null;

  const monthName = new Date(`${m.first_day}T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "long", timeZone: "UTC" });
  const askNow = m.monthly_need_cents === null && !later;

  if (askNow || editing) {
    return (
      <Card tour="month" labelledBy="need-title" className="border-2 border-gold/40">
        <h2 id="need-title" className="font-heading text-lg font-semibold">{tr(NEED_QUESTION)}</h2>
        <p className="text-sm text-muted-foreground">
          {tr({
            en: "It is your goal for the month, not an expense. The diary shows how close your business gets to it.",
            pt: "É a sua meta do mês, não um gasto. O diário mostra o quanto o seu negócio chega perto dela.",
          })}
        </p>
        <NeedForm current={m.monthly_need_cents} onDone={() => setEditing(false)}
          onLater={askNow ? () => {
            try {
              localStorage.setItem(DISMISS_KEY, new Date().toISOString());
            } catch {
              // Memory only.
            }
            setLater(true);
          } : undefined} />
      </Card>
    );
  }

  const result = m.sales_cents - m.expenses_cents;
  const need = m.monthly_need_cents;
  const goal = need !== null ? goalProgress(result, need) : null;

  return (
    <Card tour="month" labelledBy="month-title" className="space-y-2">
      <CardTitle id="month-title" aside={<span className="capitalize">{monthName}</span>}>{tr({ en: "Your month", pt: "Seu mês" })}</CardTitle>
      <p className="text-sm text-muted-foreground">{tr({ en: "Available before your owner's pay", pt: "Disponível antes do seu pró-labore" })}</p>
      <Money cents={result} size="xl" tone={result < 0 ? "alert" : "positive"} />
      {result < 0 && (
        <p className="text-sm text-alert">{tr({ en: "The expenses are above the sales this month.", pt: "Os gastos passaram as vendas neste mês." })}</p>
      )}
      {m.taken_home_cents > 0 && (
        <p className="text-sm text-muted-foreground">
          {tr({ en: `You have already taken home ${brl(m.taken_home_cents)}.`, pt: `Você já retirou ${brl(m.taken_home_cents)} para casa.` })}
        </p>
      )}
      {goal && need !== null ? (
        <>
          <Bar share={goal.share} label={tr({ en: "Towards your monthly pay goal", pt: "Rumo à sua meta mensal" })}
            valueText={tr({ en: `${goal.pct}% of the goal`, pt: `${goal.pct}% da meta` })} />
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <span>{tr({ en: `${goal.pct}% of your monthly goal`, pt: `${goal.pct}% da meta mensal` })}</span>
            <span aria-hidden="true">•</span>
            <MoreLink to="/app/diario/relatorios">{tr({ en: "See report", pt: "Ver relatório" })}</MoreLink>
          </p>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" className="h-12" onClick={() => setEditing(true)}>
            {tr({ en: "Set my pay goal", pt: "Definir minha meta" })}
          </Button>
          <MoreLink to="/app/diario/relatorios">{tr({ en: "See report", pt: "Ver relatório" })}</MoreLink>
        </div>
      )}
    </Card>
  );
}
