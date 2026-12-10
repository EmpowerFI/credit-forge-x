import { type FormEvent, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Loader2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tr } from "../i18n";
import { type BusinessProfile, BUSINESSES_KEY, diary, diaryErrorText, type DiaryBusiness, PROFILE_KEY } from "./diary";
import { businessLabel, useBusiness } from "./businessState";
import { FORMALIZATION, SINCE, UFS } from "./businessFields";

const card = "space-y-3 rounded-xl border border-border bg-card p-4";
const fieldClass =
  "h-11 w-full rounded-md border border-input bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What she sells: the app's categories when the list exists, as at enrolment. */
export function SectorField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const categories = useQuery({ queryKey: ["diary", "categories"], queryFn: diary.categories, staleTime: 60 * 60_000 });
  const listed = categories.data ?? [];
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{tr({ en: "What does it sell or do?", pt: "O que ele vende ou faz?" })}</Label>
      {listed.length > 0 ? (
        <select id={id} value={listed.some((c) => c.label === value) ? value : ""} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
          <option value="">{tr({ en: "Choose a category", pt: "Escolha uma categoria" })}</option>
          {listed.map((c) => <option key={c.slug} value={c.label}>{c.label}</option>)}
        </select>
      ) : (
        <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={80} className="h-11 text-base"
          disabled={categories.isLoading}
          placeholder={tr({ en: "e.g. cakes to order, hair salon", pt: "ex.: bolo por encomenda, salão de beleza" })} />
      )}
    </div>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: BUSINESSES_KEY });
    await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
  };
}

const EMPTY: BusinessProfile = { name: null, sector: null, city: null, state_uf: null, months_operating: null, formalization: null };

const profileOf = (b: DiaryBusiness): BusinessProfile => ({
  name: b.name, sector: b.sector, city: b.city, state_uf: b.state_uf, months_operating: b.months_operating, formalization: b.formalization,
});

/** Trimmed, with blanks as nothing, as the server keeps them. */
const cleaned = (p: BusinessProfile): BusinessProfile => ({
  ...p, name: p.name?.trim() || null, sector: p.sector?.trim() || null, city: p.city?.trim() || null,
});

