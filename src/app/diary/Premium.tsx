import { useId, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, CalendarClock, Check, ChevronRight, Copy, Download, FileText, FlaskConical, Gift, Loader2, PiggyBank, Sparkles, TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import QrCode from "@/app/components/QrCode";
import { tr } from "../i18n";
import {
  brl, diary, diaryErrorText, type DiaryPremium, PREMIUM_KEY, type PremiumBillingAction, type PremiumCheckout, type PremiumPlan,
  type PremiumSimulation, type PremiumSubscription,
} from "./diary";
import { Card, CardTitle, MoreLink } from "./ui";

// Diário Premium (PLAN_PREMIUM.md): her trial and her state (phase 1,
// 20270206), and paying for it (phase 2, 20270212): monthly by Pix
// Automático, the year by one Pix, through diary-billing. Where the database
// has no Premium yet (production before the migration), the call fails and
// every piece here shows nothing.

/** Her Premium, or undefined while it loads or where there is none to read. */
export function usePremium() {
  const q = useQuery({
    queryKey: PREMIUM_KEY, queryFn: diary.premium, retry: false, staleTime: 60_000,
    // While a QR code is on her screen, look every few seconds for the payment.
    refetchInterval: (query) => (query.state.data?.checkout ? 4_000 : false),
  });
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
/** Diário Premium: from her profile, and from every "Conhecer o Premium". */
export function PremiumPage() {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <button type="button" onClick={() => {
        // Back to where she came from; opened straight from a link, to her profile.
        if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1); else navigate("/app/diario/perfil");
      }}
        className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft size={16} aria-hidden="true" />
        {tr({ en: "Back", pt: "Voltar" })}
      </button>
      <h1 className="sr-only">Diário Premium</h1>
      <PremiumSection />
    </div>
  );
}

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
  // A subscription paid ahead, for after her trial or gift, shows beside it.
  const paidAhead = p.subscription && (p.state === "trial" || p.state === "comp");
  return (
    <div className="space-y-4">
      {p.checkout ? <PixCheckout c={p.checkout} /> : <StateCard p={p} />}
      {paidAhead && p.subscription && !p.checkout && <SubscriptionCard p={p} sub={p.subscription} />}
      {(p.simulated || p.checkout?.simulated) && <Simulator p={p} />}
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
        {!p.subscription && (canSubscribe(p) ? <Subscribe p={p} primary={p.remind} /> : (
          <p className="text-sm text-muted-foreground">
            {tr({
              en: "At the end you will be able to subscribe by Pix Automático. Without a subscription, Premium stops and everything you recorded stays yours.",
              pt: "No fim, você poderá assinar por Pix Automático. Sem assinatura, o Premium para e tudo o que você registrou continua seu.",
            })}
          </p>
        ))}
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
      </Card>
    );
  }
  if ((p.state === "active" || p.state === "grace") && p.subscription) {
    return <SubscriptionCard p={p} sub={p.subscription} />;
  }
  if ((p.state === "active" || p.state === "grace") && p.until) {
    return (
      <Card labelledBy="premium-state">
        <CardTitle id="premium-state">{tr({ en: "Your subscription", pt: "Sua assinatura" })}</CardTitle>
        <p className="text-base">{tr({ en: `Active until ${dayMonth(p.until)}.`, pt: `Ativa até ${dayMonth(p.until)}.` })}</p>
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
        canSubscribe(p) && <Subscribe p={p} primary />
      )}
    </Card>
  );
}

const PLAN_NAME: Record<PremiumPlan, { en: string; pt: string }> = {
  monthly: { en: "Monthly", pt: "Mensal" },
  annual: { en: "Yearly", pt: "Anual" },
};

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(tr({ en: "en-GB", pt: "pt-BR" }), { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Whether any plan can be bought now (needs 20270212). */
function canSubscribe(p: DiaryPremium): boolean {
  return Boolean(p.offer.open && p.can_subscribe && (p.can_subscribe.monthly || p.can_subscribe.annual));
}

/** Subscribe, cancel, refund, simulate: diary-billing answers with her Premium, which replaces it here. */
function useBilling() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (body: PremiumBillingAction) => diary.premiumBilling(body),
    onSuccess: (next) => {
      setError(null);
      queryClient.setQueryData(PREMIUM_KEY, next);
    },
    onError: (e) => setError(diaryErrorText(e)),
  });
  return { run, error };
}

