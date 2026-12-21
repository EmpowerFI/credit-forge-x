import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { Bar, Card, CardTitle, Money, MoreLink } from "./ui";
import { brl, diary, diaryErrorText, type Projection } from "./diary";
import { premiumVisible, usePremium } from "./Premium";
import { businessLabel, useBusiness } from "./businessState";
import { downloadCsv, periodCsv, periodCsvName } from "./monthCsv";

// Diário Premium, phase 3d (20270211): projections and the export of a
// period, on "Meu negócio". Without Premium, one card says what they are.

const shortMonth = (period: string) => {
  const name = new Date(`${period}-01T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "long", timeZone: "UTC" });
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const longMonth = (period: string) => {
  const name = new Date(`${period}-01T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "short", year: "numeric", timeZone: "UTC" });
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const dayMonth = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { day: "numeric", month: "long", timeZone: "UTC" });

/** Projections and the export, or, without Premium, the card that points to it. `months`: hers, newest first. */
export default function PremiumBusiness({ months }: { months: string[] }) {
  const { data: p } = usePremium();
  if (!p) return null;
  if (p.premium) {
    return (
      <>
        <Projections />
        <PeriodDownload months={months} />
      </>
    );
  }
  if (!premiumVisible(p)) return null;
  return (
    <Card labelledBy="premium-business-title">
      <CardTitle id="premium-business-title">{tr({ en: "Projections and export", pt: "Projeções e exportação" })}</CardTitle>
      <div className="flex items-start gap-2 text-sm">
        <Lock size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p>{tr({
          en: "See where your sales end the year and download many months at once.",
          pt: "Veja onde seu faturamento chega em dezembro e baixe vários meses de uma vez.",
        })}</p>
      </div>
      <MoreLink to="/app/diario/perfil/premium">{tr({ en: "See Premium", pt: "Conhecer o Premium" })}</MoreLink>
    </Card>
  );
}

function Projections() {
  const q = useQuery({ queryKey: ["diary", "history", "projection"], queryFn: diary.projection });
  if (q.isLoading) return <Skeleton className="h-72 w-full rounded-xl" />;
  if (q.error) {
    return (
      <Card>
        <p role="alert" className="text-sm">{diaryErrorText(q.error)}</p>
        <Button variant="outline" className="h-11" onClick={() => void q.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>
      </Card>
    );
  }
  const d = q.data;
  if (!d) return null;
  return (
    <Card labelledBy="projection-title" className="space-y-4">
      <CardTitle id="projection-title">{tr({ en: "Projections", pt: "Projeções" })}</CardTitle>
      <Year d={d} />
      <Cash d={d} />
    </Card>
  );
}

function Year({ d }: { d: Projection }) {
  const y = d.year;
  const id = useId();
  if (y.status !== "ok" || y.projected_cents == null) {
    return (
      <section aria-labelledby={id} className="space-y-1">
        <p id={id} className="font-semibold">{tr({ en: `Sales in ${y.year}`, pt: `Faturamento de ${y.year}` })}</p>
        <p className="text-sm text-muted-foreground">
          {tr({ en: "Shows after 4 weeks of diary this year.", pt: "Aparece com 4 semanas de diário neste ano." })}
        </p>
      </section>
    );
  }
  const limit = d.is_mei ? y.limit_cents : null;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <p id={id} className="font-semibold">{tr({ en: `Sales by the end of ${y.year}`, pt: `Faturamento até dezembro de ${y.year}` })}</p>
      <Money cents={y.projected_cents} size="xl" tone={y.level === "will_cross" || y.level === "over" ? "alert" : undefined} />
      <p className="text-sm text-muted-foreground">
        <span className="whitespace-nowrap tabular-nums">{brl(y.sales_cents)}</span>
        {tr({ en: " so far", pt: " até agora" })}
        {limit != null && <>{tr({ en: " · MEI limit ", pt: " · limite do MEI " })}<span className="whitespace-nowrap tabular-nums">{brl(limit)}</span></>}
      </p>
      {limit != null && (
        <>
          <Bar share={y.projected_cents / limit} tone={y.level === "ok" ? "positive" : "gold"}
            label={tr({ en: "Projected sales against the MEI limit", pt: "Faturamento previsto frente ao limite do MEI" })}
            valueText={`${brl(y.projected_cents)} / ${brl(limit)}`} />
          {y.level === "over" && (
            <p className="text-sm font-semibold text-alert">{tr({ en: "You are already over the MEI limit.", pt: "Você já passou do limite do MEI." })}</p>
          )}
          {y.level === "will_cross" && y.crosses_on && (
            <p className="text-sm font-semibold text-alert">
              {tr({ en: `At this pace, you pass the limit on ${dayMonth(y.crosses_on)}.`, pt: `Neste ritmo, você passa do limite em ${dayMonth(y.crosses_on)}.` })}
            </p>
          )}
          {y.level === "near" && (
            <p className="text-sm font-semibold">{tr({ en: "Close to the MEI limit.", pt: "Perto do limite do MEI." })}</p>
          )}
          {y.level !== "over" && y.room_per_month_cents != null && y.level !== "ok" && (
            <p className="text-sm">
              {tr({ en: "To stay within it: up to ", pt: "Para ficar dentro: até " })}
              <span className="font-semibold tabular-nums">{brl(y.room_per_month_cents)}</span>
              {tr({ en: " a month", pt: " por mês" })}
            </p>
          )}
          {y.level === "over" && <MoreLink to="/app/diario/perfil/mei">{tr({ en: "My MEI", pt: "Meu MEI" })}</MoreLink>}
        </>
      )}
    </section>
  );
}

