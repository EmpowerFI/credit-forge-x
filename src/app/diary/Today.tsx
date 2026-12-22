import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, ChevronDown, CircleCheck, ClipboardCheck, CreditCard, Loader2, Minus, NotebookPen, Pencil, Plus, QrCode, Ticket, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RewardCard } from "./Campaigns";
import { AiNotice } from "./BusinessWeek";
import { ImpactAsk } from "./ImpactChoice";
import { MeiLimitAlert, useMei } from "./Mei";
import { PremiumOnToday } from "./Premium";
import { InstallInvite } from "./Install";
import { ChallengeCard } from "./Journey";
import { Card, Money } from "./ui";
import { LatestReading } from "./Reading";
import { tr } from "../i18n";
import { DayNotes } from "./DayNotes";
import { BusinessSwitcher } from "./business";
import { useBusiness } from "./businessState";
import {
  addDays, type AfterRecord, type DiaryProfile, IMPACT_ASKED_IN, isoWeekday, brl, cachedToday, dayMoney, openDaysOf, shortDay, CATEGORIES, type Category, categoryLabel, dayName, diary, diaryErrorText,
  type GoalAfter, type HistoryEntry, WEEK_GOAL_PARKED, type Line, methodLabel, newRequestId, parseReais, PAYMENT_METHODS, type PaymentMethod, PROFILE_KEY,
  type QuietReason, type SessionCounts, sessionsLabel, sessionsToDeliver, WEEKLY_TIP_PARKED,
} from "./diary";

interface LineDraft {
  kind: "sale" | "expense";
  amount: string;
  method: PaymentMethod;
  category: Category | "";
  later: boolean;
  due: string;
  installments: number;
  /** A sale of a package of sessions, and how many it pays for. */
  pack: boolean;
  sessions: string;
}

/** One line she has noted, waiting for "Registrar o dia". */
interface Noted extends Line {
  key: string;
}

const blank = (kind: "sale" | "expense"): LineDraft => ({
  kind, amount: "", method: "pix", category: "", later: false, due: "", installments: 1, pack: false, sessions: "",
});

const selectClass =
  "h-12 w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const MAX_LINES = 20;

// What she noted and has not recorded yet, kept on this phone per day, so a
// reload or a call in the middle does not lose it. Storage may be refused
// (private mode); then it simply lives in memory.
// A business other than her first keeps its notes apart (20270128); the first keeps the key it always had.
const pendingKey = (day: string, scope: string) => (scope ? `empowerfi-diary-pending:${scope}:${day}` : `empowerfi-diary-pending:${day}`);
function loadPending(day: string, scope: string): Noted[] {
  try {
    const raw = localStorage.getItem(pendingKey(day, scope));
    const list = raw ? (JSON.parse(raw) as Noted[]) : [];
    return Array.isArray(list) ? list.filter((l) => l && typeof l.amount_cents === "number").slice(0, MAX_LINES) : [];
  } catch {
    return [];
  }
}
function savePending(day: string, scope: string, list: Noted[]) {
  try {
    if (list.length) localStorage.setItem(pendingKey(day, scope), JSON.stringify(list));
    else localStorage.removeItem(pendingKey(day, scope));
  } catch {
    // Memory only.
  }
}

/** A recorded line as the form and the list read it. */
const fromEntry = (e: HistoryEntry): Line => ({
  kind: e.kind,
  amount_cents: e.amount_cents,
  payment_method: e.payment_method,
  ...(e.category ? { category: e.category } : {}),
  ...(e.due_on ? { due_on: e.due_on } : {}),
  ...(e.installments > 1 ? { installments: e.installments } : {}),
  ...(e.sessions ? { sessions: e.sessions } : {}),
});

/** A noted line back into the form, to be changed. */
const toDraft = (l: Line): LineDraft => ({
  kind: l.kind,
  amount: (l.amount_cents / 100).toFixed(2).replace(".", ","),
  method: l.payment_method,
  category: l.category ?? "",
  later: Boolean(l.due_on),
  due: l.due_on ?? "",
  installments: l.installments ?? 1,
  pack: Boolean(l.sessions),
  sessions: l.sessions ? String(l.sessions) : "",
});

/**
 * The day, after the design review of December 2026: recording comes first.
 * Each sale or expense is saved the moment she taps Save, and shows at once
 * below the form, where she can take it back. A day without activity is one
 * tap and a choice. Lines noted by an older version of the diary on this
 * phone, and not yet recorded, still wait for "Revisar e registrar".
 */
export default function Today() {
  const { current, active, select } = useBusiness();
  // Nothing new goes into an archived business: Hoje opens one she can record in.
  const fallback = current?.archived ? (active.find((b) => b.is_first) ?? active[0]) : undefined;
  useEffect(() => {
    if (fallback) select(fallback.id);
  }, [fallback, select]);
  // Each business has its own day on screen and its own notes not yet recorded.
  const scope = current && !current.is_first ? current.id : "";
  return <TodayFor key={scope} scope={scope} />;
}

