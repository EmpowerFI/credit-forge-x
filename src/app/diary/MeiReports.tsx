import { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { useBusiness } from "./businessState";
import {
  brl, diary, diaryErrorText, type DasnDraft, type DiaryMei, type MeiActivity, type MeiReport, type MeiReportDraft, parseReais,
} from "./diary";
import { usePremium } from "./Premium";
import { Card, CardTitle, MoreLink } from "./ui";

// Diário Premium, phase 3b (20270209, PLAN_PREMIUM.md): the MEI's monthly
// gross revenue report and the DASN-SIMEI. Sales come from the diary by
// competência; she types how much had a nota fiscal (founder's choice A) and,
// with several activities, how the month splits. Making one is Premium;
// what she made stays hers to open and print (D7).

export const ACTIVITY_LABEL: Record<MeiActivity, { en: string; pt: string }> = {
  comercio: { en: "Retail (goods resold)", pt: "Revenda de mercadorias (comércio)" },
  industria: { en: "Manufactured goods sold", pt: "Venda de produtos industrializados (indústria)" },
  servicos: { en: "Services provided", pt: "Prestação de serviços" },
};
const ACTIVITY_SHORT: Record<MeiActivity, { en: string; pt: string }> = {
  comercio: { en: "Retail", pt: "Comércio" },
  industria: { en: "Manufacturing", pt: "Indústria" },
  servicos: { en: "Services", pt: "Serviços" },
};
const ORDER: MeiActivity[] = ["comercio", "industria", "servicos"];

const REPORTS_KEY = (businessId: string | undefined) => ["diary", "history", "mei-reports", businessId ?? "first"] as const;

export const monthName = (month: number, year?: number) => {
  const name = new Date(Date.UTC(2026, month - 1, 15)).toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "long", timeZone: "UTC" });
  return year ? tr({ en: `${name} ${year}`, pt: `${name} de ${year}` }) : name;
};

