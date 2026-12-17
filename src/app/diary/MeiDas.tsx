import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Copy, ExternalLink, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { useBusiness } from "./businessState";
import { formatCnpj } from "./cnpj";
import { brl, diary, diaryErrorText, type MeiDas as MeiDasData } from "./diary";
import { centsOrZero, monthName } from "./MeiReports";
import { usePremium } from "./Premium";
import { Bar, Card, CardTitle, MoreLink } from "./ui";

// Diário Premium, phase 3c (20270210): the DAS and the DASN on her calendar,
// with the official links, and the DAS reserve. Marking paid or sent and the
// notices are free for every MEI; the reserve is Premium (D6). Paying and
// declaring happen on the government's sites: the diary never sends anything.

const KEY = (businessId: string | undefined) => ["diary", "history", "mei-das", businessId ?? "first"] as const;

/** "21/12" and, when it is not obvious, the weekday: the due date moves off weekends. */
const shortDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  const day = d.toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  const weekday = d.toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { weekday: "long", timeZone: "UTC" });
  return `${day} (${weekday})`;
};
const ddmm = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");
const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("/");

function ExternalButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}<ExternalLink size={16} aria-hidden="true" />
      <span className="sr-only">{tr({ en: "(opens the government's site)", pt: "(abre o site do governo)" })}</span>
    </a>
  );
}

export default function MeiDas() {
  const id = useId();
  const { current } = useBusiness();
  const q = useQuery({ queryKey: KEY(current?.id), queryFn: diary.meiDas, retry: false });
  return (
    <Card labelledBy={`${id}-t`}>
      <CardTitle id={`${id}-t`}>{tr({ en: "DAS and DASN", pt: "DAS e DASN" })}</CardTitle>
      {q.isLoading ? <Skeleton className="h-40 w-full rounded-lg" /> : q.error ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">{diaryErrorText(q.error)}</p>
          <Button variant="outline" className="h-11" onClick={() => void q.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>
        </div>
      ) : q.data ? <DasBody d={q.data} /> : null}
    </Card>
  );
}

