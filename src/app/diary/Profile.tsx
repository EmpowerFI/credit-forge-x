import { type ReactNode, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Bell, Building2, ChevronRight, GraduationCap, Languages, Loader2, LogOut, ShieldCheck, Smartphone, Sparkles, Stamp, Store, UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { tr } from "../i18n";
import LanguageSwitch from "../i18n/LanguageSwitch";
import { diaryDb, useDiarySession } from "./db";
import { brl, diary, diaryErrorText, type DiaryProfile, MONTH_KEY, NEED_QUESTION, PROFILE_KEY, WEEKLY_TIP_PARKED } from "./diary";
import { AiReadingSwitch, OpenDays } from "./BusinessWeek";
import { BusinessSwitcher } from "./business";
import { useBusiness } from "./businessState";
import { BusinessList } from "./Businesses";
import Attestation from "./Attestation";
import DeleteAccount from "./DeleteAccount";
import { YourData } from "./ImpactChoice";
import { InstallSteps } from "./Install";
import { NeedForm } from "./Month";
import Notifications from "./Notifications";
import MeiSection from "./Mei";
import PremiumSection, { premiumVisible, usePremium } from "./Premium";
import { useInstall } from "./pwa";
import { useTour } from "./tour-steps";

const TIMES = Array.from({ length: 33 }, (_, i) => {
  const minutes = 6 * 60 + i * 30; // 06:00 to 22:00, every half hour
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

type Section = {
  slug: string;
  icon: typeof Bell;
  title: { en: string; pt: string };
  hint: { en: string; pt: string };
};

/** Her account, one row per kind of setting, in the order she is likely to need them. */
const ALL_SECTIONS: Section[] = [
  { slug: "premium", icon: Sparkles, title: { en: "Diário Premium", pt: "Diário Premium" }, hint: { en: "MEI reports, DAS and projections", pt: "Relatórios do MEI, DAS e projeções" } },
  { slug: "mei", icon: Building2, title: { en: "My MEI", pt: "Meu MEI" }, hint: { en: "CNPJ and the MEI limit", pt: "CNPJ e limite do MEI" } },
  { slug: "dados", icon: UserRound, title: { en: "My details", pt: "Meus dados" }, hint: { en: "Name and e-mail", pt: "Nome e e-mail" } },
  { slug: "atestado", icon: Stamp, title: { en: "Engagement attestation", pt: "Atestado de engajamento" }, hint: { en: "Your days of diary and your business's journey", pt: "Seus dias de diário e a jornada do negócio" } },
  { slug: "negocio", icon: Store, title: { en: "My businesses", pt: "Meus negócios" }, hint: { en: "Businesses, opening days and pay goal", pt: "Negócios, dias de funcionamento e meta" } },
  { slug: "lembretes", icon: Bell, title: { en: "Reminders", pt: "Lembretes" }, hint: { en: "Time and notifications", pt: "Horários e notificações" } },
  { slug: "instalar", icon: Smartphone, title: { en: "Install the app", pt: "Instalar aplicativo" }, hint: { en: "Add to the home screen", pt: "Adicionar à tela inicial" } },
  { slug: "privacidade", icon: ShieldCheck, title: { en: "Privacy and data", pt: "Privacidade e dados" }, hint: { en: "Sharing and your account", pt: "Compartilhamento e sua conta" } },
  { slug: "assistente", icon: Sparkles, title: { en: "Financial assistant", pt: "Assistente financeiro" }, hint: { en: "Weekly readings by AI", pt: "Leituras da semana por IA" } },
  { slug: "ajuda", icon: GraduationCap, title: { en: "Help and tutorial", pt: "Ajuda e tutorial" }, hint: { en: "Learn to use the diary", pt: "Aprenda a usar o diário" } },
  { slug: "idioma", icon: Languages, title: { en: "Language", pt: "Idioma" }, hint: { en: "English", pt: "Português" } },
];

/** The assistant only sets the weekly tip, so it goes with it. */
const SECTIONS = ALL_SECTIONS.filter((s) => !(WEEKLY_TIP_PARKED && s.slug === "assistente"));

const card = "space-y-3 rounded-xl border border-border bg-card p-4";

function useProfile() {
  return useQuery({ queryKey: [...PROFILE_KEY, "reminders"], queryFn: diary.profile });
}

function SignOut() {
  const queryClient = useQueryClient();
  return (
    <button type="button"
      className="flex min-h-12 w-full items-center gap-3 rounded-xl px-4 text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => void diaryDb.auth.signOut().then(() => queryClient.removeQueries({ queryKey: ["diary"] }))}>
      <LogOut size={18} aria-hidden="true" />
      {tr({ en: "Sign out", pt: "Sair da conta" })}
    </button>
  );
}

/**
 * Her profile, opened from her initial at the top: settings that used to
 * share the Lembretes tab, each on its own screen (design review, December 2026).
 */
export default function Profile() {
  const { section } = useParams();
  const profile = useProfile();
  const { session } = useDiarySession();
  // Premium's row shows once it is offered, or once she has had it (20270206).
  const premium = usePremium();
  const sections = SECTIONS.filter((s) => s.slug !== "premium" || premiumVisible(premium.data));

  if (section) {
    if (section === "premium" && premium.isLoading) return <Skeleton className="h-40 w-full rounded-xl" />;
    const s = sections.find((x) => x.slug === section);
    if (!s) return <Navigate to="/app/diario/perfil" replace />;
    return (
      <div className="space-y-4">
        <Link to="/app/diario/perfil"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft size={16} aria-hidden="true" />
          {tr({ en: "Profile", pt: "Perfil" })}
        </Link>
        <h1 className="font-heading text-2xl font-semibold leading-tight">{tr(s.title)}</h1>
        {profile.data ? <SectionBody slug={s.slug} profile={profile.data} email={session?.user.email ?? ""} /> : <Skeleton className="h-40 w-full rounded-xl" />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold leading-tight">{profile.data?.name || tr({ en: "Profile", pt: "Perfil" })}</h1>
        <p className="text-sm text-muted-foreground">{tr({ en: "My EmpowerFI account", pt: "Minha conta EmpowerFI" })}</p>
      </div>
      <nav aria-label={tr({ en: "Profile", pt: "Perfil" })} className="rounded-xl border border-border bg-card">
        <ul className="divide-y divide-border">
          {sections.map((s) => (
            <li key={s.slug}>
              <Link to={`/app/diario/perfil/${s.slug}`} data-tour={s.slug === "ajuda" ? "tour-link" : s.slug === "lembretes" ? "reminder" : undefined}
                className="flex min-h-16 items-center gap-3 px-4 py-2 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring first:rounded-t-xl">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                  <s.icon size={18} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{tr(s.title)}</span>
                  <span className="block text-sm text-muted-foreground">{tr(s.hint)}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="rounded-xl border border-border bg-card"><SignOut /></div>
    </div>
  );
}

function SectionBody({ slug, profile, email }: { slug: string; profile: DiaryProfile; email: string }) {
  switch (slug) {
    case "premium":
      return <PremiumSection />;
    case "mei":
      return <MeiSection />;
    case "dados":
      return <Details profile={profile} email={email} />;
    case "negocio":
      return <Business profile={profile} />;
    case "atestado":
      return <Attestation name={profile.name} />;
    case "lembretes":
      return <ReminderSettings profile={profile} />;
    case "instalar":
      return <InstallSection />;
    case "privacidade":
      return (
        <div className="space-y-4">
          <YourData profile={profile} />
          <DeleteAccount />
        </div>
      );
    case "assistente":
      return (
        <section className={card}>
          <AiReadingSwitch profile={profile} />
        </section>
      );
    case "ajuda":
      return <Help />;
    case "idioma":
      return (
        <section className={`${card} flex items-center justify-between gap-3 space-y-0`}>
          <span className="text-sm text-muted-foreground">{tr({ en: "Language of the diary", pt: "Idioma do diário" })}</span>
          <LanguageSwitch variant="pill" />
        </section>
      );
    default:
      return null;
  }
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="break-words font-medium">{children}</p>
    </div>
  );
}

function Details({ profile, email }: { profile: DiaryProfile; email: string }) {
  return (
    <section className={card}>
      <Row label={tr({ en: "Name", pt: "Nome" })}>{profile.name || "—"}</Row>
      <Row label={tr({ en: "E-mail", pt: "E-mail" })}>{email || "—"}</Row>
      <p className="text-xs text-muted-foreground">
        {tr({
          en: "You sign in with a code sent to this e-mail. To delete your account, go to Privacy and data.",
          pt: "Você entra com um código enviado para este e-mail. Para excluir a sua conta, vá em Privacidade e dados.",
        })}
      </p>
    </section>
  );
}

/** Her opening days and her pay goal: what her week and her month are measured against. */
function Business({ profile }: { profile: DiaryProfile }) {
  const month = useQuery({ queryKey: MONTH_KEY, queryFn: diary.month });
  const [editing, setEditing] = useState(false);
  const { all, current } = useBusiness();
  const need = month.data?.monthly_need_cents ?? null;
  return (
    <div className="space-y-4">
      {/* Each business opens on its own days and pays her its own goal (20270128):
          the one chosen on Today comes first; her list follows. */}
      {all.length > 1 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{tr({ en: "Settings of:", pt: "Ajustes de:" })}</p>
          <BusinessSwitcher />
        </div>
      )}
      <OpenDays profile={current ?? profile} />
      <section className={card} aria-labelledby="goal-title">
        <h2 id="goal-title" className="font-heading text-lg font-semibold">{tr({ en: "My pay goal", pt: "Minha meta de remuneração" })}</h2>
        <p className="text-sm text-muted-foreground">{tr(NEED_QUESTION)}</p>
        {month.isLoading ? <Skeleton className="h-12 w-full" /> : editing || need === null ? (
          <NeedForm current={need} onDone={() => setEditing(false)} onLater={need === null ? undefined : () => setEditing(false)} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <span className="font-ui text-2xl font-semibold tabular-nums">{brl(need)}</span>
            <Button variant="outline" className="h-12" onClick={() => setEditing(true)}>{tr({ en: "Adjust my goal", pt: "Ajustar minha meta" })}</Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {tr({
            en: "It is a goal, not an expense: the diary shows how much of it your business has reached in the month.",
            pt: "É uma meta, não um gasto: o diário mostra quanto dela o seu negócio já alcançou no mês.",
          })}
        </p>
      </section>
      <BusinessList />
    </div>
  );
}

/** On or off, and at what time -- saved as she changes them -- and notifications on this phone. */
function ReminderSettings({ profile }: { profile: DiaryProfile }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = profile.reminders?.enabled ?? true;
  const at = profile.reminders?.remind_at ?? "19:00";

  const save = async (enabled: boolean, time: string) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await diary.setReminders(enabled, time);
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      setSaved(true);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className={card} aria-labelledby="reminder-title">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 id="reminder-title" className="font-heading text-lg font-semibold">{tr({ en: "Daily reminder", pt: "Lembrete diário" })}</h2>
            <p className="text-sm text-muted-foreground">
              {on ? tr({ en: `On · every day at ${at}`, pt: `Ligado · todo dia às ${at}` }) : tr({ en: "Off", pt: "Desligado" })}
            </p>
          </div>
          <Switch id="reminders-on" aria-labelledby="reminder-title" checked={on} disabled={busy} onCheckedChange={(v) => void save(v, at)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="reminders-time">{tr({ en: "Time", pt: "Horário" })}</Label>
          <select id="reminders-time" value={at} disabled={!on || busy} onChange={(e) => void save(on, e.target.value)}
            className="h-12 w-full rounded-lg border border-input bg-card px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
            {(TIMES.includes(at) ? TIMES : [at, ...TIMES]).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {busy
            ? <span className="inline-flex items-center gap-2"><Loader2 className="animate-spin" size={16} aria-hidden="true" />{tr({ en: "Saving…", pt: "Salvando…" })}</span>
            : saved ? tr({ en: "Saved ✅", pt: "Salvo ✅" }) : null}
        </p>
        {error && <p role="alert" className="font-medium text-destructive">{error}</p>}
      </section>
      <Notifications remindersOn={on} />
    </div>
  );
}

function InstallSection() {
  const { installed } = useInstall();
  return (
    <section className={`${card} text-sm`}>
      {installed
        ? <p>{tr({ en: "The diary is already on this phone's home screen.", pt: "O diário já está na tela de início deste celular." })}</p>
        : <InstallSteps />}
    </section>
  );
}

function Help() {
  const tour = useTour();
  return (
    <div className="space-y-4">
      <section className={`${card} text-sm`}>
        <p>{tr({
          en: "The tutorial shows, screen by screen, how to note your day, read your month and follow your challenge.",
          pt: "O tutorial mostra, tela a tela, como anotar o seu dia, ler o seu mês e acompanhar o seu desafio.",
        })}</p>
        <Button className="h-12 w-full" onClick={tour.start}>
          <GraduationCap aria-hidden="true" />
          {tr({ en: "See the tutorial", pt: "Ver o tutorial" })}
        </Button>
      </section>
    </div>
  );
}
