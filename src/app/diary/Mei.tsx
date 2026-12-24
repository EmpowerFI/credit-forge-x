import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { tr } from "../i18n";
import { BusinessSwitcher } from "./business";
import { useBusiness } from "./businessState";
import { type Activity, cnpjValid, CnpjNotFound, formatCnae, formatCnpj, lookupCnpj, onlyDigits } from "./cnpj";
import { brl, diary, diaryErrorText, type DiaryMei, type MeiFiscalInput } from "./diary";
import MeiDas, { MeiAlertsToggle } from "./MeiDas";
import MeiReports from "./MeiReports";
import MeiTutorial from "./MeiTutorial";
import Pricing from "./Pricing";
import { Bar, Card, CardTitle } from "./ui";

// Meu MEI (20270208, PLAN_PREMIUM.md phase 3a): her business's CNPJ data and
// the MEI limit. Free (D6). The Premium reports build on what is saved here.

export const meiKey = (businessId: string | undefined, year?: number) =>
  ["diary", "history", "mei", businessId ?? "first", year ?? "now"] as const;

/** The chosen business's MEI year, or undefined where there is none to read. */
export function useMei(enabled = true) {
  const { current } = useBusiness();
  const q = useQuery({
    queryKey: meiKey(current?.id), queryFn: () => diary.mei(), enabled, retry: false, staleTime: 60_000,
  });
  return { ...q, data: q.error ? undefined : q.data };
}

const ACTIVITIES: { value: Activity; label: { en: string; pt: string }; hint: { en: string; pt: string } }[] = [
  { value: "comercio", label: { en: "Retail", pt: "Comércio" }, hint: { en: "Resells goods", pt: "Revende mercadorias" } },
  { value: "industria", label: { en: "Manufacturing", pt: "Indústria" }, hint: { en: "Makes what it sells", pt: "Fabrica o que vende" } },
  { value: "servicos", label: { en: "Services", pt: "Serviços" }, hint: { en: "Provides services", pt: "Presta serviços" } },
];

const MONTHS = (locale: string) =>
  Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, i, 15)).toLocaleDateString(locale, { month: "short", timeZone: "UTC" }));

const dateBr = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

/** Profile > Meu MEI. */
/** Meu MEI, the fifth tab: most of Premium lives here (founder, 22/12/2026). */
export function MeiPage() {
  return (
    <div className="space-y-4">
      <h1 className="font-heading text-2xl font-semibold leading-tight">{tr({ en: "My MEI", pt: "Meu MEI" })}</h1>
      <MeiSection />
    </div>
  );
}

export default function MeiSection() {
  const { all, current } = useBusiness();
  const mei = useMei();
  return (
    <div className="space-y-4">
      {all.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{tr({ en: "Business:", pt: "Negócio:" })}</p>
          <BusinessSwitcher />
        </div>
      )}
      {mei.isLoading || !current ? <Skeleton className="h-64 w-full rounded-xl" /> : mei.error ? (
        <Card>
          <p role="alert" className="text-sm text-destructive">{diaryErrorText(mei.error)}</p>
          <Button variant="outline" className="h-11" onClick={() => void mei.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>
        </Card>
      ) : mei.data ? (
        mei.data.fiscal?.is_mei === true ? <MeiTabs key={current.id} m={mei.data} businessId={current.id} /> : (
          <OtherTabs key={current.id} m={mei.data} businessId={current.id} />
        )
      ) : null}
    </div>
  );
}

const TABS = [
  { value: "resumo", label: { en: "Overview", pt: "Resumo" } },
  { value: "declaracoes", label: { en: "Declarations", pt: "Declarações" } },
  { value: "precos", label: { en: "Prices", pt: "Preços" } },
  { value: "cadastro", label: { en: "Details", pt: "Cadastro" } },
] as const;
type Tab = (typeof TABS)[number]["value"];
/** Not a MEI: the details come first (that is where a new business says what it is), then prices. */
const OTHER_TABS = [TABS[3], TABS[2]] as const;

/** The tab in the URL (?aba=), so back works; the first of `tabs` is the default. */
function useTab(tabs: readonly { value: Tab }[]) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("aba");
  const first = tabs[0].value;
  const tab: Tab = tabs.some((t) => t.value === asked) ? (asked as Tab) : first;
  const go = (t: string, dasn?: number) => {
    const next = new URLSearchParams(params);
    if (t === first) next.delete("aba"); else next.set("aba", t);
    if (dasn) next.set("dasn", String(dasn)); else next.delete("dasn");
    setParams(next, { replace: true });
  };
  return [tab, go] as const;
}

