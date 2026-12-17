import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, FileText, Gift, Loader2, PiggyBank, Sparkles, TrendingUp, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { brl, diary, diaryErrorText, type DiaryPremium, PREMIUM_KEY } from "./diary";
import { Card, CardTitle } from "./ui";

// Diário Premium, phase 1 (20270206, PLAN_PREMIUM.md): her trial and her
// state. Nothing is charged yet: the Pix Automático subscription is phase 2.
// Where the database has no Premium yet (production before the migration),
// the call fails and every piece here shows nothing.

/** Her Premium, or undefined while it loads or where there is none to read. */
export function usePremium() {
  const q = useQuery({ queryKey: PREMIUM_KEY, queryFn: diary.premium, retry: false, staleTime: 60_000 });
  return { ...q, data: q.error ? undefined : q.data };
}

/** Premium shows to her once it is offered, or once she has had it. */
export function premiumVisible(p: DiaryPremium | undefined): boolean {
  return Boolean(p && (p.offer.open || p.state !== "none"));
}

const dayMonth = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { day: "2-digit", month: "long", timeZone: "UTC" });

const daysText = (n: number) => (n === 1 ? tr({ en: "1 day", pt: "1 dia" }) : tr({ en: `${n} days`, pt: `${n} dias` }));

/** What Premium brings (D6). The limit alert and the MEI calendar stay free. */
const FEATURES = [
  { icon: FileText, en: "Your MEI monthly revenue report, in PDF", pt: "Relatório mensal de receitas do MEI, em PDF" },
  { icon: CalendarClock, en: "Your yearly MEI declaration (DASN-SIMEI), prepared", pt: "Sua declaração anual do MEI (DASN-SIMEI), preparada" },
  { icon: PiggyBank, en: "How much to set aside each month for the DAS", pt: "Quanto separar por mês para o DAS" },
  { icon: TrendingUp, en: "Projections of your sales and of the MEI limit", pt: "Projeções do faturamento e do limite do MEI" },
  { icon: Download, en: "Your data exported, in PDF and spreadsheet", pt: "Seus dados exportados, em PDF e planilha" },
];

function priceLine(p: DiaryPremium): string | null {
  const { monthly_cents: m, annual_cents: a } = p.offer;
  if (!m) return null;
  return a
    ? tr({ en: `Then ${brl(m)} a month, or ${brl(a)} a year.`, pt: `Depois, ${brl(m)} por mês ou ${brl(a)} por ano.` })
    : tr({ en: `Then ${brl(m)} a month.`, pt: `Depois, ${brl(m)} por mês.` });
}