/** An amount she types; empty is zero. null when it is not an amount. */
export function centsOrZero(text: string): number | null {
  const t = text.trim();
  if (t === "" || /^0+([.,]0{0,2})?$/.test(t)) return 0;
  return parseReais(t);
}
const asText = (cents: number | undefined) => (cents ? (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");

/** The months she can report on: from the opening (or January) to this month. */
function monthsOf(year: number, m: DiaryMei): number[] {
  const [ty, tm] = m.today.split("-").map(Number);
  const opened = m.fiscal?.opened_on;
  const first = opened && Number(opened.slice(0, 4)) === year ? Number(opened.slice(5, 7)) : 1;
  const last = year === ty ? tm : 12;
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
}
function yearsOf(m: DiaryMei): number[] {
  const ty = Number(m.today.slice(0, 4));
  const oy = m.fiscal?.opened_on ? Number(m.fiscal.opened_on.slice(0, 4)) : ty - 1;
  const from = Math.max(oy, ty - 5);
  return Array.from({ length: ty - from + 1 }, (_, i) => ty - i);
}

/** Meu MEI, under the CNPJ: the monthly report, the DASN and what she made. Shown only for a MEI. */
export default function MeiReports({ m }: { m: DiaryMei }) {
  const premium = usePremium();
  const has = premium.data?.premium === true;
  return (
    <>
      <MonthReportCard m={m} premium={has} />
      <DasnCard m={m} premium={has} />
      <MadeReports />
    </>
  );
}

function PremiumLock() {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-secondary p-3 text-sm">
      <Lock size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="space-y-1">
        <p>{tr({ en: "Making the report is part of Diário Premium.", pt: "Gerar o relatório faz parte do Diário Premium." })}</p>
        <MoreLink to="/app/diario/perfil/premium">{tr({ en: "See Premium", pt: "Conhecer o Premium" })}</MoreLink>
      </div>
    </div>
  );
}

function Select({ id, label, value, onChange, options }: {
  id: string; label: string; value: number; onChange: (v: number) => void; options: { value: number; label: string }[];
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function MoneyField({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const bad = centsOrZero(value) === null;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} inputMode="decimal" autoComplete="off" placeholder="0,00" value={value} onChange={(e) => onChange(e.target.value)}
        aria-invalid={bad} aria-describedby={bad || hint ? `${id}-hint` : undefined} className="h-11 text-base" />
      {(bad || hint) && (
        <p id={`${id}-hint`} className={`text-xs ${bad ? "text-destructive" : "text-muted-foreground"}`}>
          {bad ? tr({ en: "Type an amount, like 1.250,00.", pt: "Digite um valor, como 1.250,00." }) : hint}
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the month

function MonthReportCard({ m, premium }: { m: DiaryMei; premium: boolean }) {
  const id = useId();
  const { current } = useBusiness();
  const years = yearsOf(m);
  const [ty, tm] = m.today.split("-").map(Number);
  // Last month by default: the report is made once the month is over.
  const [year, setYear] = useState(tm === 1 ? ty - 1 : ty);
  const months = monthsOf(year, m);
  const [month, setMonth] = useState(tm === 1 ? 12 : tm - 1);
  const shown = months.includes(month) ? month : months[months.length - 1];
  const draft = useQuery({
    queryKey: ["diary", "history", "mei-draft", current?.id, year, shown],
    queryFn: () => diary.meiReportDraft(year, shown),
    enabled: shown !== undefined, retry: false,
  });

  return (
    <Card labelledBy={`${id}-t`}>
      <CardTitle id={`${id}-t`}>{tr({ en: "Monthly revenue report", pt: "Relatório mensal de receitas brutas" })}</CardTitle>
      <p className="text-sm text-muted-foreground">
        {tr({
          en: "The MEI fills it in every month and keeps it with the month's invoices. The diary brings the sales; you say how much had a nota fiscal.",
          pt: "O MEI preenche todo mês e guarda junto com as notas do mês. O diário traz as vendas; você diz quanto teve nota fiscal.",
        })}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Select id={`${id}-y`} label={tr({ en: "Year", pt: "Ano" })} value={year} onChange={setYear}
          options={years.map((y) => ({ value: y, label: String(y) }))} />
        <Select id={`${id}-m`} label={tr({ en: "Month", pt: "Mês" })} value={shown ?? 1} onChange={setMonth}
          options={months.map((mo) => ({ value: mo, label: monthName(mo).replace(/^./, (c) => c.toUpperCase()) }))} />
      </div>
      {shown === undefined ? null : draft.isLoading ? <Skeleton className="h-32 w-full rounded-lg" /> : draft.error ? (
        <p role="alert" className="text-sm text-destructive">{diaryErrorText(draft.error)}</p>
      ) : draft.data ? (
        <MonthForm key={`${year}-${shown}-${draft.data.saved?.generated_at ?? "new"}`} d={draft.data} premium={premium} />
      ) : null}
    </Card>
  );
}

function MonthForm({ d, premium }: { d: MeiReportDraft; premium: boolean }) {
  const id = useId();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { current } = useBusiness();
  const acts = ORDER.filter((a) => d.activities.includes(a));
  const single = acts.length === 1;
  const [totals, setTotals] = useState<Record<string, string>>(() =>
    Object.fromEntries(acts.map((a) => [a, asText(d.saved?.lines[a]?.total_cents ?? (single ? d.total_cents : 0))])));
  const [nf, setNf] = useState<Record<string, string>>(() =>
    Object.fromEntries(acts.map((a) => [a, asText(d.saved?.lines[a]?.with_nf_cents)])));

  // With several activities she types all but the last; the last is the rest
  // of the month, so the split always adds up to the month's sales.
  const last = acts[acts.length - 1];
  const typed = acts.slice(0, -1).reduce((s, a) => s + (centsOrZero(totals[a] ?? "") ?? 0), 0);
  const total = (a: MeiActivity) => (single ? d.total_cents : a === last ? d.total_cents - typed : centsOrZero(totals[a] ?? ""));
  const parsedOk = acts.every((a) => total(a) !== null && centsOrZero(nf[a] ?? "") !== null);
  const nfTooBig = acts.find((a) => (centsOrZero(nf[a] ?? "") ?? 0) > (total(a) ?? 0));
  const mismatch = !single && typed > d.total_cents;
  const stale = d.saved && d.saved.total_cents !== d.total_cents;

  const save = useMutation({
    mutationFn: () => diary.meiReportSave(current!.id, d.year, d.month, Object.fromEntries(acts.map((a) => [a, {
      ...(single ? {} : { total_cents: total(a) ?? 0 }), with_nf_cents: centsOrZero(nf[a] ?? "") ?? 0,
    }]))),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["diary", "history"] });
      navigate(`/app/diario/mei/relatorio/${r.id}`);
    },
  });

  if (acts.length === 0) {
    return <p className="text-sm">{diaryErrorText(new Error("mei_activity_required"))}</p>;
  }
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <p className="text-sm">
        {tr({ en: "Sales in the diary for ", pt: "Vendas no diário em " })}
        <span className="capitalize">{monthName(d.month, d.year)}</span>: <strong className="whitespace-nowrap tabular-nums">{brl(d.total_cents)}</strong>
      </p>
      {d.partial && (
        <p className="text-sm text-muted-foreground">
          {tr({ en: "This month is not over yet: the report shows the sales so far.", pt: "Este mês ainda não acabou: o relatório mostra as vendas até agora." })}
        </p>
      )}
      {d.saved && (
        <p className="text-sm">
          {stale
            ? tr({ en: "The month's sales changed since you made this report. Make it again to update it.", pt: "As vendas deste mês mudaram desde que você gerou o relatório. Gere de novo para atualizar." })
            : tr({ en: "You already made this report.", pt: "Você já gerou este relatório." })}{" "}
          <Link to={`/app/diario/mei/relatorio/${d.saved.id}`} className="font-semibold text-accent underline-offset-4 hover:underline">
            {tr({ en: "Open it", pt: "Abrir" })}
          </Link>
        </p>
      )}
      {acts.map((a) => {
        const t = total(a) ?? 0;
        const n = centsOrZero(nf[a] ?? "") ?? 0;
        return (
          <fieldset key={a} className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-semibold">{tr(ACTIVITY_SHORT[a])}</legend>
            {!single && a !== last && (
              <MoneyField id={`${id}-${a}-t`} label={tr({ en: "Sales in this activity", pt: "Vendas nesta atividade" })}
                value={totals[a] ?? ""} onChange={(v) => setTotals((s) => ({ ...s, [a]: v }))} />
            )}
            {!single && a === last && (
              <p className="text-sm">
                {tr({ en: "Sales in this activity (the rest of the month): ", pt: "Vendas nesta atividade (o restante do mês): " })}
                <strong className="whitespace-nowrap tabular-nums">{brl(Math.max(0, t))}</strong>
              </p>
            )}
            <MoneyField id={`${id}-${a}-nf`} label={tr({ en: "How much had a nota fiscal", pt: "Quanto teve nota fiscal" })}
              value={nf[a] ?? ""} onChange={(v) => setNf((s) => ({ ...s, [a]: v }))}
              hint={tr({ en: "Leave empty if you issued none.", pt: "Deixe vazio se não emitiu nenhuma." })} />
            <p className="text-sm text-muted-foreground">
              {tr({ en: "Without a nota: ", pt: "Sem nota: " })}<span className="tabular-nums">{brl(Math.max(0, t - n))}</span>
            </p>
          </fieldset>
        );
      })}
      {mismatch && (
        <p role="status" className="text-sm text-alert">
          {tr({
            en: `The activities add up to ${brl(typed)}, more than the month's ${brl(d.total_cents)}.`,
            pt: `As atividades somam ${brl(typed)}, mais que o total do mês (${brl(d.total_cents)}).`,
          })}
        </p>
      )}
      {nfTooBig && (
        <p role="status" className="text-sm text-alert">
          {tr({ en: "What had a nota cannot be more than the activity's sales.", pt: "O que teve nota não pode passar das vendas da atividade." })}
        </p>
      )}
      {save.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(save.error)}</p>}
      {premium ? (
        <Button type="submit" className="h-11 w-full gap-2" disabled={!parsedOk || mismatch || Boolean(nfTooBig) || save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileText aria-hidden="true" />}
          {d.saved ? tr({ en: "Make the report again", pt: "Gerar o relatório de novo" }) : tr({ en: "Make the report", pt: "Gerar o relatório" })}
        </Button>
      ) : <PremiumLock />}
    </form>
  );
}

// ------------------------------------------------------------------ the year

function DasnCard({ m, premium }: { m: DiaryMei; premium: boolean }) {
  const id = useId();
  const { current } = useBusiness();
  const years = yearsOf(m);
  const [ty, tm] = m.today.split("-").map(Number);
  // Until May the declaration due is last year's.
  const [year, setYear] = useState(() => (tm <= 5 && years.includes(ty - 1) ? ty - 1 : ty));
  const draft = useQuery({
    queryKey: ["diary", "history", "dasn-draft", current?.id, year],
    queryFn: () => diary.dasnDraft(year), retry: false,
  });
  return (
    <Card labelledBy={`${id}-t`}>
      <CardTitle id={`${id}-t`}>{tr({ en: "Yearly declaration (DASN-SIMEI)", pt: "Declaração anual (DASN-SIMEI)" })}</CardTitle>
      <p className="text-sm text-muted-foreground">
        {tr({
          en: "Every MEI sends it by 31 May with the year before's revenue. The diary prepares the numbers; you check them and send them on the government's site.",
          pt: "Todo MEI envia até 31 de maio com o faturamento do ano anterior. O diário prepara os números; você confere e envia no site do governo.",
        })}
      </p>
      <Select id={`${id}-y`} label={tr({ en: "Year", pt: "Ano" })} value={year} onChange={setYear}
        options={years.map((y) => ({ value: y, label: String(y) }))} />
      {draft.isLoading ? <Skeleton className="h-32 w-full rounded-lg" /> : draft.error ? (
        <p role="alert" className="text-sm text-destructive">{diaryErrorText(draft.error)}</p>
      ) : draft.data ? (
        <DasnForm key={`${year}-${draft.data.saved?.generated_at ?? "new"}`} d={draft.data} premium={premium} />
      ) : null}
    </Card>
  );
}

function DasnForm({ d, premium }: { d: DasnDraft; premium: boolean }) {
  const id = useId();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { current } = useBusiness();
  const single = d.activities.length === 1;
  const [icms, setIcms] = useState(() => asText(d.saved?.lines.icms_cents ?? d.icms_cents));
  const [employee, setEmployee] = useState<boolean | null>(d.saved?.lines.had_employee ?? null);
  const icmsCents = single ? d.icms_cents : centsOrZero(icms);
  const tooBig = icmsCents !== null && icmsCents > d.total_cents;
  const stale = d.saved && d.saved.total_cents !== d.total_cents;

  const save = useMutation({
    mutationFn: () => diary.dasnSave(current!.id, d.year, { icms_cents: icmsCents ?? 0, had_employee: employee === true }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["diary", "history"] });
      navigate(`/app/diario/mei/relatorio/${r.id}`);
    },
  });

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-3"><dt>{tr({ en: "Gross revenue in the year", pt: "Receita bruta do ano" })}</dt><dd className="font-semibold tabular-nums">{brl(d.total_cents)}</dd></div>
        <div className="flex justify-between gap-3"><dt>{tr({ en: "Deadline", pt: "Prazo" })}</dt><dd className="tabular-nums">{d.deadline.split("-").reverse().join("/")}</dd></div>
      </dl>
      {d.partial && (
        <p className="text-sm text-muted-foreground">
          {tr({ en: "This year is not over yet: these are the numbers so far.", pt: "Este ano ainda não acabou: estes são os números até agora." })}
        </p>
      )}
      {d.saved && (
        <p className="text-sm">
          {stale
            ? tr({ en: "The year's sales changed since you prepared it. Prepare it again to update it.", pt: "As vendas do ano mudaram desde que você preparou. Prepare de novo para atualizar." })
            : tr({ en: "You already prepared this declaration.", pt: "Você já preparou esta declaração." })}{" "}
          <Link to={`/app/diario/mei/relatorio/${d.saved.id}`} className="font-semibold text-accent underline-offset-4 hover:underline">
            {tr({ en: "Open it", pt: "Abrir" })}
          </Link>
        </p>
      )}
      {single ? (
        <p className="text-sm">
          {d.activities[0] === "servicos"
            ? tr({ en: "Your CNPJ only provides services: everything goes under services (ISS).", pt: "Seu CNPJ só presta serviços: tudo entra como serviços (ISS)." })
            : tr({ en: "Your CNPJ only sells goods: everything goes under retail and manufacturing (ICMS).", pt: "Seu CNPJ só vende mercadorias: tudo entra como comércio e indústria (ICMS)." })}
        </p>
      ) : (
        <>
          {d.months_missing.length > 0 && (
            <p role="status" className="text-sm text-alert">
              {tr({
                en: `Make (or update) the monthly report of ${d.months_missing.map((mo) => monthName(mo)).join(", ")} so the diary can split the year. Or type the split below.`,
                pt: `Gere (ou atualize) o relatório mensal de ${d.months_missing.map((mo) => monthName(mo)).join(", ")} para o diário separar o ano. Ou digite a divisão abaixo.`,
              })}
            </p>
          )}
          <MoneyField id={`${id}-icms`} label={tr({ en: "Of that, retail and manufacturing (ICMS)", pt: "Desse total, comércio e indústria (ICMS)" })}
            value={icms} onChange={setIcms}
            hint={tr({ en: "Added up from your monthly reports. Services are the rest.", pt: "Somado dos seus relatórios mensais. Serviços são o restante." })} />
          {tooBig && <p role="status" className="text-sm text-alert">{tr({ en: "This is more than the year's revenue.", pt: "Isso passa da receita do ano." })}</p>}
          {icmsCents !== null && !tooBig && (
            <p className="text-sm text-muted-foreground">
              {tr({ en: "Services (ISS): ", pt: "Serviços (ISS): " })}<span className="tabular-nums">{brl(d.total_cents - icmsCents)}</span>
            </p>
          )}
        </>
      )}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{tr({ en: "Did you have an employee in the year?", pt: "Você teve empregado no ano?" })}</legend>
        <div className="flex gap-4">
          {[true, false].map((v) => (
            <label key={String(v)} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" name={`${id}-emp`} className="h-4 w-4" checked={employee === v} onChange={() => setEmployee(v)} />
              {v ? tr({ en: "Yes", pt: "Sim" }) : tr({ en: "No", pt: "Não" })}
            </label>
          ))}
        </div>
      </fieldset>
      {save.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(save.error)}</p>}
      {premium ? (
        <Button type="submit" className="h-11 w-full gap-2" disabled={icmsCents === null || tooBig || employee === null || save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileText aria-hidden="true" />}
          {d.saved ? tr({ en: "Prepare it again", pt: "Preparar de novo" }) : tr({ en: "Prepare the DASN", pt: "Preparar a DASN" })}
        </Button>
      ) : <PremiumLock />}
    </form>
  );
}

