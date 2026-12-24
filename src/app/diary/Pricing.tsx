import { useId, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, ExternalLink, Loader2, Lock, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { useBusiness } from "./businessState";
import { brl, diaryErrorText, parseReais } from "./diary";
import { type MarketRange, type PriceKind, type PricingContext, priceOf, pricingApi, type SavedPrice } from "./pricing";
import PricingTutorial from "./PricingTutorial";
import { Card, CardTitle, Money, MoreLink } from "./ui";

// Meu MEI > Preços (Diário Premium, 20270215100000): the prices she saved, and
// the assistant that works one out in four screens -- what it is, what one
// costs to make, her month (already filled in), and the price with the market
// range near her.

const contextKey = (b?: string) => ["diary", "pricing", "context", b ?? null] as const;
const listKey = (b?: string) => ["diary", "pricing", "list", b ?? null] as const;

interface Draft {
  id?: string;
  name: string;
  kind: PriceKind;
  unit: string;
  material: string;
  hoursPerJob: string;
  hoursPerDay: string;
  expenses: string;
  proLabore: string;
  das: string;
  sales: string;
  feePct: string;
  marginBps: number;
  price: string;
  market: MarketRange | null;
}

const MARGINS = [1000, 2000, 3000];
const reais = (cents: number | null | undefined) =>
  cents ? (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
const amount = (text: string) => (text.trim() === "" ? 0 : parseReais(text));
const number = (text: string) => {
  const n = Number(text.replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

function blank(): Draft {
  return {
    name: "", kind: "product", unit: "", material: "", hoursPerJob: "", hoursPerDay: "8",
    expenses: "", proLabore: "", das: "", sales: "", feePct: "", marginBps: 2000, price: "", market: null,
  };
}

function fromSaved(p: SavedPrice): Draft {
  return {
    ...blank(), id: p.id, name: p.name, kind: p.kind, unit: p.unit ?? "", material: reais(p.material_cents),
    hoursPerJob: p.hours ? String(p.hours).replace(".", ",") : "", price: reais(p.price_cents), market: p.market,
  };
}

/** Her month, filled in from the diary where she left it empty. */
function withMonth(d: Draft, c: PricingContext): Draft {
  return {
    ...d,
    expenses: d.expenses || reais(c.expenses_cents),
    proLabore: d.proLabore || reais(c.pro_labore_cents),
    das: d.das || reais(c.das_cents),
    sales: d.sales || reais(c.sales_cents),
    feePct: d.feePct || (c.fee_bps != null ? (c.fee_bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "0"),
  };
}

function resultOf(d: Draft, c: PricingContext) {
  return priceOf({
    kind: d.kind,
    material_cents: amount(d.material) ?? 0,
    hours_per_job: number(d.hoursPerJob) ?? 0,
    hours_per_day: number(d.hoursPerDay) ?? 0,
    days_per_week: c.open_days.length || 7,
    expenses_cents: amount(d.expenses) ?? 0,
    pro_labore_cents: amount(d.proLabore) ?? 0,
    das_cents: amount(d.das) ?? 0,
    sales_cents: amount(d.sales) ?? 0,
    fee_bps: Math.round((number(d.feePct) ?? 0) * 100),
    margin_bps: d.marginBps,
  });
}

export default function Pricing() {
  const { current } = useBusiness();
  const b = current?.id;
  const context = useQuery({ queryKey: contextKey(b), queryFn: () => pricingApi.context(b), enabled: !!b, retry: false });
  const list = useQuery({ queryKey: listKey(b), queryFn: () => pricingApi.list(b), enabled: !!b, retry: false });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(1);

  if (context.isLoading || list.isLoading || !b) return <Skeleton className="h-48 w-full rounded-xl" />;
  if (context.error || list.error || !context.data) {
    return (
      <Card>
        <p role="alert" className="text-sm text-destructive">{diaryErrorText(context.error ?? list.error)}</p>
        <Button variant="outline" className="h-11" onClick={() => { void context.refetch(); void list.refetch(); }}>
          {tr({ en: "Try again", pt: "Tentar de novo" })}
        </Button>
      </Card>
    );
  }
  const c = context.data;
  if (!c.premium) return <PremiumLock />;

  if (draft) {
    return (
      <Assistant key={draft.id ?? "new"} c={c} businessId={b} draft={draft} step={step}
        onChange={setDraft} onStep={setStep} onClose={() => { setDraft(null); setStep(1); }} />
    );
  }
  return <PriceList prices={list.data ?? []} businessId={b} onOpen={(d) => { setDraft(d); setStep(1); }} />;
}

function PremiumLock() {
  return (
    <Card>
      <div className="flex items-start gap-2 text-sm">
        <Lock size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="space-y-1">
          <p>{tr({ en: "The pricing assistant is part of Diário Premium.", pt: "O assistente de preços faz parte do Diário Premium." })}</p>
          <MoreLink to="/app/diario/premium">{tr({ en: "See Premium", pt: "Conhecer o Premium" })}</MoreLink>
        </div>
      </div>
    </Card>
  );
}

function BigButton({ icon: Icon, children, hint, onClick, disabled }: {
  icon: typeof Calculator; children: ReactNode; hint?: string; onClick: () => void; disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl border-2 border-gold bg-secondary px-4 py-2 text-left transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card">
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-base font-semibold">{children}</span>
        {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}

function PriceList({ prices, businessId, onOpen }: { prices: SavedPrice[]; businessId: string; onOpen: (d: Draft) => void }) {
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => pricingApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: listKey(businessId) }),
  });
  return (
    <div className="space-y-4">
      <PricingTutorial />
      <BigButton icon={Calculator} onClick={() => onOpen(blank())}>{tr({ en: "Work out a price", pt: "Calcular um preço" })}</BigButton>
      <Card labelledBy="prices-title">
        <CardTitle id="prices-title">{tr({ en: "My prices", pt: "Meus preços" })}</CardTitle>
        {prices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr({ en: "No price saved yet.", pt: "Nenhum preço salvo ainda." })}</p>
        ) : (
          <ul className="divide-y divide-border">
            {prices.map((p) => (
              <li key={p.id} className="flex items-center gap-2 py-2">
                <button type="button" onClick={() => onOpen(fromSaved(p))}
                  className="flex min-h-11 flex-1 items-center justify-between gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.name}</span>
                    {p.unit && <span className="block text-xs text-muted-foreground">{tr({ en: `per ${p.unit}`, pt: `por ${p.unit}` })}</span>}
                  </span>
                  <Money cents={p.price_cents} size="md" />
                </button>
                <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={remove.isPending}
                  aria-label={tr({ en: `Delete ${p.name}`, pt: `Apagar ${p.name}` })} onClick={() => remove.mutate(p.id)}>
                  <Trash2 size={18} aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {remove.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(remove.error)}</p>}
      </Card>
    </div>
  );
}

function Field({ label, value, onChange, money, inputMode = "decimal", autoFocus, suffix, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; money?: boolean;
  inputMode?: "decimal" | "text" | "numeric"; autoFocus?: boolean; suffix?: string; placeholder?: string;
}) {
  const id = useId();
  const bad = money && value.trim() !== "" && parseReais(value) === null;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        {money && <span className="text-sm text-muted-foreground" aria-hidden="true">R$</span>}
        <Input id={id} inputMode={inputMode} autoComplete="off" autoFocus={autoFocus} placeholder={money ? "0,00" : placeholder}
          className="h-12 font-ui tabular-nums" value={value} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)} />
        {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
            className={`h-12 rounded-lg border-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${value === o.value ? "border-gold bg-secondary" : "border-border bg-card"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Assistant({ c, businessId, draft: d, step, onChange, onStep, onClose }: {
  c: PricingContext; businessId: string; draft: Draft; step: number;
  onChange: (d: Draft) => void; onStep: (s: number) => void; onClose: () => void;
}) {
  const set = (p: Partial<Draft>) => onChange({ ...d, ...p });
  const service = d.kind === "service";
  const canGo = step === 1 ? d.name.trim().length > 0
    : step === 2 ? (service ? (number(d.hoursPerJob) ?? 0) > 0 && (number(d.hoursPerDay) ?? 0) > 0 && amount(d.material) !== null
      : (amount(d.material) ?? 0) > 0)
    : true;
  const next = () => {
    if (step === 2) onChange(withMonth(d, c));
    if (step === 3 && !d.price) {
      const r = resultOf(d, c);
      if (r.status === "ok") onChange({ ...d, price: reais(r.suggested_cents) });
    }
    onStep(step + 1);
  };
  const titles = [
    tr({ en: "What are you pricing?", pt: "O que você vai precificar?" }),
    service ? tr({ en: "What one job takes", pt: "O que um atendimento leva" }) : tr({ en: "What one costs you", pt: "Quanto custa fazer um" }),
    tr({ en: "Your month", pt: "O seu mês" }),
    tr({ en: "Your price", pt: "O seu preço" }),
  ];
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">{tr({ en: `Step ${step} of 4`, pt: `Passo ${step} de 4` })}</p>
        <h2 className="font-heading text-xl font-semibold">{titles[step - 1]}</h2>
      </div>
      {step === 1 && (
        <Card>
          <Field label={tr({ en: "Name", pt: "Nome" })} value={d.name} onChange={(v) => set({ name: v.slice(0, 80) })} inputMode="text" autoFocus />
          <Choice label={tr({ en: "It is", pt: "É um" })} value={d.kind} onChange={(v) => set({ kind: v })}
            options={[{ value: "product", label: tr({ en: "Product", pt: "Produto" }) }, { value: "service", label: tr({ en: "Service", pt: "Serviço" }) }]} />
          <Field label={tr({ en: "Unit of sale (optional)", pt: "Unidade de venda (opcional)" })} value={d.unit} inputMode="text"
            placeholder={tr({ en: "kg, dozen, hour…", pt: "kg, dúzia, hora…" })}
            onChange={(v) => set({ unit: v.slice(0, 30) })} />
        </Card>
      )}
      {step === 2 && (
        <Card>
          <Field money autoFocus label={service ? tr({ en: "Materials used in one job", pt: "Material usado em um atendimento" })
            : tr({ en: "Materials or purchase cost of one", pt: "Material ou custo de compra de um" })}
            value={d.material} onChange={(v) => set({ material: v })} />
          {service && (
            <>
              <Field label={tr({ en: "Hours one job takes", pt: "Horas de um atendimento" })} value={d.hoursPerJob} onChange={(v) => set({ hoursPerJob: v })} suffix="h" />
              <Field label={tr({ en: "Hours you work a day", pt: "Horas que você trabalha por dia" })} value={d.hoursPerDay} onChange={(v) => set({ hoursPerDay: v })} suffix="h" />
            </>
          )}
        </Card>
      )}
      {step === 3 && (
        <Card>
          <Field money label={tr({ en: "Business expenses a month", pt: "Despesas do negócio por mês" })} value={d.expenses} onChange={(v) => set({ expenses: v })} />
          <Field money label={tr({ en: "Your pró-labore", pt: "O seu pró-labore" })} value={d.proLabore} onChange={(v) => set({ proLabore: v })} />
          {c.das_cents != null && <Field money label="DAS" value={d.das} onChange={(v) => set({ das: v })} />}
          {!service && <Field money label={tr({ en: "What you sell a month", pt: "Quanto você vende por mês" })} value={d.sales} onChange={(v) => set({ sales: v })} />}
          <Field label={tr({ en: "Card fee", pt: "Taxa da maquininha" })} value={d.feePct} onChange={(v) => set({ feePct: v })} suffix="%" />
          <Choice label={tr({ en: "Margin", pt: "Margem" })} value={d.marginBps} onChange={(v) => set({ marginBps: v })}
            options={MARGINS.map((m) => ({ value: m, label: `${m / 100}%` }))} />
        </Card>
      )}
      {step === 4 && <Result c={c} businessId={businessId} d={d} set={set} onSaved={onClose} />}
      <div className="flex gap-2">
        <Button variant="outline" className="h-12 flex-1" onClick={() => (step === 1 ? onClose() : onStep(step - 1))}>
          {step === 1 ? tr({ en: "Cancel", pt: "Cancelar" }) : tr({ en: "Back", pt: "Voltar" })}
        </Button>
        {step < 4 && (
          <Button className="h-12 flex-1" disabled={!canGo} onClick={next}>{tr({ en: "Continue", pt: "Continuar" })}</Button>
        )}
      </div>
    </div>
  );
}

function Result({ c, businessId, d, set, onSaved }: {
  c: PricingContext; businessId: string; d: Draft; set: (p: Partial<Draft>) => void; onSaved: () => void;
}) {
  const qc = useQueryClient();
  const r = resultOf(d, c);
  const ok = r.status === "ok" ? r : null;
  const price = d.price;
  const priceCents = amount(price);
  const research = useMutation({
    mutationFn: () => pricingApi.research(d.name.trim(), d.kind, businessId),
    onSuccess: (x) => {
      set({ market: x.result });
      void qc.invalidateQueries({ queryKey: contextKey(businessId) });
    },
  });
  const save = useMutation({
    mutationFn: () => pricingApi.save({
      id: d.id, name: d.name.trim(), kind: d.kind, unit: d.unit.trim() || null,
      material_cents: amount(d.material) ?? 0, hours: d.kind === "service" ? number(d.hoursPerJob) : null,
      minimum_cents: ok?.minimum_cents ?? null, suggested_cents: ok?.suggested_cents ?? null,
      price_cents: priceCents ?? 0, market: d.market,
    }, businessId),
    onSuccess: (list) => {
      qc.setQueryData(listKey(businessId), list);
      onSaved();
    },
  });
  return (
    <>
      <Card>
        {ok ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm text-muted-foreground">{tr({ en: "Minimum", pt: "Mínimo" })}</p>
              <Money cents={ok.minimum_cents} />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">{tr({ en: `With ${d.marginBps / 100}% margin`, pt: `Com ${d.marginBps / 100}% de margem` })}</p>
              <Money cents={ok.suggested_cents} />
            </div>
          </div>
        ) : r.status === "costs_exceed_sales" ? (
          <p role="status" className="text-sm">
            {tr({
              en: "With what you sell today, the month's costs and your pró-labore are more than your sales. No price covers that: review them in the step before.",
              pt: "Com o que você vende hoje, as despesas do mês e o seu pró-labore passam das vendas. Nenhum preço cobre isso: reveja os números no passo anterior.",
            })}
          </p>
        ) : (
          <p role="status" className="text-sm">{tr({ en: "Fill in the steps before to see the price.", pt: "Preencha os passos anteriores para ver o preço." })}</p>
        )}
      </Card>

      <Market c={c} market={d.market} pending={research.isPending} error={research.error} onSearch={() => research.mutate()} />

      <Card>
        <Field money label={tr({ en: "The price you charge", pt: "O preço que você vai cobrar" })} value={price} onChange={(v) => set({ price: v })} />
        <Button className="h-12 w-full" disabled={!priceCents || save.isPending} onClick={() => save.mutate()}>
          {save.isPending && <Loader2 size={16} className="mr-2 animate-spin" aria-hidden="true" />}
          {tr({ en: "Save price", pt: "Salvar preço" })}
        </Button>
        {save.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(save.error)}</p>}
      </Card>
    </>
  );
}

function Market({ c, market, pending, error, onSearch }: {
  c: PricingContext; market: MarketRange | null; pending: boolean; error: unknown; onSearch: () => void;
}) {
  if (!c.city) {
    return (
      <Card>
        <p className="text-sm">{tr({ en: "Add your business's city to search prices near you.", pt: "Coloque a cidade do seu negócio para pesquisar preços perto de você." })}</p>
        <MoreLink to="/app/diario/perfil/negocio">{tr({ en: "Your business", pt: "O seu negócio" })}</MoreLink>
      </Card>
    );
  }
  if (market) {
    return (
      <Card labelledBy="market-title">
        <CardTitle id="market-title">{tr({ en: `Prices in ${c.city}`, pt: `Preços em ${c.city}` })}</CardTitle>
        {market.found && market.low_cents != null && market.high_cents != null ? (
          <>
            <p className="font-ui text-lg font-semibold tabular-nums">
              {brl(market.low_cents)} {tr({ en: "to", pt: "a" })} {brl(market.high_cents)}
              {market.unit && <span className="text-sm font-normal text-muted-foreground"> {tr({ en: `per ${market.unit}`, pt: `por ${market.unit}` })}</span>}
            </p>
            {market.typical_cents != null && (
              <p className="text-sm">{tr({ en: "Most common", pt: "Mais comum" })}: <span className="font-ui font-semibold tabular-nums">{brl(market.typical_cents)}</span></p>
            )}
            <ul className="space-y-1">
              {market.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer"
                    className="inline-flex min-h-8 items-center gap-1 text-sm text-muted-foreground underline underline-offset-2">
                    {s.title || new URL(s.url).hostname}
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm">{tr({ en: "No reliable prices found for this item near you.", pt: "Não achamos preços confiáveis para este item perto de você." })}</p>
        )}
      </Card>
    );
  }
  return (
    <div className="space-y-2">
      <BigButton icon={pending ? Loader2 : Search} onClick={onSearch} disabled={pending || c.research.left === 0}
        hint={tr({ en: `${c.research.left} of ${c.research.limit} searches left this month`, pt: `${c.research.left} de ${c.research.limit} pesquisas restantes este mês` })}>
        {pending ? tr({ en: "Searching…", pt: "Pesquisando…" }) : tr({ en: `Search prices in ${c.city}`, pt: `Pesquisar preços em ${c.city}` })}
      </BigButton>
      {error != null && <p role="alert" className="text-sm text-destructive">{diaryErrorText(error)}</p>}
    </div>
  );
}