function DasBody({ d }: { d: MeiDasData }) {
  const qc = useQueryClient();
  const { current } = useBusiness();
  const premium = usePremium().data?.premium === true;
  const [copied, setCopied] = useState(false);
  const set = (next: MeiDasData) => qc.setQueryData(KEY(current?.id), next);
  const paid = useMutation({
    mutationFn: (p: { year: number; month: number; paid: boolean }) => diary.meiDasPaid(d.business_id, p.year, p.month, p.paid),
    onSuccess: set,
  });
  const sent = useMutation({
    mutationFn: (p: { year: number; sent: boolean }) => diary.meiDasnSent(d.business_id, p.year, p.sent),
    onSuccess: set,
  });
  const alerts = useMutation({
    mutationFn: (on: boolean) => diary.setMeiAlerts(on),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY(current?.id) }),
  });
  const n = d.next;
  const v = n.value;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d.cnpj);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* the CNPJ is shown beside the button: she can type it */ }
  };
  const err = paid.error ?? sent.error ?? alerts.error;
  const thisYear = Number(d.today.slice(0, 4));

  return (
    <div className="space-y-4">
      {d.overdue && (
        <div role="status" className="space-y-2 rounded-lg border border-alert/40 p-3 text-sm">
          <p>
            {tr({
              en: `The DAS of ${monthName(d.overdue.month)} fell due on ${ddmm(d.overdue.due_on)} and is not marked paid.`,
              pt: `O DAS de ${monthName(d.overdue.month)} venceu em ${ddmm(d.overdue.due_on)} e não está marcado como pago.`,
            })}{" "}
            {tr({ en: "Late, it is paid with a fine and interest: the PGMEI works them out.", pt: "Em atraso, ele sai com multa e juros: o PGMEI calcula." })}
          </p>
          <Button variant="outline" className="h-11" disabled={paid.isPending}
            onClick={() => paid.mutate({ year: d.overdue!.year, month: d.overdue!.month, paid: true })}>
            {tr({ en: "I already paid it", pt: "Já paguei" })}
          </Button>
        </div>
      )}

      <section aria-label={tr({ en: "Next DAS", pt: "Próximo DAS" })} className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-semibold first-letter:uppercase">{tr({ en: `DAS of ${monthName(n.month, n.year)}`, pt: `DAS de ${monthName(n.month, n.year)}` })}</p>
          {v?.total_cents != null && <p className="text-lg font-semibold tabular-nums">{brl(v.total_cents)}</p>}
        </div>
        <p className="text-sm">{tr({ en: "Due ", pt: "Vence em " })}<span className="tabular-nums">{shortDate(n.due_on)}</span></p>
        {v == null || v.total_cents == null ? (
          <p className="text-sm text-muted-foreground">
            {tr({ en: "Mark the CNPJ's activities above to see the value.", pt: "Marque as atividades do CNPJ acima para ver o valor." })}
          </p>
        ) : v.estimated && (
          <p className="text-sm text-muted-foreground">
            {tr({
              en: `Estimated with ${v.from_year}'s value: ${v.year}'s is not out yet. The PGMEI shows the exact amount.`,
              pt: `Estimado com o valor de ${v.from_year}: o de ${v.year} ainda não saiu. O PGMEI mostra o valor exato.`,
            })}
          </p>
        )}
        {n.paid_on ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="inline-flex items-center gap-1 text-sm font-semibold text-positive">
              <CircleCheck size={18} aria-hidden="true" />{tr({ en: `Paid on ${ddmm(n.paid_on)}`, pt: `Pago em ${ddmm(n.paid_on)}` })}
            </p>
            <Button variant="ghost" className="h-11" disabled={paid.isPending}
              onClick={() => paid.mutate({ year: n.year, month: n.month, paid: false })}>
              {tr({ en: "Unmark", pt: "Desmarcar" })}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <ExternalButton href={d.pgmei_url}>{tr({ en: "Get the DAS on the PGMEI", pt: "Gerar o DAS no PGMEI" })}</ExternalButton>
              <Button variant="outline" className="h-11 gap-2" onClick={() => void copy()}>
                <Copy size={16} aria-hidden="true" />
                {copied ? tr({ en: "CNPJ copied", pt: "CNPJ copiado" }) : tr({ en: "Copy the CNPJ", pt: "Copiar o CNPJ" })}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {tr({
                en: `On the PGMEI, type your CNPJ (${formatCnpj(d.cnpj)}), choose ${n.year} and the month, and pay by Pix, boleto or debit.`,
                pt: `No PGMEI, digite o seu CNPJ (${formatCnpj(d.cnpj)}), escolha ${n.year} e o mês, e pague por Pix, boleto ou débito.`,
              })}
            </p>
            <Button variant="outline" className="h-11 w-full" disabled={paid.isPending}
              onClick={() => paid.mutate({ year: n.year, month: n.month, paid: true })}>
              {paid.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
              {tr({ en: "I paid this DAS", pt: "Paguei este DAS" })}
            </Button>
          </>
        )}
      </section>

      {v?.total_cents != null && !n.paid_on && <Reserve d={d} total={v.total_cents} premium={premium} onSaved={set} />}

      {d.dasn && (
        <section aria-label="DASN-SIMEI" className="space-y-2 border-t border-border pt-3">
          <p className="font-semibold">{tr({ en: `DASN-SIMEI ${d.dasn.year}`, pt: `DASN-SIMEI ${d.dasn.year}` })}</p>
          {d.dasn.sent_on ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="inline-flex items-center gap-1 text-sm font-semibold text-positive">
                <CircleCheck size={18} aria-hidden="true" />{tr({ en: `Sent on ${ddmm(d.dasn.sent_on)}`, pt: `Enviada em ${ddmm(d.dasn.sent_on)}` })}
              </p>
              <Button variant="ghost" className="h-11" disabled={sent.isPending}
                onClick={() => sent.mutate({ year: d.dasn!.year, sent: false })}>
                {tr({ en: "Unmark", pt: "Desmarcar" })}
              </Button>
            </div>
          ) : d.dasn.year < thisYear ? (
            <>
              <p className="text-sm">
                {tr({ en: `Send it by ${ddmmyyyy(d.dasn.deadline)}, even with no sales.`, pt: `Envie até ${ddmmyyyy(d.dasn.deadline)}, mesmo sem vendas.` })}{" "}
                {tr({ en: "The diary prepares the numbers in the DASN card below.", pt: "O diário prepara os números no card da DASN, mais abaixo." })}
              </p>
              <div className="flex flex-wrap gap-2">
                <ExternalButton href={d.dasn_url}>{tr({ en: "Send on the government's site", pt: "Enviar no site do governo" })}</ExternalButton>
                <Button variant="outline" className="h-11" disabled={sent.isPending}
                  onClick={() => sent.mutate({ year: d.dasn!.year, sent: true })}>
                  {tr({ en: "I sent it", pt: "Já enviei" })}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tr({
                en: `From January, you send ${d.dasn.year}'s, by ${ddmmyyyy(d.dasn.deadline)}.`,
                pt: `A partir de janeiro, você envia a de ${d.dasn.year}, até ${ddmmyyyy(d.dasn.deadline)}.`,
              })}
            </p>
          )}
        </section>
      )}

      <section aria-label={tr({ en: "Notices", pt: "Avisos" })} className="space-y-1 border-t border-border pt-3">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={d.alerts.enabled} disabled={alerts.isPending}
            onChange={(e) => alerts.mutate(e.target.checked)} />
          {tr({ en: "Notify me before the DAS and the DASN fall due", pt: "Me avisar antes do DAS e da DASN vencerem" })}
        </label>
        {d.alerts.enabled && !d.alerts.has_device && (
          <p className="text-sm text-muted-foreground">
            {tr({ en: "Turn on notifications on this phone first.", pt: "Antes, ative as notificações neste celular." })}{" "}
            <Link to="/app/diario/perfil/lembretes" className="font-semibold text-accent underline-offset-4 hover:underline">
              {tr({ en: "Reminders", pt: "Lembretes" })}
            </Link>
          </p>
        )}
      </section>
      {err && <p role="alert" className="text-sm text-destructive">{diaryErrorText(err)}</p>}
    </div>
  );
}