// ------------------------------------------------------------------ what she made

export const reportTitle = (r: MeiReport) =>
  r.kind === "dasn"
    ? tr({ en: `DASN-SIMEI ${r.year}`, pt: `DASN-SIMEI ${r.year}` })
    : tr({ en: `Monthly report, ${monthName(r.month!, r.year)}`, pt: `Relatório mensal, ${monthName(r.month!, r.year)}` });

function MadeReports() {
  const id = useId();
  const { current } = useBusiness();
  const q = useQuery({ queryKey: REPORTS_KEY(current?.id), queryFn: diary.meiReports, retry: false });
  if (!q.data || q.data.length === 0) return null;
  return (
    <Card labelledBy={`${id}-t`}>
      <CardTitle id={`${id}-t`}>{tr({ en: "Your reports", pt: "Seus relatórios" })}</CardTitle>
      <ul className="divide-y divide-border">
        {q.data.map((r) => (
          <li key={r.id}>
            <Link to={`/app/diario/mei/relatorio/${r.id}`}
              className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="first-letter:uppercase">{reportTitle(r)}</span>
              <span className="whitespace-nowrap tabular-nums text-muted-foreground">{brl(r.total_cents)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {tr({ en: "They stay here for you to open and print, with or without Premium.", pt: "Eles ficam aqui para você abrir e imprimir, com ou sem Premium." })}
      </p>
    </Card>
  );
}