/** Profile > Diário Premium: what it brings, her trial, her state. */
export default function PremiumSection() {
  const premium = usePremium();
  if (premium.isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!premium.data) {
    return (
      <Card>
        <p className="text-sm text-muted-foreground">
          {premium.error ? diaryErrorText(premium.error) : tr({ en: "Premium is not available yet.", pt: "O Premium ainda não está disponível." })}
        </p>
        {premium.error && <Button variant="outline" onClick={() => void premium.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>}
      </Card>
    );
  }
  const p = premium.data;
  return (
    <div className="space-y-4">
      <StateCard p={p} />
      <Card labelledBy="premium-brings">
        <CardTitle id="premium-brings">{tr({ en: "What Premium brings", pt: "O que o Premium traz" })}</CardTitle>
        <ul className="space-y-2.5">
          {FEATURES.map((f) => (
            <li key={f.pt} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary">
                <f.icon size={16} aria-hidden="true" />
              </span>
              <span className="pt-1 text-sm">{tr(f)}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {tr({
            en: "Your diary, your reports and the MEI limit alert stay free.",
            pt: "Seu diário, seus relatórios e o alerta de limite do MEI continuam grátis.",
          })}
        </p>
      </Card>
    </div>
  );
}

function StateCard({ p }: { p: DiaryPremium }) {
  if (p.state === "trial" && p.until && p.days_left != null) {
    return (
      <Card labelledBy="premium-state" className={p.remind ? "border-2 border-gold/60" : ""}>
        <CardTitle id="premium-state" aside={<Sparkles size={18} className="text-gold" aria-hidden="true" />}>
          {tr({ en: "Your free trial", pt: "Seu período grátis" })}
        </CardTitle>
        <p className="text-base">
          {tr({
            en: `${daysText(p.days_left)} left, until ${dayMonth(p.until)}.`,
            pt: `Faltam ${daysText(p.days_left)}, até ${dayMonth(p.until)}.`,
          })}
        </p>
        <p className="text-sm text-muted-foreground">
          {tr({
            en: "At the end you will be able to subscribe by Pix Automático. Without a subscription, Premium stops and everything you recorded stays yours.",
            pt: "No fim, você poderá assinar por Pix Automático. Sem assinatura, o Premium para e tudo o que você registrou continua seu.",
          })}
        </p>
      </Card>
    );
  }
  if (p.state === "comp" && p.until) {
    return (
      <Card labelledBy="premium-state">
        <CardTitle id="premium-state" aside={<Gift size={18} className="text-gold" aria-hidden="true" />}>
          {tr({ en: "Premium, on us", pt: "Premium de presente" })}
        </CardTitle>
        <p className="text-base">
          {p.comp_campaign
            ? tr({
              en: `A reward from the ${p.comp_campaign} campaign, until ${dayMonth(p.until)}.`,
              pt: `Prêmio da campanha ${p.comp_campaign}, até ${dayMonth(p.until)}.`,
            })
            : tr({ en: `A gift from EmpowerFI, until ${dayMonth(p.until)}.`, pt: `Presente da EmpowerFI, até ${dayMonth(p.until)}.` })}
        </p>
        {!p.trial_used && (
          <p className="text-sm text-muted-foreground">
            {tr({
              en: "It does not use your free trial: that is still there for later.",
              pt: "Ele não gasta o seu período grátis: ele continua guardado para depois.",
            })}
          </p>
        )}
      </Card>
    );
  }
  if ((p.state === "active" || p.state === "grace") && p.until) {
    return (
      <Card labelledBy="premium-state">
        <CardTitle id="premium-state">{tr({ en: "Your subscription", pt: "Sua assinatura" })}</CardTitle>
        <p className="text-base">
          {p.state === "grace"
            ? tr({
              en: `The last Pix did not go through. Premium continues until ${dayMonth(p.until)} while we try again.`,
              pt: `O último Pix não foi pago. O Premium continua até ${dayMonth(p.until)} enquanto tentamos de novo.`,
            })
            : tr({ en: `Active until ${dayMonth(p.until)}.`, pt: `Ativa até ${dayMonth(p.until)}.` })}
        </p>
      </Card>
    );
  }
  // none or ended: the offer, if there is a trial to start.
  return (
    <Card labelledBy="premium-state">
      <CardTitle id="premium-state" aside={<Sparkles size={18} className="text-gold" aria-hidden="true" />}>
        {tr({ en: "Diário Premium", pt: "Diário Premium" })}
      </CardTitle>
      {p.state === "ended" && (
        <p className="text-sm text-muted-foreground">
          {tr({
            en: "Your Premium has ended. Everything you recorded is still here.",
            pt: "Seu Premium terminou. Tudo o que você registrou continua aqui.",
          })}
        </p>
      )}
      {p.offer.open && !p.trial_used && p.offer.trial_days > 0 ? <StartTrial p={p} /> : (
        p.offer.open && priceLine(p) && (
          <p className="text-sm text-muted-foreground">
            {tr({ en: "Subscription by Pix Automático is coming soon.", pt: "A assinatura por Pix Automático chega em breve." })}
          </p>
        )
      )}
    </Card>
  );
}

function StartTrial({ p }: { p: DiaryPremium }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => diary.startPremiumTrial(),
    onSuccess: (next) => {
      setError(null);
      queryClient.setQueryData(PREMIUM_KEY, next);
    },
    onError: (e) => setError(diaryErrorText(e)),
  });
  const price = priceLine(p);
  return (
    <div className="space-y-3">
      <p className="text-base">
        {tr({
          en: `Try it free for ${daysText(p.offer.trial_days)}. No card, no Pix: you only decide at the end.`,
          pt: `Experimente grátis por ${daysText(p.offer.trial_days)}. Sem cartão e sem Pix: você só decide no fim.`,
        })}
      </p>
      {price && <p className="text-sm text-muted-foreground">{price}</p>}
      <Button className="min-h-12 w-full" disabled={start.isPending} onClick={() => start.mutate()}>
        {start.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {tr({ en: `Start ${daysText(p.offer.trial_days)} free`, pt: `Começar ${daysText(p.offer.trial_days)} grátis` })}
      </Button>
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
    </div>
  );
}

/** On Today: from the trial's 23rd day, how long is left, linked to Premium. */
export function PremiumReminder() {
  const { data: p } = usePremium();
  if (!p || !p.remind || p.days_left == null || !p.until) return null;
  return (
    <Link to="/app/diario/perfil/premium"
      className="flex min-h-12 items-center gap-3 rounded-xl border-2 border-gold/60 bg-card px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Sparkles size={18} className="shrink-0 text-gold" aria-hidden="true" />
      <span>
        {p.days_left === 1
          ? tr({ en: "Your free Premium ends today.", pt: "Seu Premium grátis termina hoje." })
          : tr({
            en: `${daysText(p.days_left)} left of your free Premium, until ${dayMonth(p.until)}.`,
            pt: `Faltam ${daysText(p.days_left)} do seu Premium grátis, até ${dayMonth(p.until)}.`,
          })}
      </span>
    </Link>
  );
}