function TabBar({ tabs }: { tabs: readonly { value: Tab; label: { en: string; pt: string } }[] }) {
  return (
    <TabsList className={`grid h-12 w-full rounded-xl bg-secondary p-1 ${tabs.length === 4 ? "grid-cols-4" : "grid-cols-2"}`}>
      {tabs.map((t) => (
        <TabsTrigger key={t.value} value={t.value} className="h-10 rounded-lg px-1 text-xs font-semibold sm:text-sm">{tr(t.label)}</TabsTrigger>
      ))}
    </TabsList>
  );
}

/** Not a MEI: no limit or DAS to follow, but prices and the details still apply. */
function OtherTabs({ m, businessId }: { m: DiaryMei; businessId: string }) {
  const [tab, go] = useTab(OTHER_TABS);
  return (
    <Tabs value={tab} onValueChange={(t) => go(t)} className="space-y-4">
      <TabBar tabs={OTHER_TABS} />
      <TabsContent value="cadastro" className="mt-0 space-y-4">
        {m.fiscal && (
          <Card>
            <p className="text-sm text-muted-foreground">
              {tr({
                en: "The diary tracks the limit only for a MEI. For other company types, talk to your accountant.",
                pt: "O controle de limite do diário é para MEI. Para outros enquadramentos, fale com seu contador.",
              })}
            </p>
          </Card>
        )}
        <FiscalForm key={`${businessId}-${m.fiscal?.updated_at ?? "new"}`} businessId={businessId} m={m} />
      </TabsContent>
      <TabsContent value="precos" className="mt-0 space-y-4">
        <Pricing />
      </TabsContent>
    </Tabs>
  );
}

/**
 * A MEI's page in four tabs, so each screen holds one job: the video and what to
 * watch and pay now (Resumo), the papers to make (Declarações), her prices
 * (Preços), and the CNPJ and notices (Cadastro). The tab lives in the URL (?aba=), so back works.
 */
function MeiTabs({ m, businessId }: { m: DiaryMei; businessId: string }) {
  const [tab, go] = useTab(TABS);
  return (
    <Tabs value={tab} onValueChange={(t) => go(t)} className="space-y-4">
      <TabBar tabs={TABS} />
      <TabsContent value="resumo" className="mt-0 space-y-4">
        <MeiTutorial />
        <LimitCard m={m} />
        <MeiDas onDeclarations={(y) => go("declaracoes", y)} />
      </TabsContent>
      <TabsContent value="declaracoes" className="mt-0 space-y-4">
        <MeiReports m={m} />
      </TabsContent>
      <TabsContent value="precos" className="mt-0 space-y-4">
        <Pricing />
      </TabsContent>
      <TabsContent value="cadastro" className="mt-0 space-y-4">
        <FiscalForm key={`${businessId}-${m.fiscal?.updated_at ?? "new"}`} businessId={businessId} m={m} />
        <MeiAlertsToggle />
      </TabsContent>
    </Tabs>
  );
}

function levelText(m: DiaryMei): string {
  switch (m.level) {
    case "near":
      return tr({
        en: "Careful: you have passed 80% of this year's limit.",
        pt: "Atenção: você já passou de 80% do limite do ano.",
      });
    case "over":
      return tr({
        en: "You are up to 20% above the limit. You will pay DAS on the excess and, from January, you can no longer be a MEI. Talk to an accountant.",
        pt: "Você passou do limite em até 20%. Vai pagar DAS sobre o excesso e, a partir de janeiro, deixa de ser MEI. Converse com um contador.",
      });
    case "far_over":
      return tr({
        en: "You are more than 20% above the limit. Leaving the MEI then counts from January (or from the opening). See an accountant as soon as you can.",
        pt: "Você passou do limite em mais de 20%. Nesse caso, a saída do MEI vale desde janeiro (ou desde a abertura). Procure um contador o quanto antes.",
      });
    default:
      return tr({ en: "You are within the limit.", pt: "Você está dentro do limite." });
  }
}