/** A business's profile: its name, what it sells, where, for how long, and its CNPJ. */
function ProfileFields({ id, value, onChange, nameRequired }: {
  id: string; value: BusinessProfile; onChange: (p: BusinessProfile) => void; nameRequired: boolean;
}) {
  const set = (patch: Partial<BusinessProfile>) => onChange({ ...value, ...patch });
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>{tr({ en: "Name of the business", pt: "Nome do negócio" })}</Label>
        <Input id={`${id}-name`} value={value.name ?? ""} onChange={(e) => set({ name: e.target.value })} maxLength={60}
          required={nameRequired} autoFocus className="h-11 text-base" placeholder={tr({ en: "e.g. Ana's Cakes", pt: "ex.: Bolos da Ana" })} />
      </div>
      <SectorField id={`${id}-sector`} value={value.sector ?? ""} onChange={(sector) => set({ sector })} />
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <div className="space-y-2">
          <Label htmlFor={`${id}-city`}>{tr({ en: "City", pt: "Cidade" })}</Label>
          <Input id={`${id}-city`} value={value.city ?? ""} onChange={(e) => set({ city: e.target.value })} maxLength={80} className="h-11 text-base" />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-uf`}>{tr({ en: "State", pt: "Estado" })}</Label>
          <select id={`${id}-uf`} value={value.state_uf ?? ""} onChange={(e) => set({ state_uf: e.target.value || null })} className={fieldClass}>
            <option value="">—</option>
            {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-since`}>{tr({ en: "How long has it been running?", pt: "Há quanto tempo ele funciona?" })}</Label>
        <select id={`${id}-since`} value={value.months_operating === null ? "" : String(value.months_operating)}
          onChange={(e) => set({ months_operating: e.target.value ? Number(e.target.value) : null })} className={fieldClass}>
          {SINCE.map((o) => <option key={o.value || "none"} value={o.value}>{o.value ? o.label : tr({ en: "Choose", pt: "Escolha" })}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-cnpj`}>{tr({ en: "Does it have a CNPJ?", pt: "Ele tem CNPJ?" })}</Label>
        <select id={`${id}-cnpj`} value={value.formalization ?? ""}
          onChange={(e) => set({ formalization: (e.target.value || null) as BusinessProfile["formalization"] })} className={fieldClass}>
          <option value="">{tr({ en: "Choose", pt: "Escolha" })}</option>
          {FORMALIZATION.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </>
  );
}

/** A line under the name: what it sells and where. */
const summary = (b: DiaryBusiness) =>
  [b.name && b.sector ? b.sector : null, [b.city, b.state_uf].filter(Boolean).join("/") || null,
    b.is_first ? tr({ en: "first business", pt: "primeiro negócio" }) : null,
    b.archived ? tr({ en: "archived", pt: "arquivado" }) : null].filter(Boolean).join(" · ");

/** One business: its profile, edited in place; archived or brought back. */
function BusinessRow({ b }: { b: DiaryBusiness }) {
  const refresh = useRefresh();
  const [editing, setEditing] = useState(false);
  const [profile, setProfile] = useState<BusinessProfile>(() => profileOf(b));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh();
      setEditing(false);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(() => diary.updateBusiness(b.id, cleaned(profile)));
  };

  if (editing) {
    return (
      <li className="list-none">
      <form onSubmit={save} className="space-y-3 rounded-lg border border-border p-3">
        <ProfileFields id={`biz-${b.id}`} value={profile} onChange={setProfile} nameRequired={!b.is_first} />
        <div className="flex gap-2">
          <Button type="submit" className="h-11" disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {tr({ en: "Save", pt: "Salvar" })}
          </Button>
          <Button type="button" variant="ghost" className="h-11" onClick={() => { setProfile(profileOf(b)); setEditing(false); }}>
            {tr({ en: "Cancel", pt: "Cancelar" })}
          </Button>
        </div>
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </form>
      </li>
    );
  }

  return (
    <li className="space-y-1 rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`font-semibold ${b.archived ? "text-muted-foreground" : ""}`}>{businessLabel(b)}</p>
          <p className="text-xs text-muted-foreground">{summary(b)}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="icon" className="h-11 w-11" disabled={busy} onClick={() => { setProfile(profileOf(b)); setEditing(true); }}
            aria-label={tr({ en: `Edit ${businessLabel(b)}`, pt: `Editar ${businessLabel(b)}` })}>
            <Pencil size={18} aria-hidden="true" />
          </Button>
          {!b.is_first && (
            <Button variant="ghost" size="icon" className="h-11 w-11" disabled={busy}
              onClick={() => void run(() => diary.archiveBusiness(b.id, !b.archived))}
              aria-label={b.archived
                ? tr({ en: `Bring back ${businessLabel(b)}`, pt: `Reativar ${businessLabel(b)}` })
                : tr({ en: `Archive ${businessLabel(b)}`, pt: `Arquivar ${businessLabel(b)}` })}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" />
                : b.archived ? <ArchiveRestore size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}
            </Button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
    </li>
  );
}

function AddBusiness({ onAdded }: { onAdded: (b: DiaryBusiness) => void }) {
  const refresh = useRefresh();
  const { all } = useBusiness();
  const first = all.find((b) => b.is_first);
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<BusinessProfile>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const b = await diary.addBusiness(cleaned(profile));
      await refresh();
      setProfile(EMPTY);
      setOpen(false);
      onAdded(b);
    } catch (err) {
      setError(diaryErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button variant="outline" className="h-12 w-full gap-1.5" onClick={() => {
        // Most often in the same city as her first one.
        setProfile({ ...EMPTY, city: first?.city ?? null, state_uf: first?.state_uf ?? null });
        setOpen(true);
      }}>
        <Plus size={18} aria-hidden="true" />
        {tr({ en: "Add another business", pt: "Adicionar outro negócio" })}
      </Button>
    );
  }
  return (
    <form onSubmit={(e) => void add(e)} className="space-y-3 rounded-lg border border-border p-3">
      <ProfileFields id="biz-new" value={profile} onChange={setProfile} nameRequired />
      <div className="flex gap-2">
        <Button type="submit" className="h-11" disabled={busy || !profile.name?.trim()}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {tr({ en: "Add", pt: "Adicionar" })}
        </Button>
        <Button type="button" variant="ghost" className="h-11" onClick={() => setOpen(false)}>{tr({ en: "Cancel", pt: "Cancelar" })}</Button>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
    </form>
  );
}

/**
 * Under Perfil > Meus negócios: each business apart, so their money never
 * mixes (20270128). Today, History and Reports then show which one is open.
 */
export function BusinessList() {
  const { all, select } = useBusiness();
  return (
    <section className={card} aria-labelledby="businesses-title">
      <h2 id="businesses-title" className="font-heading text-lg font-semibold">{tr({ en: "My businesses", pt: "Meus negócios" })}</h2>
      <p className="text-sm text-muted-foreground">
        {tr({
          en: "Have more than one business? Add each one, with its own profile, opening days and pay goal, to record its sales and expenses apart. Your challenge counts a day when any of them is recorded.",
          pt: "Tem mais de um negócio? Adicione cada um, com perfil, dias de funcionamento e meta próprios, para anotar as vendas e os gastos separados. No desafio, o dia conta quando qualquer um deles é anotado.",
        })}
      </p>
      <ul className="space-y-2">
        {all.map((b) => <BusinessRow key={b.id} b={b} />)}
      </ul>
      <AddBusiness onAdded={(b) => select(b.id)} />
    </section>
  );
}