function Cash({ d }: { d: Projection }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-2 border-t border-border pt-3">
      <p id={id} className="font-semibold">{tr({ en: "Next months", pt: "Próximos meses" })}</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="py-1 font-medium">{tr({ en: "Month", pt: "Mês" })}</th>
            <th scope="col" className="py-1 text-right font-medium">{tr({ en: "In", pt: "Entra" })}</th>
            <th scope="col" className="py-1 text-right font-medium">{tr({ en: "Out", pt: "Sai" })}</th>
            <th scope="col" className="py-1 text-right font-medium">{tr({ en: "Left", pt: "Sobra" })}</th>
          </tr>
        </thead>
        <tbody>
          {d.cash.months.map((m) => (
            <tr key={m.period} className="border-t border-border">
              <th scope="row" className="py-2 text-left font-medium">{shortMonth(m.period)}</th>
              <td className="py-2 text-right tabular-nums text-sales">{brl(m.in_cents)}</td>
              <td className="py-2 text-right tabular-nums text-expense">{brl(m.out_cents)}</td>
              <td className={`py-2 text-right font-semibold tabular-nums ${m.balance_cents < 0 ? "text-alert" : ""}`}>
                {m.balance_cents < 0 ? `−${brl(-m.balance_cents)}` : brl(m.balance_cents)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Months from one to another in one .csv. */
function PeriodDownload({ months }: { months: string[] }) {
  const { all, current } = useBusiness();
  const id = useId();
  const options = [...months].sort();
  const newest = options[options.length - 1];
  const thisYear = newest?.slice(0, 4);
  const [from, setFrom] = useState(() => options.find((m) => m.startsWith(thisYear ?? "")) ?? newest);
  const [to, setTo] = useState(newest);
  const get = useMutation({
    mutationFn: () => diary.periodExport(from, to),
    onSuccess: (x) => downloadCsv(periodCsvName(x.from, x.to, all.length > 1 ? businessLabel(current) : undefined), periodCsv(x)),
  });
  if (!newest) return null;
  const select = "h-11 w-full rounded-lg border border-input bg-card px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <Card labelledBy={`${id}-t`}>
      <CardTitle id={`${id}-t`}>{tr({ en: "Export a period", pt: "Exportar um período" })}</CardTitle>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-f`} className="text-sm font-medium">{tr({ en: "From", pt: "De" })}</label>
          <select id={`${id}-f`} value={from} onChange={(e) => setFrom(e.target.value)} className={select}>
            {options.map((m) => <option key={m} value={m}>{longMonth(m)}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-u`} className="text-sm font-medium">{tr({ en: "To", pt: "Até" })}</label>
          <select id={`${id}-u`} value={to} onChange={(e) => setTo(e.target.value)} className={select}>
            {options.map((m) => <option key={m} value={m}>{longMonth(m)}</option>)}
          </select>
        </div>
      </div>
      <Button variant="outline" className="h-12 w-full bg-card hover:bg-secondary hover:text-foreground"
        disabled={get.isPending || from > to} onClick={() => get.mutate()}>
        {get.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
        {tr({ en: "Download spreadsheet (.csv)", pt: "Baixar planilha (.csv)" })}
      </Button>
      {get.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(get.error)}</p>}
    </Card>
  );
}