/** The year's revenue against the MEI limit, month by month underneath. */
function LimitCard({ m }: { m: DiaryMei }) {
  const share = m.limit_cents > 0 ? m.sales_cents / m.limit_cents : 0;
  const locale = tr({ en: "en-GB", pt: "pt-BR" });
  const months = MONTHS(locale);
  const alert = m.level !== "ok";
  return (
    <Card labelledBy="mei-limit" className={alert ? "border-2 border-alert/50" : ""}>
      <CardTitle id="mei-limit">{tr({ en: `MEI limit in ${m.year}`, pt: `Limite do MEI em ${m.year}` })}</CardTitle>
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-ui text-2xl font-semibold tabular-nums">{brl(m.sales_cents)}</span>
        <span className="text-sm text-muted-foreground">
          {tr({ en: `of ${brl(m.limit_cents)}`, pt: `de ${brl(m.limit_cents)}` })} · <span className="font-semibold tabular-nums">{Math.round(share * 100)}%</span>
        </span>
      </div>
      <Bar share={share} tone={alert ? "gold" : "positive"}
        label={tr({ en: "Share of the MEI limit used", pt: "Parte do limite do MEI já usada" })} />
      <p className={`flex items-start gap-2 text-sm ${alert ? "font-medium" : ""}`}>
        {alert && <AlertTriangle size={16} className="mt-0.5 shrink-0 text-alert" aria-hidden="true" />}
        <span>{levelText(m)}</span>
      </p>
      {m.proportional && m.fiscal?.opened_on && (
        <p className="text-sm text-muted-foreground">
          {tr({
            en: `Proportional limit: opened on ${dateBr(m.fiscal.opened_on)}.`,
            pt: `Limite proporcional: aberto em ${dateBr(m.fiscal.opened_on)}.`,
          })}
        </p>
      )}
      {m.shared_businesses > 1 && (
        <p className="text-sm text-muted-foreground">
          {tr({
            en: `Adds up the ${m.shared_businesses} businesses with this CNPJ.`,
            pt: `Soma os ${m.shared_businesses} negócios com este CNPJ.`,
          })}
        </p>
      )}
      <details className="text-sm">
        <summary className="min-h-10 cursor-pointer py-2 font-semibold text-accent">{tr({ en: "Month by month", pt: "Mês a mês" })}</summary>
        <table className="w-full">
          <caption className="sr-only">{tr({ en: "Revenue by month", pt: "Faturamento por mês" })}</caption>
          <tbody className="divide-y divide-border">
            {m.months.map((x) => (
              <tr key={x.month}>
                <th scope="row" className="py-1.5 text-left font-normal capitalize text-muted-foreground">{months[x.month - 1]}</th>
                <td className="py-1.5 text-right font-ui tabular-nums">{brl(x.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}

type Form = { cnpj: string; legal_name: string; cnae_code: string; cnae_text: string; opened_on: string; is_mei: boolean | null; activities: Activity[]; source: MeiFiscalInput["source"] };

const fromSaved = (m: DiaryMei): Form => ({
  cnpj: m.fiscal ? formatCnpj(m.fiscal.cnpj) : "",
  legal_name: m.fiscal?.legal_name ?? "",
  cnae_code: m.fiscal?.cnae_code ? formatCnae(m.fiscal.cnae_code) : "",
  cnae_text: m.fiscal?.cnae_text ?? "",
  opened_on: m.fiscal?.opened_on ?? "",
  is_mei: m.fiscal?.is_mei ?? null,
  activities: m.fiscal?.activities ?? [],
  source: m.fiscal?.source ?? "typed",
});

/** Her CNPJ: looked up in the registry, corrected by her, saved. */
function FiscalForm({ businessId, m }: { businessId: string; m: DiaryMei }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => fromSaved(m));
  const [open, setOpen] = useState(!m.fiscal);
  const [lookupNote, setLookupNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));

  const lookup = useMutation({
    mutationFn: () => lookupCnpj(form.cnpj),
    onSuccess: (d) => {
      setLookupNote(d.is_mei === false
        ? tr({ en: "Found. The registry says this CNPJ is not a MEI.", pt: "Encontrado. O cadastro diz que este CNPJ não é MEI." })
        : d.is_mei === null
          ? tr({ en: "Found. This source does not say whether it is a MEI: tick it below if it is.", pt: "Encontrado. Esta fonte não informa se é MEI: marque abaixo se for." })
          : tr({ en: "Found. Check the details and save.", pt: "Encontrado. Confira os dados e salve." }));
      set({
        legal_name: d.legal_name ?? "", cnae_code: d.cnae_code ? formatCnae(d.cnae_code) : "", cnae_text: d.cnae_text ?? "",
        opened_on: d.opened_on ?? "", is_mei: d.is_mei, activities: d.activities.length ? d.activities : form.activities, source: d.source,
      });
    },
    onError: (e) => setLookupNote(e instanceof CnpjNotFound
      ? tr({ en: "This CNPJ was not found in the registry. Check it, or fill in the details yourself.", pt: "Não encontramos este CNPJ no cadastro. Confira os números ou preencha os dados você mesma." })
      : tr({ en: "The registry did not answer now. Fill in the details yourself, or try again later.", pt: "O cadastro não respondeu agora. Preencha os dados você mesma ou tente de novo mais tarde." })),
  });

  const save = useMutation({
    mutationFn: () => diary.setFiscal(businessId, {
      cnpj: onlyDigits(form.cnpj), legal_name: form.legal_name || null, cnae_code: onlyDigits(form.cnae_code) || null,
      cnae_text: form.cnae_text || null, opened_on: form.opened_on || null, is_mei: form.is_mei,
      activities: form.activities, source: form.source,
    }),
    onSuccess: async (next) => {
      setError(null);
      queryClient.setQueryData(meiKey(businessId), next);
      await queryClient.invalidateQueries({ queryKey: ["diary", "businesses"] });
      await queryClient.invalidateQueries({ queryKey: ["diary", "history", "mei"] });
      setOpen(false);
    },
    onError: (e) => setError(diaryErrorText(e)),
  });

  const digits = onlyDigits(form.cnpj);
  const typedWrong = digits.length === 14 && !cnpjValid(digits);
  const toggle = (a: Activity) =>
    set({ activities: form.activities.includes(a) ? form.activities.filter((x) => x !== a) : [...form.activities, a] });

  if (m.fiscal && !open) {
    return (
      <Card labelledBy="mei-cnpj">
        <CardTitle id="mei-cnpj">{tr({ en: "CNPJ details", pt: "Dados do CNPJ" })}</CardTitle>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">CNPJ</dt><dd className="font-ui tabular-nums">{formatCnpj(m.fiscal.cnpj)}</dd>
          {m.fiscal.legal_name && <><dt className="text-muted-foreground">{tr({ en: "Name", pt: "Razão social" })}</dt><dd>{m.fiscal.legal_name}</dd></>}
          {m.fiscal.cnae_code && <><dt className="text-muted-foreground">CNAE</dt><dd>{formatCnae(m.fiscal.cnae_code)}{m.fiscal.cnae_text ? ` · ${m.fiscal.cnae_text}` : ""}</dd></>}
          {m.fiscal.opened_on && <><dt className="text-muted-foreground">{tr({ en: "Opened", pt: "Abertura" })}</dt><dd>{dateBr(m.fiscal.opened_on)}</dd></>}
          {m.fiscal.activities.length > 0 && (
            <><dt className="text-muted-foreground">{tr({ en: "Activity", pt: "Atividade" })}</dt>
              <dd>{m.fiscal.activities.map((a) => tr(ACTIVITIES.find((x) => x.value === a)!.label)).join(", ")}</dd></>
          )}
        </dl>
        <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>{tr({ en: "Edit", pt: "Editar" })}</Button>
      </Card>
    );
  }

  return (
    <Card labelledBy="mei-cnpj-form">
      <CardTitle id="mei-cnpj-form">{tr({ en: "Your business's CNPJ", pt: "O CNPJ do seu negócio" })}</CardTitle>
      {!m.fiscal && (
        <p className="text-sm text-muted-foreground">
          {tr({
            en: "With the CNPJ, the diary follows your MEI limit and prepares your reports.",
            pt: "Com o CNPJ, o diário acompanha o limite do MEI e prepara os seus relatórios.",
          })}
        </p>
      )}
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="space-y-2">
          <Label htmlFor={`${id}-cnpj`}>CNPJ</Label>
          <div className="flex gap-2">
            <Input id={`${id}-cnpj`} inputMode="numeric" autoComplete="off" placeholder="00.000.000/0000-00" className="h-12 flex-1 font-ui tabular-nums"
              value={form.cnpj} onChange={(e) => { set({ cnpj: formatCnpj(e.target.value), source: "typed" }); setLookupNote(null); }}
              aria-invalid={typedWrong} aria-describedby={`${id}-cnpj-note`} />
            <Button type="button" variant="outline" className="h-12 gap-1.5" disabled={!cnpjValid(digits) || lookup.isPending} onClick={() => lookup.mutate()}>
              {lookup.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
              {tr({ en: "Look up", pt: "Buscar" })}
            </Button>
          </div>
          <p id={`${id}-cnpj-note`} role="status" className={`text-sm ${typedWrong ? "text-destructive" : "text-muted-foreground"}`}>
            {typedWrong ? tr({ en: "This CNPJ is not valid. Check the numbers.", pt: "Este CNPJ não é válido. Confira os números." }) : lookupNote}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>{tr({ en: "Legal name", pt: "Razão social" })}</Label>
          <Input id={`${id}-name`} className="h-12" value={form.legal_name} maxLength={150} autoComplete="organization"
            onChange={(e) => set({ legal_name: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor={`${id}-cnae`}>{tr({ en: "Main CNAE", pt: "CNAE principal" })}</Label>
            <Input id={`${id}-cnae`} className="h-12 font-ui tabular-nums" inputMode="numeric" placeholder="0000-0/00" value={form.cnae_code}
              onChange={(e) => set({ cnae_code: e.target.value.replace(/[^\d\-/]/g, "").slice(0, 9) })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-opened`}>{tr({ en: "Opening date", pt: "Data de abertura" })}</Label>
            <Input id={`${id}-opened`} type="date" className="h-12" value={form.opened_on}
              onChange={(e) => set({ opened_on: e.target.value })} />
          </div>
        </div>
        {form.cnae_text && <p className="text-sm text-muted-foreground">{form.cnae_text}</p>}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{tr({ en: "What does the business do?", pt: "O que o negócio faz?" })}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {ACTIVITIES.map((a) => (
              <label key={a.value}
                className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-ring ${form.activities.includes(a.value) ? "border-accent bg-secondary" : "border-border"}`}>
                <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={form.activities.includes(a.value)} onChange={() => toggle(a.value)} />
                <span><span className="block font-semibold">{tr(a.label)}</span><span className="text-muted-foreground">{tr(a.hint)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={form.is_mei === true} onChange={(e) => set({ is_mei: e.target.checked })} />
          {tr({ en: "This CNPJ is a MEI", pt: "Este CNPJ é MEI" })}
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" className="h-12 flex-1" disabled={!cnpjValid(digits) || save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {tr({ en: "Save", pt: "Salvar" })}
          </Button>
          {m.fiscal && (
            <Button type="button" variant="ghost" className="h-12" onClick={() => { setForm(fromSaved(m)); setOpen(false); }}>
              {tr({ en: "Cancel", pt: "Cancelar" })}
            </Button>
          )}
        </div>
      </form>
      <p className="text-xs text-muted-foreground">
        {tr({
          en: "The lookup uses the Receita Federal's public CNPJ registry, through BrasilAPI, Minha Receita or CNPJá.",
          pt: "A busca usa o cadastro público de CNPJ da Receita Federal, pela BrasilAPI, pela Minha Receita ou pelo CNPJá.",
        })}
      </p>
    </Card>
  );
}

/** On Today: the MEI limit, once the year's revenue passes 80% of it. Free (D6). */
export function MeiLimitAlert() {
  const { current } = useBusiness();
  const { data: m } = useMei(current?.formalization === "mei");
  if (!m || m.fiscal?.is_mei !== true || m.level === "ok") return null;
  const pct = Math.round((m.sales_cents / m.limit_cents) * 100);
  return (
    <Link to="/app/diario/mei"
      className="flex min-h-12 items-center gap-3 rounded-xl border-2 border-alert/50 bg-card px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <AlertTriangle size={18} className="shrink-0 text-alert" aria-hidden="true" />
      <span className="flex-1">
        {m.level === "near"
          ? tr({ en: `You have used ${pct}% of this year's MEI limit.`, pt: `Você já usou ${pct}% do limite do MEI deste ano.` })
          : tr({ en: `You have passed this year's MEI limit (${pct}%).`, pt: `Você passou do limite do MEI deste ano (${pct}%).` })}
      </span>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