/** Choosing a plan and getting its Pix. Starts as one button: the choice opens on a tap. */
function Subscribe({ p, primary, label }: { p: DiaryPremium; primary?: boolean; label?: string }) {
  const plans = (["monthly", "annual"] as const).filter((plan) =>
    p.can_subscribe?.[plan] && (plan === "monthly" ? p.offer.monthly_cents : p.offer.annual_cents));
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<PremiumPlan>(plans[0] ?? "monthly");
  const [document, setDocument] = useState("");
  const { run, error } = useBilling();
  const docId = useId();
  if (!plans.length) return null;

  if (!open) {
    return (
      <Button variant={primary ? "default" : "outline"} className="min-h-12 w-full" onClick={() => setOpen(true)}>
        {label ?? tr({ en: "Subscribe to Premium", pt: "Assinar o Premium" })}
      </Button>
    );
  }
  const m = p.offer.monthly_cents ?? 0;
  const a = p.offer.annual_cents ?? 0;
  const saving = m * 12 - a;
  const digits = document.replace(/\D/g, "");
  const needsDocument = !p.has_payer;
  const ready = !needsDocument || digits.length === 11 || digits.length === 14;

  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      if (ready) run.mutate({ action: "subscribe", plan, ...(needsDocument ? { document: digits } : {}) });
    }}>
      <fieldset className="space-y-2">
        <legend className="sr-only">{tr({ en: "Plan", pt: "Plano" })}</legend>
        {plans.map((option) => (
          <label key={option}
            className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-4 py-3 ${plan === option ? "border-2 border-gold bg-secondary" : "border border-border bg-card"}`}>
            <input type="radio" name="premium-plan" value={option} checked={plan === option} onChange={() => setPlan(option)}
              className="h-4 w-4 accent-[hsl(var(--primary))]" />
            <span className="flex-1">
              <span className="block font-semibold">{tr(PLAN_NAME[option])}</span>
              <span className="text-sm text-muted-foreground">
                {option === "monthly"
                  ? tr({ en: `${brl(m)} a month`, pt: `${brl(m)} por mês` })
                  : tr({ en: `${brl(a)} a year`, pt: `${brl(a)} por ano` })}
              </span>
            </span>
            {option === "annual" && saving > 0 && (
              <span className="shrink-0 rounded-full bg-card px-2 py-1 text-xs font-semibold text-accent">
                {tr({ en: `Save ${brl(saving)}`, pt: `Economize ${brl(saving)}` })}
              </span>
            )}
          </label>
        ))}
      </fieldset>
      {needsDocument && (
        <div className="space-y-1.5">
          <Label htmlFor={docId}>{tr({ en: "CPF or CNPJ of who pays", pt: "CPF ou CNPJ de quem paga" })}</Label>
          <Input id={docId} inputMode="numeric" autoComplete="off" value={document} maxLength={18}
            onChange={(e) => setDocument(e.target.value)} className="h-12 text-base" />
        </div>
      )}
      <Button type="submit" className="min-h-12 w-full" disabled={!ready || run.isPending}>
        {run.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {tr({ en: "Get the Pix", pt: "Gerar o Pix" })}
      </Button>
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
    </form>
  );
}

/** The QR code she pays, until it is paid (the page looks every few seconds) or expires. */
function PixCheckout({ c }: { c: PremiumCheckout }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(c.pix_payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* no clipboard: the code is on screen to select */ }
  };
  return (
    <Card labelledBy="premium-pix" className="border-2 border-gold/60">
      <CardTitle id="premium-pix">
        {c.plan === "monthly"
          ? tr({ en: "Subscribe by Pix Automático", pt: "Assinar por Pix Automático" })
          : tr({ en: "Pay the year by Pix", pt: "Pagar o ano por Pix" })}
      </CardTitle>
      <p className="font-heading text-3xl tabular-nums">{brl(c.price_cents)}</p>
      <p className="text-sm">
        {c.plan === "monthly"
          ? tr({
            en: `Pays ${dayMonth(c.starts_on)} to ${dayMonth(c.paid_until)} and authorizes the monthly charge. Cancel whenever you want.`,
            pt: `Paga de ${dayMonth(c.starts_on)} a ${dayMonth(c.paid_until)} e autoriza a cobrança mensal. Cancele quando quiser.`,
          })
          : tr({
            en: `Premium from ${dayMonth(c.starts_on)} to ${dayMonth(c.paid_until)}.`,
            pt: `Premium de ${dayMonth(c.starts_on)} a ${dayMonth(c.paid_until)}.`,
          })}
      </p>
      <p className="text-sm font-semibold">{tr({ en: `Charged by ${c.payee}`, pt: `Cobrança feita por ${c.payee}` })}</p>
      <QrCode value={c.pix_payload} label={tr({ en: "Pix QR code", pt: "QR Code Pix" })} className="mx-auto w-56" />
      <Button variant="outline" className="min-h-12 w-full" onClick={() => void copy()}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? tr({ en: "Copied", pt: "Copiado" }) : tr({ en: "Copy the Pix code", pt: "Copiar o código Pix" })}
      </Button>
      <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
        {tr({ en: `Waiting for the payment, until ${timeOf(c.expires_at)}`, pt: `Esperando o pagamento, até ${timeOf(c.expires_at)}` })}
      </p>
    </Card>
  );
}

/** What she pays: when it charges next, or until when it lasts; cancel; her 7 days to have it back; receipts. */
function SubscriptionCard({ p, sub }: { p: DiaryPremium; sub: PremiumSubscription }) {
  const { run, error } = useBilling();
  const [confirm, setConfirm] = useState<"cancel" | "refund" | null>(null);
  const failed = p.state === "grace" && sub.failed;
  const plan = `${tr(PLAN_NAME[sub.plan])} · ${brl(sub.price_cents)}`;
  const daysLeft = p.state === "active" ? p.days_left ?? 0 : 0;
  const renewable = !sub.renews && daysLeft <= 30 && canSubscribe(p);
  // The monthly price went down (20270214): she keeps hers unless she moves, with one new Pix.
  const lower = p.offer.monthly_cents;
  const canSwitch = sub.renews && sub.plan === "monthly" && p.state === "active" && !p.checkout
    && Boolean(p.can_subscribe?.monthly) && lower != null && lower < sub.price_cents;

  return (
    <Card labelledBy="premium-sub" className={failed ? "border-2 border-gold/60" : ""}>
      <CardTitle id="premium-sub" aside={<span className="text-sm font-semibold text-muted-foreground">{plan}</span>}>
        {tr({ en: "Your subscription", pt: "Sua assinatura" })}
      </CardTitle>
      {failed && p.until ? (
        <p className="text-base" role="status">
          {tr({
            en: `The Pix of ${brl(sub.price_cents)} did not go through. Leave the amount in your account: we try again until ${dayMonth(p.until)}.`,
            pt: `O Pix de ${brl(sub.price_cents)} não foi pago. Deixe o valor na conta: tentamos de novo até ${dayMonth(p.until)}.`,
          })}
        </p>
      ) : sub.starts_on && (p.state === "trial" || p.state === "comp") ? (
        <p className="text-base">
          {tr({ en: `Paid. It starts on ${dayMonth(sub.starts_on)}.`, pt: `Paga. Começa em ${dayMonth(sub.starts_on)}.` })}
        </p>
      ) : sub.renews && sub.next_charge_on ? (
        <p className="text-base">
          {tr({ en: `Next charge on ${dayMonth(sub.next_charge_on)}.`, pt: `Próxima cobrança em ${dayMonth(sub.next_charge_on)}.` })}
        </p>
      ) : (
        <p className="text-base">
          {tr({ en: `Premium until ${dayMonth(sub.paid_until)}. It does not renew.`, pt: `Premium até ${dayMonth(sub.paid_until)}. Não renova.` })}
        </p>
      )}

      {renewable && (
        <Subscribe p={p} primary={sub.plan === "annual"}
          label={sub.plan === "annual" ? tr({ en: "Renew Premium", pt: "Renovar o Premium" }) : tr({ en: "Subscribe again", pt: "Assinar de novo" })} />
      )}

      {canSwitch && lower != null && (
        <Button className="min-h-11 w-full" disabled={run.isPending}
          onClick={() => run.mutate({ action: "subscribe", plan: "monthly" })}>
          {run.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {tr({ en: `Switch to ${brl(lower)} a month`, pt: `Mudar para ${brl(lower)} por mês` })}
        </Button>
      )}

      {confirm ? (
        <div className="space-y-2 rounded-xl bg-secondary p-3">
          <p className="text-sm font-semibold">
            {confirm === "refund"
              ? tr({ en: `Get ${brl(sub.price_cents)} back? Premium ends today.`, pt: `Receber ${brl(sub.price_cents)} de volta? O Premium termina hoje.` })
              : tr({
                en: `Cancel? Nothing more is charged and Premium lasts until ${dayMonth(sub.paid_until)}.`,
                pt: `Cancelar? Nada mais será cobrado e o Premium continua até ${dayMonth(sub.paid_until)}.`,
              })}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="min-h-11" onClick={() => setConfirm(null)} disabled={run.isPending}>
              {tr({ en: "Back", pt: "Voltar" })}
            </Button>
            <Button className="min-h-11" disabled={run.isPending}
              onClick={() => run.mutate({ action: confirm }, { onSuccess: () => setConfirm(null) })}>
              {run.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {confirm === "refund" ? tr({ en: "Get it back", pt: "Receber de volta" }) : tr({ en: "Cancel", pt: "Cancelar" })}
            </Button>
          </div>
        </div>
      ) : (
        (sub.refund_until || sub.renews) && (
          <div className="flex flex-wrap gap-x-4">
            {sub.refund_until ? (
              <Button variant="ghost" className="min-h-10 px-0" onClick={() => setConfirm("refund")}>
                {tr({ en: `Changed your mind? Get it back until ${dayMonth(sub.refund_until)}`, pt: `Desistiu? Receba de volta até ${dayMonth(sub.refund_until)}` })}
              </Button>
            ) : (
              <Button variant="ghost" className="min-h-10 px-0" onClick={() => setConfirm("cancel")}>
                {tr({ en: "Cancel subscription", pt: "Cancelar assinatura" })}
              </Button>
            )}
          </div>
        )
      )}
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
      <Payments p={p} />
    </Card>
  );
}

/** Her receipts, folded away. */
function Payments({ p }: { p: DiaryPremium }) {
  const list = p.payments ?? [];
  if (!list.length) return null;
  const status = (s: string) =>
    s === "received" ? tr({ en: "Paid", pt: "Pago" }) : s === "refunded" ? tr({ en: "Refunded", pt: "Devolvido" }) : tr({ en: "Not paid", pt: "Não pago" });
  return (
    <details className="group">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-semibold">
        <ChevronRight size={16} className="transition-transform group-open:rotate-90" aria-hidden="true" />
        {tr({ en: "Payments", pt: "Pagamentos" })}
      </summary>
      <ul className="divide-y divide-border text-sm">
        {list.map((x, i) => (
          <li key={i} className="flex items-center justify-between gap-3 py-2">
            <span>
              <span className="block">{x.paid_on ? dayMonth(x.paid_on) : x.due_on ? dayMonth(x.due_on) : ""}</span>
              <span className="text-muted-foreground">{status(x.status)}</span>
            </span>
            <span className="flex items-center gap-3">
              {x.receipt_url && (
                <a href={x.receipt_url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
                  {tr({ en: "Receipt", pt: "Comprovante" })}
                </a>
              )}
              {x.invoice?.url ? (
                <a href={x.invoice.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
                  {tr({ en: "Invoice", pt: "Nota fiscal" })}
                </a>
              ) : x.invoice?.number ? (
                <span className="text-muted-foreground">{tr({ en: "Invoice", pt: "Nota" })} {x.invoice.number}</span>
              ) : null}
              <span className="font-ui font-semibold tabular-nums">{x.amount_cents != null ? brl(x.amount_cents) : ""}</span>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Dev only: what a bank would do, for the simulated subscription (Asaas's sandbox cannot do Pix Automático). */
function Simulator({ p }: { p: DiaryPremium }) {
  const { run, error } = useBilling();
  const sub = p.subscription;
  const actions: [PremiumSimulation, string][] = p.checkout
    ? [["pay", "Banco pagou o Pix"], ...(p.checkout.plan === "monthly" ? [["bank_refuses", "Pagou, mas o banco recusou a autorização"] as [PremiumSimulation, string]] : [])]
    : sub?.renews
      ? [["to_due_day", "Ir para o dia da cobrança"], ["charge_paid", "Cobrança paga"], ["charge_fails", "Cobrança falhou (sem saldo)"], ["bank_cancels", "Cancelou no app do banco"]]
      : [];
  if (!actions.length) return null;
  return (
    <Card labelledBy="premium-sim" className="border-2 border-dashed border-border">
      <CardTitle id="premium-sim" aside={<FlaskConical size={18} aria-hidden="true" />}>Simulador (só no dev)</CardTitle>
      <div className="grid gap-2">
        {actions.map(([what, label]) => (
          <Button key={what} variant="outline" className="min-h-11 justify-start" disabled={run.isPending}
            onClick={() => run.mutate({ action: "simulate", what })}>
            {label}
          </Button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
    </Card>
  );
}

/** Starting her trial, from Profile or from Today: one tap, no payment details (D1). */
function useStartTrial() {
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
  return { start, error };
}

/** Whether she can start a trial now: offered, never used, with days to give. */
export function canStartTrial(p: DiaryPremium | undefined): p is DiaryPremium {
  return Boolean(p && p.offer.open && !p.trial_used && p.offer.trial_days > 0 && !p.premium);
}

function StartTrial({ p }: { p: DiaryPremium }) {
  const { start, error } = useStartTrial();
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

const LATER_KEY = "empowerfi.premium.later";
const LATER_DAYS = 7;

function laterActive(today: string | undefined): boolean {
  try {
    const until = localStorage.getItem(LATER_KEY);
    return Boolean(until && today && until >= today);
  } catch {
    return false;
  }
}

const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** A quiet line on Today that opens Diário Premium. */
function TodayLink({ icon: Icon, strong, children }: { icon: typeof Sparkles; strong?: boolean; children: ReactNode }) {
  return (
    <Link to="/app/diario/premium"
      className={`flex min-h-12 items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${strong ? "border-2 border-gold/60" : "border border-border"}`}>
      <Icon size={18} className="shrink-0 text-gold" aria-hidden="true" />
      <span className="flex-1">{children}</span>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

/**
 * On Today (her review in dev, 17/12/2026: Premium was too hidden in Profile):
 * the offer with a one-tap "Ativar Premium grátis" while she can start a
 * trial; once she has Premium, how long it lasts, a tap from the details.
 * "Agora não" puts the offer away for a week on this device.
 */
export function PremiumOnToday({ today }: { today?: string }) {
  const { data: p } = usePremium();
  const [later, setLater] = useState(() => laterActive(today));
  const { start, error } = useStartTrial();
  if (!p) return null;

  if (p.state === "trial" && p.until && p.days_left != null) {
    return (
      <TodayLink icon={Sparkles} strong={p.remind}>
        {p.days_left === 1
          ? tr({ en: "Your free Premium ends today.", pt: "Seu Premium grátis termina hoje." })
          : tr({
            en: `Free Premium: ${daysText(p.days_left)} left, until ${dayMonth(p.until)}.`,
            pt: `Premium grátis: faltam ${daysText(p.days_left)}, até ${dayMonth(p.until)}.`,
          })}
      </TodayLink>
    );
  }
  if (p.state === "comp" && p.until) {
    return (
      <TodayLink icon={Gift}>
        {p.comp_campaign
          ? tr({ en: `You won Premium until ${dayMonth(p.until)}!`, pt: `Você ganhou Premium até ${dayMonth(p.until)}!` })
          : tr({ en: `Premium, on us, until ${dayMonth(p.until)}.`, pt: `Premium de presente até ${dayMonth(p.until)}.` })}
      </TodayLink>
    );
  }
  if (p.state === "grace" && p.until && p.subscription?.failed !== false) {
    return (
      <TodayLink icon={Sparkles} strong>
        {tr({ en: "The last Pix for Premium did not go through.", pt: "O último Pix do Premium não foi pago." })}
      </TodayLink>
    );
  }
  if (!canStartTrial(p) || later) return null;

  const putAway = () => {
    try {
      if (today) localStorage.setItem(LATER_KEY, plusDays(today, LATER_DAYS - 1));
    } catch { /* private mode: it just shows again */ }
    setLater(true);
  };

  return (
    <Card labelledBy="premium-today" className="border-2 border-gold/60">
      <CardTitle id="premium-today" aside={<Sparkles size={18} className="text-gold" aria-hidden="true" />}>
        {tr({ en: `Diário Premium free for ${daysText(p.offer.trial_days)}`, pt: `Diário Premium grátis por ${daysText(p.offer.trial_days)}` })}
      </CardTitle>
      <p className="text-sm">
        {tr({
          en: "Your MEI report in PDF, the DAS and projections of your sales. No card, no Pix.",
          pt: "Relatório do MEI em PDF, o DAS e projeções do seu faturamento. Sem cartão e sem Pix.",
        })}
      </p>
      <Button className="min-h-12 w-full" disabled={start.isPending} onClick={() => start.mutate()}>
        {start.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {tr({ en: "Activate free Premium", pt: "Ativar Premium grátis" })}
      </Button>
      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <MoreLink to="/app/diario/premium">{tr({ en: "What it includes", pt: "O que inclui" })}</MoreLink>
        <Button variant="ghost" className="min-h-10" onClick={putAway}>{tr({ en: "Not now", pt: "Agora não" })}</Button>
      </div>
    </Card>
  );
}

/**
 * On Desafios: the milestones of her campaign that give Premium, as a reward
 * to reach (20270207). Nothing when none does.
 */
export function PremiumMilestones() {
  const { data: p } = usePremium();
  const milestones = p?.milestones ?? [];
  if (!milestones.length) return null;
  return (
    <Card labelledBy="premium-milestones">
      <CardTitle id="premium-milestones" aside={<Gift size={18} className="text-gold" aria-hidden="true" />}>
        {tr({ en: "Extra reward: Diário Premium", pt: "Prêmio extra: Diário Premium" })}
      </CardTitle>
      <ul className="space-y-2">
        {milestones.map((m) => (
          <li key={m.code} className="flex items-center justify-between gap-3 rounded-lg bg-secondary px-3 py-2 text-sm">
            <span>
              <span className="block font-medium">{m.title}</span>
              <span className="text-muted-foreground">
                {tr({
                  en: `${daysText(m.threshold_days)} recorded: ${daysText(m.days)} of Premium`,
                  pt: `${daysText(m.threshold_days)} registrados: ${daysText(m.days)} de Premium`,
                })}
              </span>
            </span>
            {m.earned ? (
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-positive">
                <Check size={16} aria-hidden="true" />{tr({ en: "Won", pt: "Ganhou" })}
              </span>
            ) : (
              <span className="shrink-0 font-ui font-semibold tabular-nums">+{m.days}d</span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