function TodayFor({ scope }: { scope: string }) {
  const { current } = useBusiness();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const me = useQuery({ queryKey: [...PROFILE_KEY, "reminders"], queryFn: diary.profile });
  const today = me.data?.today ?? cachedToday(queryClient.getQueriesData({ queryKey: PROFILE_KEY }));
  const [day, setDay] = useState(today);
  const [mode, setMode] = useState<"ask" | "entry" | "review" | "done">("ask");
  const [entryKind, setEntryKind] = useState<"sale" | "expense">("sale");
  const [noted, setNoted] = useState<Noted[]>(() => loadPending(today, scope));
  // The server's date arrives, or a new day comes in with the screen open: the
  // day she is on moves with it, unless she chose yesterday on purpose.
  useEffect(() => {
    if (day !== today && day !== addDays(today, -1)) {
      setDay(today);
      setNoted(loadPending(today, scope));
    }
  }, [today, day, scope]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AfterRecord | null>(null);
  const started = useRef(Date.now());
  const seconds = () => Math.min(3600, Math.round((Date.now() - started.current) / 1000));

  // Opened from a reminder: say so, once, and clean the address.
  useEffect(() => {
    const id = params.get("lembrete");
    if (id && /^[0-9a-f-]{36}$/i.test(id)) void diary.reminderOpened(id).catch(() => undefined);
    if (id) {
      params.delete("lembrete");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  // "Registrar ontem" from Histórico: open on yesterday, once, and clean the address.
  useEffect(() => {
    if (params.get("dia") !== "ontem") return;
    params.delete("dia");
    setParams(params, { replace: true });
    setDay(addDays(today, -1));
    setNoted(loadPending(addDays(today, -1), scope));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const week = useQuery({ queryKey: ["diary", "history", 7], queryFn: () => diary.history(7) });
  const keptDay = week.data?.find((d) => d.day === day);

  const keep = (list: Noted[]) => {
    setNoted(list);
    savePending(day, scope, list);
  };
  const pickDay = (d: string) => {
    setDay(d);
    setNoted(loadPending(d, scope));
    setMode("ask");
    setError(null);
    window.scrollTo({ top: 0 });
  };

  const restart = () => {
    setMode("ask");
    setResult(null);
    setError(null);
    started.current = Date.now();
  };

  // A tap on Hoje in the bottom bar, even while on this screen: back to the
  // main screen of today, whatever she was doing (noting, reviewing, the
  // message after recording, yesterday). What she noted and did not record
  // stays saved for its day.
  const home = (useLocation().state as { home?: number } | null)?.home;
  const lastHome = useRef(home);
  useEffect(() => {
    if (home === undefined || home === lastHome.current) return;
    lastHome.current = home;
    setDay(today);
    setNoted(loadPending(today, scope));
    restart();
    window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["diary", "history"] });
    await queryClient.invalidateQueries({ queryKey: ["diary", "sessions"] });
    await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
    // A Sunday's third day can make the week due a reading: ask again.
    await queryClient.invalidateQueries({ queryKey: ["diary", "reading-check"] });
  };

  const finish = async (out: AfterRecord) => {
    setResult(out);
    setMode("done");
    await refresh();
  };

  const recordQuiet = async (reason: QuietReason) => {
    setBusy(true);
    setError(null);
    try {
      await finish(await diary.record({ requestId: newRequestId(), day, lines: [], noActivity: true, quietReason: reason, seconds: seconds() }));
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const sessionsKey = ["diary", "sessions", day];
  const sessions = useQuery({ queryKey: sessionsKey, queryFn: () => diary.sessions(day) });

  /** "Atendimento já pago": one session delivered. On a day with nothing recorded, it records the day too. */
  const tapSession = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await diary.sessionDelivered({ requestId: newRequestId(), day, seconds: seconds() });
      queryClient.setQueryData<SessionCounts>(sessionsKey, out.sessions);
      if (out.recorded_day) await finish(out.recorded_day);
      else await refresh();
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const undoSession = async () => {
    setBusy(true);
    setError(null);
    try {
      queryClient.setQueryData<SessionCounts>(sessionsKey, await diary.sessionUndo(day));
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  /** One line, saved at once. What the day earned (a reward, the week's goal) waits for "Concluir". */
  const saveLine = async (line: Line) => {
    const out = await diary.record({ requestId: newRequestId(), day, lines: [line], seconds: seconds() });
    setResult((prev) => mergeNews(prev, out));
    await refresh();
  };

  const recordNoted = async () => {
    if (!noted.length) return setMode("entry");
    setBusy(true);
    setError(null);
    try {
      const lines: Line[] = noted.map(({ key: _key, ...l }) => l);
      const out = await diary.record({ requestId: newRequestId(), day, lines, seconds: seconds() });
      keep([]);
      await finish(out);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  /** Leaving the form: what the saves earned, if anything, gets its moment; otherwise straight back to the day. */
  const closeEntry = () => {
    if (result && hasNews(result)) {
      setMode("done");
      window.scrollTo({ top: 0 });
    } else restart();
  };

  if (mode === "done" && result) return <Done result={result} today={today} onMore={restart} />;

  const openDays = openDaysOf(current ?? me.data);
  const money = dayMoney(keptDay, 0);
  const isToday = day === today;
  const liveEntries = keptDay?.entries.filter((e) => !e.voided) ?? [];
  const recorded = liveEntries.length > 0;
  const quietKept = !recorded && Boolean(keptDay?.no_activity);
  // A day her business does not open asks for nothing; she may still note a sale.
  const restDay = !openDays.includes(isoWeekday(day)) && !recorded && !quietKept && noted.length === 0;
  const showQuiet = !recorded && !quietKept && !restDay;
  const sessionCounts = sessions.data?.day === day ? sessions.data : null;
  const locale = tr({ en: "en-GB", pt: "pt-BR" });
  const name = me.data?.name?.trim().split(/\s+/)[0];
  const yesterday = addDays(today, -1);
  const yesterdayKept = week.data?.find((d) => d.day === yesterday);
  // "Registrar ontem" only when yesterday asks for it: an open day with nothing kept.
  const yesterdayMissing = Boolean(week.data) && openDays.includes(isoWeekday(yesterday))
    && !(yesterdayKept && (yesterdayKept.no_activity || yesterdayKept.entries.some((e) => !e.voided)));
  const openEntry = (k: "sale" | "expense") => { setError(null); setEntryKind(k); setMode("entry"); };

  if (mode === "entry") {
    return (
      <Entry kind={entryKind} day={day} today={today} entries={liveEntries} onSave={saveLine} onDone={closeEntry} />
    );
  }

  if (mode === "review") {
    return (
      <div className="space-y-4">
        <Review day={day} today={today} noted={noted} busy={busy} onChange={keep}
          onMore={() => { setError(null); setMode("entry"); }}
          onConfirm={() => void recordNoted()} />
        <Button variant="ghost" className="h-12 w-full" onClick={() => setMode("ask")}>{tr({ en: "Back", pt: "Voltar" })}</Button>
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex items-baseline justify-between gap-3 pt-1">
        <h1 className="font-heading text-2xl font-semibold leading-tight">
          {name ? tr({ en: `Hello, ${name}!`, pt: `Olá, ${name}!` }) : tr({ en: "Hello!", pt: "Olá!" })}
        </h1>
        <p className="shrink-0 text-sm text-muted-foreground">{shortDate(today, locale)}</p>
      </header>

      <BusinessSwitcher />

      {me.data && <OneNotice profile={me.data} today={today} />}

      <Card tour="add" labelledBy="record-title" className={isToday ? "" : "border-2 border-gold/50"}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="record-title" className="font-heading text-lg font-semibold">
            {isToday ? tr({ en: "Today", pt: "Hoje" }) : tr({ en: `Yesterday · ${shortDay(day)}`, pt: `Ontem · ${shortDay(day)}` })}
          </h2>
          {(recorded || quietKept) && (
            <span className="inline-flex items-center gap-1 text-sm font-medium text-positive">
              <CircleCheck size={16} aria-hidden="true" />
              {tr({ en: "Recorded", pt: "Registrado" })}
            </span>
          )}
        </div>
        {restDay && (
          <p className="text-sm text-muted-foreground">
            {isToday ? tr({ en: "Your business does not open today.", pt: "O seu negócio não abre hoje." })
              : tr({ en: "Your business did not open yesterday.", pt: "O seu negócio não abriu ontem." })}
          </p>
        )}
        {noted.length > 0 && (
          <BigAction icon={ClipboardCheck} onClick={() => setMode("review")}
            title={tr({ en: "Review and save the day", pt: "Revisar e registrar o dia" })}
            hint={noted.length === 1
              ? tr({ en: "1 item noted on this phone", pt: "1 item anotado neste celular" })
              : tr({ en: `${noted.length} items noted on this phone`, pt: `${noted.length} itens anotados neste celular` })} />
        )}
        <div className="grid grid-cols-2 gap-3">
          <AddButton icon={Plus} label={tr({ en: "Sale", pt: "Venda" })} onClick={() => openEntry("sale")} />
          <AddButton icon={Minus} label={tr({ en: "Expense", pt: "Gasto" })} onClick={() => openEntry("expense")} />
        </div>
        <div data-tour="quiet" className={`grid gap-2 ${showQuiet ? "grid-cols-2" : ""}`}>
          {showQuiet && (
            <Button variant="outline" className="h-auto min-h-11 whitespace-normal py-2 text-sm leading-snug" disabled={busy} onClick={() => void recordQuiet("no_sales")}>
              {tr({ en: "No activity", pt: "Não tive movimento" })}
            </Button>
          )}
          <Button variant="outline" className="h-auto min-h-11 whitespace-normal py-2 text-sm leading-snug" disabled={busy} onClick={() => void tapSession()}>
            {tr({ en: "Session already paid", pt: "Atendimento já pago" })}
          </Button>
        </div>
        {sessionCounts && (sessionCounts.on_day > 0 || sessionCounts.sold > 0) && (
          <div className="space-y-1 rounded-lg bg-secondary px-3 py-2 text-sm">
            {sessionCounts.on_day > 0 && (
              <p className="flex items-center justify-between gap-3">
                <span>
                  {isToday ? tr({ en: "Paid sessions served today: ", pt: "Atendimentos já pagos hoje: " })
                    : tr({ en: "Paid sessions served yesterday: ", pt: "Atendimentos já pagos ontem: " })}
                  <strong className="tabular-nums">{sessionCounts.on_day}</strong>
                </span>
                <button type="button" disabled={busy} onClick={() => void undoSession()}
                  className="min-h-10 shrink-0 px-1 text-muted-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {tr({ en: "Undo", pt: "Desfazer" })}
                </button>
              </p>
            )}
            {sessionCounts.sold > 0 && (
              <p>
                {tr({ en: "Paid sessions still to deliver: ", pt: "Sessões já pagas a realizar: " })}
                <strong className="tabular-nums">{sessionsLabel(sessionsToDeliver(sessionCounts))}</strong>
              </p>
            )}
          </div>
        )}

        {(recorded || quietKept) && (
          <div data-tour="summary" className="space-y-1 border-t border-border pt-3" aria-label={isToday
            ? tr({ en: "Today in your business", pt: "Hoje no seu negócio" }) : tr({ en: "Yesterday in your business", pt: "Ontem no seu negócio" })}>
            {quietKept ? (
              <p className="text-sm text-muted-foreground">
                {keptDay?.quiet_reason === "closed"
                  ? tr({ en: "Did not open.", pt: "Não abriu." })
                  : keptDay?.quiet_reason === "prepaid"
                    ? tr({ en: "Session already paid.", pt: "Atendimento já pago." })
                    : tr({ en: "No activity.", pt: "Sem movimento." })}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">{tr({ en: "Sales", pt: "Vendas" })}</p>
                  <Money cents={money.sales} size="md" tone="sales" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">{tr({ en: "Expenses", pt: "Gastos" })}</p>
                  <Money cents={money.expenses} size="md" tone="expense" />
                </div>
                {money.takenHome > 0 && (
                  <p className="col-span-2 flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium text-personal">{tr({ en: "Personal spending", pt: "Gasto pessoal" })}</span>
                    <span className="font-ui font-semibold tabular-nums text-personal">{brl(money.takenHome)}</span>
                  </p>
                )}
              </div>
            )}
            <div className="empty:hidden"><DayNotes day={keptDay} /></div>
            {recorded && (
              <details className="group">
                <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  {liveEntries.length === 1
                    ? tr({ en: "See or correct the item", pt: "Ver ou corrigir o lançamento" })
                    : tr({ en: `See or correct the ${liveEntries.length} items`, pt: `Ver ou corrigir os ${liveEntries.length} lançamentos` })}
                  <ChevronDown size={18} className="transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="pt-2"><Recorded key={day} day={day} entries={liveEntries} /></div>
              </details>
            )}
          </div>
        )}

        {(!isToday || yesterdayMissing) && (
          <button type="button" data-tour="day" onClick={() => pickDay(isToday ? yesterday : today)}
            className="mx-auto flex min-h-10 items-center text-sm text-muted-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {isToday ? tr({ en: "Record yesterday", pt: "Registrar ontem" }) : tr({ en: "Back to today", pt: "Voltar para hoje" })}
          </button>
        )}
        {busy && <Loader2 className="mx-auto animate-spin text-muted-foreground" aria-label={tr({ en: "Working", pt: "Processando" })} />}
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </Card>

      {me.data && <ChallengeCard profile={me.data} />}
      {!WEEKLY_TIP_PARKED && <LatestReading today={today} />}
    </div>
  );
}

/** "qua., 4 de nov." -- the day in a few letters, beside the greeting. */
function shortDate(iso: string, locale: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * One notice at a time on Hoje (her review, 21/12/2026: too much on screen):
 * the question about impact figures first, then the MEI limit, then Premium.
 * The others wait for the day the first is settled; each has its own place too.
 */
function OneNotice({ profile, today }: { profile: DiaryProfile; today: string }) {
  const { current } = useBusiness();
  const { data: m } = useMei(current?.formalization === "mei");
  if (profile.impact_consent && !IMPACT_ASKED_IN.includes(profile.impact_consent.text_version)) return <ImpactAsk profile={profile} />;
  if (m && m.fiscal?.is_mei === true && m.level !== "ok") return <MeiLimitAlert />;
  if (!WEEKLY_TIP_PARKED) return <><PremiumOnToday today={today} /><AiNotice profile={profile} /></>;
  return <PremiumOnToday today={today} />;
}

/** The week's goal news a record brought, unless the week's goal is parked. */
const weekGoal = (r: AfterRecord) => (WEEK_GOAL_PARKED ? undefined : r.goal);

/** Whether a record brought something worth a moment: a reward, or news of the week's goal. */
function hasNews(r: AfterRecord) {
  const g = weekGoal(r);
  return Boolean(r.progress?.earned.length || (g && (g.ask || g.just_met || g.last_week)));
}

/** The news of several saves in a row: rewards add up, the goal's latest word wins. */
function mergeNews(prev: AfterRecord | null, next: AfterRecord): AfterRecord {
  if (!prev) return next;
  const earned = [...(prev.progress?.earned ?? []), ...(next.progress?.earned ?? [])];
  return {
    ...next,
    progress: next.progress ? { ...next.progress, earned } : prev.progress,
    goal: next.goal && (next.goal.ask || next.goal.just_met || next.goal.last_week) ? next.goal : prev.goal ?? next.goal,
  };
}

/** A choice with an icon in a circle and a title; a count, when there is one. */
/* The two ways in, ruled in the mark's gold on the cream like "Revisar e
   registrar o dia" (founder, 22/12/2026). Equal weight, so neither reads as
   the "right" answer. */
function AddButton({ icon: Icon, label, onClick }: { icon: typeof Plus; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex h-16 items-center justify-center gap-3 rounded-xl border-2 border-gold bg-secondary px-4 text-lg font-semibold transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card">
        <Icon size={20} strokeWidth={2.5} aria-hidden="true" />
      </span>
      {label}
    </button>
  );
}

function BigAction({ icon: Icon, title, hint, onClick }: {
  icon: typeof Plus;
  title: string;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl border-2 border-gold bg-secondary px-4 py-2 text-left transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card">
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-base font-semibold">{title}</span>
        {hint && <span className="block text-sm text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}

function lineText(l: Line): string {
  const later = l.due_on
    ? (l.installments ?? 1) > 1
      ? tr({ en: `, ${l.installments}x from ${l.due_on.slice(8)}/${l.due_on.slice(5, 7)}`, pt: `, em ${l.installments}x a partir de ${l.due_on.slice(8)}/${l.due_on.slice(5, 7)}` })
      : tr({ en: `, due ${l.due_on.slice(8)}/${l.due_on.slice(5, 7)}`, pt: `, para ${l.due_on.slice(8)}/${l.due_on.slice(5, 7)}` })
    : "";
  return l.kind === "sale"
    ? `💰 ${tr({ en: "Sale", pt: "Venda" })} · ${methodLabel(l.payment_method)}: ${brl(l.amount_cents)}${later}${l.sessions ? ` · ${sessionsLabel(l.sessions)}` : ""}`
    : `💸 ${categoryLabel(l.category ?? null)}: ${brl(l.amount_cents)} · ${methodLabel(l.payment_method)}${later}`;
}

/** The form, read into a line, or the reason it cannot be one. */
function readLine(d: LineDraft, day: string): Line | string {
  const cents = parseReais(d.amount);
  if (cents === null) {
    return d.amount.trim()
      ? tr({ en: `"${d.amount}" is not an amount.`, pt: `"${d.amount}" não é um valor.` })
      : tr({ en: "Fill in the amount.", pt: "Preencha o valor." });
  }
  if (d.kind === "expense" && !d.category) return tr({ en: "Say what the expense was for.", pt: "Diga com o que foi o gasto." });
  const sessions = Number(d.sessions);
  if (d.kind === "sale" && d.pack && !(Number.isInteger(sessions) && sessions >= 1 && sessions <= 200)) {
    return tr({ en: "Say how many sessions the package has (1 to 200).", pt: "Diga quantas sessões o pacote tem (de 1 a 200)." });
  }
  if (d.later && !(d.due > day)) {
    return tr({ en: "Choose a date after the day for what is paid later.", pt: "Escolha uma data depois do dia para o que fica para depois." });
  }
  return {
    kind: d.kind,
    amount_cents: cents,
    payment_method: d.method,
    ...(d.kind === "expense" ? { category: d.category as Category } : {}),
    ...(d.later ? { due_on: d.due } : {}),
    ...(d.later && d.installments > 1 ? { installments: d.installments } : {}),
    ...(d.kind === "sale" && d.pack ? { sessions } : {}),
  };
}

const METHOD_ICONS: Record<PaymentMethod, typeof Plus> = {
  pix: QrCode, cash: Banknote, debit_card: CreditCard, credit_card: CreditCard, voucher: Ticket, fiado: NotebookPen,
};

/** "3x de aproximadamente R$ 80,00", while the amount reads as one. */
function instalmentHint(d: LineDraft): string | null {
  const cents = parseReais(d.amount);
  if (!d.later || d.installments < 2 || cents === null) return null;
  const each = brl(Math.round(cents / d.installments));
  return tr({ en: `${d.installments}x of about ${each}`, pt: `${d.installments}x de aproximadamente ${each}` });
}

/**
 * One sale or expense: kind, amount, what for (an expense), how it was paid,
 * and whether it is paid later. The same fields add a line or, while she
 * corrects one, change it.
 */
function LineFields({ draft, set, day, autoFocus = false }: {
  draft: LineDraft; set: (patch: Partial<LineDraft>) => void; day: string; autoFocus?: boolean;
}) {
  const sale = draft.kind === "sale";
  const hint = instalmentHint(draft);
  return (
    <>
      <div role="group" aria-label={tr({ en: "Sale or expense", pt: "Venda ou gasto" })} className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
        {(["sale", "expense"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={draft.kind === k}
            onClick={() => set({ kind: k, category: k === "sale" ? "" : draft.category, installments: 1, pack: false, sessions: "" })}
            className={`min-h-11 rounded-lg text-base transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              draft.kind === k ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}>
            {k === "sale" ? tr({ en: "Sale", pt: "Venda" }) : tr({ en: "Expense", pt: "Gasto" })}
          </button>
        ))}
      </div>
      <div className="rounded-xl border border-border bg-card px-4 py-3 focus-within:ring-2 focus-within:ring-ring">
        <label htmlFor="line-amount" className="block text-sm text-muted-foreground">{tr({ en: "What was the amount?", pt: "Qual foi o valor?" })}</label>
        <div className="flex items-baseline gap-2">
          <span aria-hidden="true" className="font-ui text-2xl font-semibold text-muted-foreground">R$</span>
          <input id="line-amount" inputMode="decimal" autoComplete="off" placeholder="0,00" value={draft.amount} autoFocus={autoFocus}
            onChange={(e) => set({ amount: e.target.value })}
            className="w-full min-w-0 bg-transparent font-ui text-3xl font-semibold tabular-nums outline-none placeholder:text-muted-foreground/60" />
        </div>
      </div>
      {!sale && (
        <div className="space-y-1.5">
          <Label htmlFor="line-cat" className="text-base font-normal">{tr({ en: "What did you spend on?", pt: "Com o que você gastou?" })}</Label>
          <select id="line-cat" className={selectClass} value={draft.category}
            onChange={(e) => set({ category: e.target.value as Category })}>
            <option value="">{tr({ en: "Choose", pt: "Escolha" })}</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
      )}
      <fieldset className="space-y-1.5">
        <legend className="pb-1.5 text-base">{sale ? tr({ en: "How were you paid?", pt: "Como recebeu?" }) : tr({ en: "How did you pay?", pt: "Como pagou?" })}</legend>
        <div className="grid grid-cols-2 gap-2">
          {PAYMENT_METHODS.map((m) => {
            const Icon = METHOD_ICONS[m.id];
            const on = draft.method === m.id;
            return (
              <button key={m.id} type="button" aria-pressed={on} onClick={() => set({ method: m.id })}
                className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  on ? "border-2 border-gold bg-gold/10 font-semibold" : "border-border bg-card"}`}>
                <Icon size={20} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 leading-tight">{m.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      {sale && (
        <div className="space-y-1.5">
          <label className="flex min-h-12 items-center gap-3 text-base">
            <input type="checkbox" className="h-5 w-5 accent-primary" checked={draft.pack} onChange={(e) => set({ pack: e.target.checked })} />
            {tr({ en: "It is a package of sessions", pt: "É um pacote de sessões" })}
          </label>
          {draft.pack && (
            <div className="space-y-1.5">
              <Label htmlFor="line-sessions">{tr({ en: "How many sessions?", pt: "Quantas sessões?" })}</Label>
              <Input id="line-sessions" inputMode="numeric" autoComplete="off" placeholder="10" value={draft.sessions}
                onChange={(e) => set({ sessions: e.target.value.replace(/\D/g, "").slice(0, 3) })} className="h-12 w-32" />
              <p className="text-sm text-muted-foreground">
                {tr({ en: "Each time you serve a client of the package, tap Session already paid on Today.",
                  pt: "A cada atendimento do pacote, toque em Atendimento já pago na tela Hoje." })}
              </p>
            </div>
          )}
        </div>
      )}
      <label className="flex min-h-12 items-center gap-3 text-base">
        <input type="checkbox" className="h-5 w-5 accent-primary" checked={draft.later} onChange={(e) => set({ later: e.target.checked })} />
        {sale ? tr({ en: "I will receive it later", pt: "Vou receber depois" }) : tr({ en: "I will pay it later", pt: "Vou pagar depois" })}
      </label>
      {draft.later && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="line-due">{sale
                  ? draft.installments > 1 ? tr({ en: "First receipt", pt: "Primeiro recebimento" }) : tr({ en: "Receive on", pt: "Recebe em" })
                  : tr({ en: "First payment", pt: "Primeiro pagamento" })}</Label>
              <Input id="line-due" type="date" min={addDays(day, 1)} value={draft.due}
                onChange={(e) => set({ due: e.target.value })} className="h-12" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="line-inst">{tr({ en: "Instalments", pt: "Parcelas" })}</Label>
              <select id="line-inst" className={selectClass} value={draft.installments}
                onChange={(e) => set({ installments: Number(e.target.value) })}>
                {Array.from({ length: 12 }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}x</option>)}
              </select>
            </div>
          </div>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
      )}
    </>
  );
}

/**
 * "Anotar movimentação": one line at a time, saved the moment she taps Save.
 * The form empties for the next one, ready with the same kind and the same
 * way of paying; what the day already has shows below, each line removable.
 */
function Entry({ kind, day, today, entries, onSave, onDone }: {
  kind: "sale" | "expense";
  day: string;
  today: string;
  entries: HistoryEntry[];
  onSave: (l: Line) => Promise<void>;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<LineDraft>(blank(kind));
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const sale = draft.kind === "sale";

  const save = async () => {
    const line = readLine(draft, day);
    if (typeof line === "string") return setProblem(line);
    setBusy(true);
    setProblem(null);
    try {
      await onSave(line);
      setSaved(true);
      // Ready for the next one, of the same kind and paid the same way.
      setDraft({ ...blank(draft.kind), method: draft.method });
    } catch (e) {
      setProblem(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await diary.voidEntry(id);
      await queryClient.invalidateQueries({ queryKey: ["diary", "history"] });
      setRemoving(null);
    } catch (e) {
      setProblem(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <form className="space-y-4 rounded-2xl border border-border bg-background p-4" noValidate aria-labelledby="entry-title"
        onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="flex items-baseline justify-between gap-3">
          <h1 id="entry-title" className="font-heading text-2xl font-semibold leading-tight">{sale ? tr({ en: "New sale", pt: "Nova venda" }) : tr({ en: "New expense", pt: "Novo gasto" })}</h1>
          <span className="shrink-0 text-sm text-muted-foreground">{day === today ? tr({ en: "Today", pt: "Hoje" }) : tr({ en: "Yesterday", pt: "Ontem" })}</span>
        </div>
        <LineFields draft={draft} day={day} autoFocus set={(patch) => { setSaved(false); setDraft((d) => ({ ...d, ...patch })); }} />
        {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
        <Button type="submit" className="h-12 w-full text-base" disabled={busy || !draft.amount.trim()}>
          {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
          {sale ? tr({ en: "Save sale", pt: "Salvar venda" }) : tr({ en: "Save expense", pt: "Salvar gasto" })}
        </Button>
      </form>

      <div aria-live="polite">
        {entries.length > 0 && (
          <section className="space-y-2 rounded-xl border border-border bg-card p-4" aria-labelledby="saved-title">
            <h2 id="saved-title" className={`flex items-center gap-1.5 font-semibold ${saved ? "text-positive" : ""}`}>
              {saved && <CircleCheck size={18} aria-hidden="true" />}
              {saved ? tr({ en: "Saved!", pt: "Movimentação salva!" }) : tr({ en: "Already in this day", pt: "Já registrado neste dia" })}
            </h2>
            <ul className="divide-y divide-border">
              {entries.map((e) => (
                <li key={e.id} className="py-1.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-sm">
                      {e.kind === "sale" ? tr({ en: "Sale", pt: "Venda" }) : categoryLabel(e.category)}
                      <span className="text-muted-foreground"> · {methodLabel(e.payment_method)}{e.due_on ? ` · ${tr({ en: "later", pt: "futuro" })}` : ""}</span>
                    </span>
                    <span className={`shrink-0 font-ui text-sm font-semibold tabular-nums ${e.kind === "sale" ? "text-sales" : "text-expense"}`}>{brl(e.amount_cents)}</span>
                    <Button variant="ghost" className="h-11 shrink-0 px-2 text-muted-foreground" disabled={busy}
                      aria-label={tr({ en: `Delete ${brl(e.amount_cents)}`, pt: `Excluir ${brl(e.amount_cents)}` })}
                      onClick={() => setRemoving(e.id)}>
                      {tr({ en: "Delete", pt: "Excluir" })}
                    </Button>
                  </div>
                  {removing === e.id && (
                    <div className="mt-1 grid grid-cols-2 gap-2 rounded-lg bg-muted p-2" role="group" aria-label={tr({ en: "Delete this item?", pt: "Excluir este lançamento?" })}>
                      <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void remove(e.id)}>
                        {tr({ en: "Yes, delete", pt: "Sim, excluir" })}
                      </Button>
                      <Button variant="outline" className="h-11" disabled={busy} onClick={() => setRemoving(null)}>{tr({ en: "Keep", pt: "Manter" })}</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <p className="border-t border-border pt-2 text-sm text-muted-foreground">
              {entries.length === 1
                ? tr({ en: "1 item recorded on this day", pt: "1 lançamento registrado neste dia" })
                : tr({ en: `${entries.length} items recorded on this day`, pt: `${entries.length} lançamentos registrados neste dia` })}
            </p>
          </section>
        )}
      </div>

      <Button type="button" variant={entries.length ? "outline" : "ghost"} className="h-12 w-full text-base" disabled={busy} onClick={onDone}>
        {entries.length ? tr({ en: "Done", pt: "Concluir" }) : tr({ en: "Back", pt: "Voltar" })}
      </Button>
    </div>
  );
}

/** The list, before anything is saved: change or remove each line, then confirm. */
function Review({ day, today, noted, busy, onChange, onMore, onConfirm }: {
  day: string;
  today: string;
  noted: Noted[];
  busy: boolean;
  onChange: (list: Noted[]) => void;
  onMore: () => void;
  onConfirm: () => void;
}) {
  const [editing, setEditing] = useState<{ key: string; draft: LineDraft } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sales = noted.filter((l) => l.kind === "sale").reduce((s, l) => s + l.amount_cents, 0);
  const expenses = noted.filter((l) => l.kind === "expense").reduce((s, l) => s + l.amount_cents, 0);

  if (editing) {
    const save = () => {
      const line = readLine(editing.draft, day);
      if (typeof line === "string") return setProblem(line);
      onChange(noted.map((l) => (l.key === editing.key ? { ...line, key: l.key } : l)));
      setEditing(null);
      setProblem(null);
    };
    return (
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h2 className="text-lg font-semibold">{tr({ en: "Change this item", pt: "Alterar este item" })}</h2>
        <LineFields draft={editing.draft} day={day} set={(patch) => setEditing({ ...editing, draft: { ...editing.draft, ...patch } })} />
        {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="submit" className="h-11">{tr({ en: "Save change", pt: "Salvar alteração" })}</Button>
          <Button type="button" variant="outline" className="h-11" onClick={() => { setEditing(null); setProblem(null); }}>
            {tr({ en: "Cancel", pt: "Cancelar" })}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <section className="space-y-3" aria-labelledby="review-title">
      <h2 id="review-title" className="text-lg font-semibold">
        {tr({ en: `Check ${dayName(day, today)} before saving`, pt: `Confira ${dayName(day, today)} antes de registrar` })}
      </h2>
      {noted.length === 0 ? (
        <p className="rounded-md bg-muted p-3 text-sm">{tr({ en: "Nothing noted yet.", pt: "Nada anotado ainda." })}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {noted.map((l) => (
            <li key={l.key} className="flex items-center gap-2 p-3">
              <span className="min-w-0 flex-1 text-sm">{lineText(l)}</span>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={busy}
                aria-label={tr({ en: "Change", pt: "Alterar" })} onClick={() => setEditing({ key: l.key, draft: toDraft(l) })}>
                <Pencil aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={busy}
                aria-label={tr({ en: "Remove", pt: "Remover" })} onClick={() => onChange(noted.filter((x) => x.key !== l.key))}>
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {noted.length > 0 && (
        <p className="text-sm">
          <span className="text-sales">{tr({ en: "Sales", pt: "Vendas" })}: <strong>{brl(sales)}</strong></span>{" · "}
          <span className="text-expense">{tr({ en: "Expenses", pt: "Gastos" })}: <strong>{brl(expenses)}</strong></span>
        </p>
      )}
      <Button className="h-11 w-full text-base" disabled={busy || noted.length === 0} onClick={onConfirm}>
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
        {tr({ en: "Confirm and save", pt: "Confirmar e registrar" })}
      </Button>
      <Button variant="outline" className="h-11 w-full" disabled={busy || noted.length >= MAX_LINES} onClick={onMore}>
        {tr({ en: "Note more", pt: "Anotar mais" })}
      </Button>
    </section>
  );
}

/**
 * What the day already has, each line open to her: changed (the old one is
 * struck through and the new one recorded, at once) or removed (struck
 * through, as in the history). Only today's and yesterday's, as the server
 * allows.
 */
function Recorded({ day, entries }: { day: string; entries: HistoryEntry[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<{ id: string; draft: LineDraft; requestId: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
      await queryClient.invalidateQueries({ queryKey: ["diary", "history"] });
      await queryClient.invalidateQueries({ queryKey: ["diary", "sessions"] });
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      setEditing(null);
      setRemoving(null);
    } catch (e) {
      setProblem(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    const save = () => {
      const line = readLine(editing.draft, day);
      if (typeof line === "string") return setProblem(line);
      void run(() => diary.correctEntry(editing.id, line, editing.requestId));
    };
    return (
      <form className="space-y-3 rounded-xl border border-border bg-card p-4" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h3 className="font-heading text-lg font-semibold">{tr({ en: "Correct this line", pt: "Corrigir este lançamento" })}</h3>
        <LineFields draft={editing.draft} day={day} set={(patch) => setEditing({ ...editing, draft: { ...editing.draft, ...patch } })} />
        {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="submit" className="h-11" disabled={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {tr({ en: "Save", pt: "Salvar" })}
          </Button>
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => { setEditing(null); setProblem(null); }}>
            {tr({ en: "Cancel", pt: "Cancelar" })}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border rounded-xl border border-border bg-card" aria-label={tr({ en: "Recorded lines", pt: "Lançamentos registrados" })}>
        {entries.map((e) => (
          <li key={e.id} className="px-3 py-1.5">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-sm">{lineText(fromEntry(e))}</span>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={busy}
                aria-label={tr({ en: "Correct", pt: "Corrigir" })}
                onClick={() => { setProblem(null); setRemoving(null); setEditing({ id: e.id, draft: toDraft(fromEntry(e)), requestId: newRequestId() }); }}>
                <Pencil aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={busy}
                aria-label={tr({ en: "Remove", pt: "Remover" })} onClick={() => { setProblem(null); setRemoving(e.id); }}>
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            {removing === e.id && (
              <div className="mt-2 space-y-2 rounded-md bg-muted p-3 text-sm" role="group" aria-label={tr({ en: "Remove this line?", pt: "Remover este lançamento?" })}>
                <p>{tr({ en: "Remove this line?", pt: "Remover este lançamento?" })}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void run(() => diary.voidEntry(e.id))}>
                    {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                    {tr({ en: "Yes, remove", pt: "Sim, remover" })}
                  </Button>
                  <Button variant="outline" className="h-11" disabled={busy} onClick={() => setRemoving(null)}>
                    {tr({ en: "Keep", pt: "Manter" })}
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {problem && <p role="alert" className="text-sm font-medium text-destructive">{problem}</p>}
    </div>
  );
}

function Done({ result, today, onMore }: { result: AfterRecord; today: string; onMore: () => void }) {
  const s = result.summary;
  const p = result.progress;
  const g = weekGoal(result);
  const which = dayName(s.day, today);
  return (
    <div className="space-y-4" aria-live="polite">
      <section className="space-y-2 rounded-md border border-border p-4">
        <h1 className="text-lg font-semibold">
          {result.recorded.status === "duplicate"
            ? tr({ en: "This was already recorded ✅", pt: "Isso já estava registrado ✅" })
            : s.quiet
              ? tr({ en: `Noted ✅ ${which}: no activity.`, pt: `Anotado ✅ ${which}: sem movimento.` })
              : tr({ en: `Recorded ✅ ${which}`, pt: `Registrado ✅ ${which}` })}
        </h1>
        {!s.quiet && (
          <p>
            {tr({ en: "Sales", pt: "Vendas" })}: <strong>{brl(s.sales_cents)}</strong>
            {" · "}
            {tr({ en: "Expenses", pt: "Gastos" })}: <strong>{brl(s.expenses_cents)}</strong>
          </p>
        )}
        {p && p.streak_days > 0 && (
          <p>
            {p.streak_days === 1
              ? tr({ en: "🔥 Day 1 of your streak.", pt: "🔥 1º dia de sequência registrando." })
              : tr({ en: `🔥 ${p.streak_days} days in a row.`, pt: `🔥 ${p.streak_days} dias seguidos registrando.` })}
            {p.next && p.next.days_left > 0 && (
              <span className="block text-sm text-muted-foreground">
                {p.next.days_left === 1
                  ? tr({ en: `1 day to go for: ${p.next.title}.`, pt: `Falta 1 dia para: ${p.next.title}.` })
                  : tr({ en: `${p.next.days_left} days to go for: ${p.next.title}.`, pt: `Faltam ${p.next.days_left} dias para: ${p.next.title}.` })}
              </span>
            )}
          </p>
        )}
        {!p && (
          <p className="text-sm text-muted-foreground">
            {tr({ en: `This week: ${s.week_kept} of ${s.week_days} days recorded.`, pt: `Nesta semana: ${s.week_kept} de ${s.week_days} dias registrados.` })}
          </p>
        )}
      </section>

      {p?.earned.map((m) => <RewardCard key={m.code} reward={m} />)}

      {g && <GoalNews goal={g} />}

      <InstallInvite />

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-11" onClick={onMore}>{tr({ en: "Add or correct", pt: "Incluir ou corrigir" })}</Button>
        <Button asChild variant="outline" className="h-11">
          <Link to="/app/diario/historico">{tr({ en: "See history", pt: "Ver histórico" })}</Link>
        </Button>
      </div>
    </div>
  );
}

const daysText = (n: number) => (n === 1 ? tr({ en: "1 day", pt: "1 dia" }) : tr({ en: `${n} days`, pt: `${n} dias` }));

function goalLine(g: { kind: "days" | "sales"; target: number; met: boolean; days_kept: number; sales_cents: number }) {
  if (g.kind === "days") {
    return g.met
      ? tr({ en: `🎯 Goal met ✅ ${daysText(g.days_kept)} recorded.`, pt: `🎯 Meta da semana batida ✅ ${daysText(g.days_kept)} registrados.` })
      : tr({ en: `🎯 Week goal: ${g.days_kept} of ${g.target} days recorded.`, pt: `🎯 Meta da semana: ${g.days_kept} de ${g.target} dias registrados.` });
  }
  return g.met
    ? tr({ en: `🎯 Goal met ✅ ${brl(g.sales_cents)} in sales.`, pt: `🎯 Meta da semana batida ✅ ${brl(g.sales_cents)} em vendas.` })
    : tr({ en: `🎯 Week goal: ${brl(g.sales_cents)} of ${brl(g.target)} in sales.`, pt: `🎯 Meta da semana: ${brl(g.sales_cents)} de ${brl(g.target)} em vendas.` });
}

function GoalNews({ goal }: { goal: GoalAfter }) {
  return (
    <>
      {goal.last_week && (
        <section className="rounded-md border border-border p-4 text-sm">
          {goal.last_week.met
            ? tr({ en: "Last week's goal: met! ✅", pt: "A meta da semana passada: batida! ✅" })
            : tr({
              en: "Last week's goal was not reached. Every week is a new chance, and a smaller goal counts too. 💜",
              pt: "A meta da semana passada não foi alcançada. Cada semana é uma nova chance, e uma meta um pouco menor também vale. 💜",
            })}
        </section>
      )}
      {goal.just_met && goal.goal && (
        <section className="rounded-md border border-primary/40 bg-primary/5 p-4">
          <p className="font-semibold">{tr({ en: "🏆 You met your goal for the week!", pt: "🏆 Você bateu a sua meta da semana!" })}</p>
          <p className="text-sm">{tr({ en: "What you planned, you did. 💜", pt: "O que você planejou, você fez. 💜" })}</p>
        </section>
      )}
      {goal.goal && !goal.just_met && <p className="text-sm">{goalLine(goal.goal)}</p>}
      {goal.ask && <GoalAsk />}
    </>
  );
}

function GoalAsk() {
  const now = useQuery({ queryKey: ["diary", "goal"], queryFn: diary.goalNow });
  const [step, setStep] = useState<"ask" | "days" | "sales" | "done" | "skipped">("ask");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [set, setSet] = useState<string | null>(null);

  const answer = async (choice: "days" | "sales" | "skip", target?: number) => {
    setError(null);
    try {
      await diary.goalAnswer(choice, target);
      if (choice === "skip") setStep("skipped");
      else {
        setSet(choice === "days"
          ? tr({ en: `Deal! 🎯 Your goal this week: record ${daysText(target!)}.`, pt: `Combinado! 🎯 Sua meta da semana: registrar ${daysText(target!)}.` })
          : tr({ en: `Deal! 🎯 Your goal this week: sell ${brl(target!)}.`, pt: `Combinado! 🎯 Sua meta da semana: vender ${brl(target!)}.` }));
        setStep("done");
      }
    } catch (e) {
      setError(diaryErrorText(e));
    }
  };

  const ref = now.data?.reference;
  const maxDays = Math.min(7, now.data?.max_days ?? 7);
  return (
    <section className="space-y-3 rounded-md border border-border p-4">
      {step === "ask" && (
        <>
          <p className="font-semibold">{tr({ en: "Shall we set a goal for this week? 🎯", pt: "Vamos combinar uma meta para esta semana? 🎯" })}</p>
          {ref && (ref.days_kept > 0 || ref.sales_cents > 0) && (
            <p className="text-sm text-muted-foreground">
              {tr({ en: `Last week you recorded ${daysText(ref.days_kept)}`, pt: `Na semana passada você registrou ${daysText(ref.days_kept)}` })}
              {ref.sales_cents > 0 && tr({ en: ` and sold ${brl(ref.sales_cents)}`, pt: ` e vendeu ${brl(ref.sales_cents)}` })}.
            </p>
          )}
          <div className="grid gap-2">
            <Button variant="outline" className="h-11" disabled={maxDays < 3} onClick={() => setStep("days")}>{tr({ en: "Days recorded", pt: "Dias de registro" })}</Button>
            <Button variant="outline" className="h-11" onClick={() => setStep("sales")}>{tr({ en: "Sales goal", pt: "Meta de vendas" })}</Button>
            <Button variant="ghost" onClick={() => void answer("skip")}>{tr({ en: "Not now", pt: "Agora não" })}</Button>
          </div>
        </>
      )}
      {step === "days" && (
        <>
          <p className="font-semibold">{tr({ en: "How many days will you record this week?", pt: "Quantos dias desta semana você vai registrar?" })}</p>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: Math.max(0, maxDays - 2) }, (_, i) => i + 3).map((n) => (
              <Button key={n} variant="outline" className="h-11 min-w-12" onClick={() => void answer("days", n)}>{n}</Button>
            ))}
          </div>
        </>
      )}
      {step === "sales" && (
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          const cents = parseReais(amount);
          if (cents === null || cents < 100) return setError(tr({ en: "Write the amount, e.g. 1500.", pt: "Escreva o valor, por exemplo: 1500." }));
          void answer("sales", cents);
        }}>
          <Label htmlFor="goal-amount">{tr({ en: "How much do you want to sell this week? (R$)", pt: "Quanto você quer vender nesta semana? (R$)" })}</Label>
          <Input id="goal-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-11 text-base" />
          <Button type="submit" className="h-11 w-full">{tr({ en: "Set goal", pt: "Combinar meta" })}</Button>
        </form>
      )}
      {step === "done" && set && <p>{set}</p>}
      {step === "skipped" && <p className="text-sm text-muted-foreground">{tr({ en: "All right! Next week I will ask again.", pt: "Tudo bem! Na semana que vem eu pergunto de novo." })}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