function Reserve({ d, total, premium, onSaved }: { d: MeiDasData; total: number; premium: boolean; onSaved: (x: MeiDasData) => void }) {
  const id = useId();
  const [amount, setAmount] = useState("");
  const n = d.next;
  const cents = centsOrZero(amount);
  const save = useMutation({
    mutationFn: (sign: 1 | -1) => diary.meiDasReserve(d.business_id, n.year, n.month, sign * (cents ?? 0)),
    onSuccess: (x) => {
      setAmount("");
      onSaved(x);
    },
  });
  const done = n.reserved_cents >= total;
  return (
    <section aria-labelledby={`${id}-r`} className="space-y-2 border-t border-border pt-3">
      <p id={`${id}-r`} className="font-semibold">{tr({ en: "Reserve for the DAS", pt: "Reserva para o DAS" })}</p>
      {premium ? (
        <>
          <Bar share={n.reserved_cents / total} tone="positive"
            label={tr({ en: "Set aside for the DAS", pt: "Separado para o DAS" })}
            valueText={`${brl(n.reserved_cents)} / ${brl(total)}`} />
          <p className="text-sm">
            <span className="tabular-nums">{brl(n.reserved_cents)}</span>{tr({ en: " set aside of ", pt: " separados de " })}
            <span className="tabular-nums">{brl(total)}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {done
              ? tr({ en: "The DAS is covered. Now it is just paying it.", pt: "O DAS está coberto. Agora é só pagar." })
              : tr({
                  en: `Set aside ${brl(n.per_week_cents)} a week until ${ddmm(n.due_on)}.`,
                  pt: `Separe ${brl(n.per_week_cents)} por semana até ${ddmm(n.due_on)}.`,
                })}
          </p>
          <p className="text-xs text-muted-foreground">
            {tr({ en: "No money moves: it is a note of what you put aside.", pt: "Nenhum dinheiro se move: é a anotação do que você guardou." })}
          </p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (cents) save.mutate(1); }}>
            <div className="min-w-32 flex-1 space-y-1">
              <label htmlFor={`${id}-a`} className="text-sm font-medium">{tr({ en: "Amount", pt: "Valor" })}</label>
              <input id={`${id}-a`} inputMode="decimal" autoComplete="off" placeholder="0,00" value={amount}
                onChange={(e) => setAmount(e.target.value)} aria-invalid={cents === null}
                className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </div>
            <Button type="submit" className="h-11" disabled={!cents || save.isPending}>{tr({ en: "I set it aside", pt: "Separei" })}</Button>
            <Button type="button" variant="outline" className="h-11" disabled={!cents || save.isPending || n.reserved_cents === 0}
              onClick={() => save.mutate(-1)}>
              {tr({ en: "I took it out", pt: "Tirei" })}
            </Button>
          </form>
          {save.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(save.error)}</p>}
        </>
      ) : (
        <div className="flex items-start gap-2 rounded-lg bg-secondary p-3 text-sm">
          <Lock size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="space-y-1">
            <p>{tr({
              en: "With Premium, the diary tells you how much to set aside each week to have the DAS ready on the day.",
              pt: "Com o Premium, o diário mostra quanto separar por semana para ter o DAS pronto no dia.",
            })}</p>
            <MoreLink to="/app/diario/perfil/premium">{tr({ en: "See Premium", pt: "Conhecer o Premium" })}</MoreLink>
          </div>
        </div>
      )}
    </section>
  );
}
