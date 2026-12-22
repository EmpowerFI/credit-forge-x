import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChartColumn, Loader2, PenLine, RefreshCw, Sparkles, Trophy } from "lucide-react";
import { tr } from "../i18n";
import { Button } from "@/components/ui/button";
import { diaryClosed, useDiarySession } from "./db";
import { diary, diaryErrorText, type DiaryProfile, markTourSeen, PROFILE_KEY, tourSeen } from "./diary";
import { Tour } from "./Tour";
import { BusinessProvider } from "./business";
import { TOUR, TourContext } from "./tour-steps";
import { useDiaryUpdate } from "./update";
import { Avatar, DiaryLogo } from "./Brand";
import { resyncPush } from "./push";
import { useDiaryPwa } from "./pwa";
import SignIn from "./SignIn";
import { premiumVisible, usePremium } from "./Premium";

const Enrol = lazy(() => import("./Enrol"));
const Today = lazy(() => import("./Today"));
const History = lazy(() => import("./History"));
const Statement = lazy(() => import("./Statement"));
const Reports = lazy(() => import("./Reports"));
const ProjectionsPage = lazy(() => import("./Reports").then((m) => ({ default: m.ProjectionsPage })));
const MeiReportPage = lazy(() => import("./MeiReportPage"));
const Journey = lazy(() => import("./Journey"));
const Conexoes = lazy(() => import("./Conexoes"));
const Profile = lazy(() => import("./Profile"));
const MeiPage = lazy(() => import("./Mei").then((m) => ({ default: m.MeiPage })));
const PremiumPage = lazy(() => import("./Premium").then((m) => ({ default: m.PremiumPage })));

const waiting = (
  <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
    <Loader2 className="animate-spin" aria-label={tr({ en: "Loading", pt: "Carregando" })} />
  </div>
);

/**
 * The entrepreneur's diary, mobile first, outside the platform's layout:
 * /app/diario (today), /app/diario/historico, /app/diario/relatorios,
 * /app/diario/desafios, /app/diario/perfil (her settings, opened from her
 * initial), and /app/diario/entrar to sign in with a code sent by e-mail.
 * The old Lembretes and Patrocinadores tabs lead to where they now live.
 */
export default function DiaryApp() {
  useDiaryPwa(!diaryClosed);
  if (diaryClosed) {
    return (
      <main className="mx-auto max-w-md space-y-2 px-4 py-16 text-center">
        <DiaryLogo size="lg" />
        <p className="text-muted-foreground">
          {tr({ en: "The diary is not open here yet.", pt: "O diário ainda não está aberto aqui." })}
        </p>
      </main>
    );
  }
  return (
    <div className="diary min-h-dvh bg-background text-foreground">
      <Suspense fallback={waiting}>
        <Routes>
          <Route path="entrar" element={<SignIn />} />
          <Route element={<Gate />}>
            <Route index element={<Today />} />
            <Route path="historico" element={<History />} />
            <Route path="extrato" element={<Statement />} />
            <Route path="relatorios" element={<Reports />} />
            <Route path="relatorios/projecoes" element={<ProjectionsPage />} />
            <Route path="desafios" element={<Journey />} />
            <Route path="conexoes" element={<Conexoes />} />
            <Route path="mei" element={<MeiPage />} />
            <Route path="premium" element={<PremiumPage />} />
            {/* Where they lived inside the profile until 22/12/2026; push notices still point there. */}
            <Route path="perfil/mei" element={<KeepQuery to="/app/diario/mei" />} />
            <Route path="perfil/premium" element={<KeepQuery to="/app/diario/premium" />} />
            <Route path="perfil" element={<Profile />} />
            <Route path="perfil/:section" element={<Profile />} />
            <Route path="mei/relatorio/:id" element={<MeiReportPage />} />
            {/* A reminder notification still opens /lembretes. */}
            <Route path="lembretes" element={<Navigate to="/app/diario/perfil/lembretes" replace />} />
            <Route path="patrocinadores" element={<Navigate to="/app/diario/desafios" replace />} />
            <Route path="*" element={<Navigate to="/app/diario" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </div>
  );
}

/** Signed in, then enrolled, then the diary. */
function Gate() {
  const { session, loading } = useDiarySession();
  const location = useLocation();
  const profile = useQuery({
    queryKey: [...PROFILE_KEY, session?.user.id],
    enabled: Boolean(session),
    queryFn: diary.profile,
  });

  if (loading) return waiting;
  if (!session) {
    return <Navigate to={`/app/diario/entrar?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (profile.isLoading) return waiting;
  if (profile.error || !profile.data) {
    return (
      <main className="mx-auto max-w-md space-y-4 px-4 py-16 text-center">
        <p className="text-muted-foreground">{diaryErrorText(profile.error)}</p>
        <Button onClick={() => void profile.refetch()}>{tr({ en: "Try again", pt: "Tentar de novo" })}</Button>
      </main>
    );
  }
  if (!profile.data.enrolled) return <Enrol fromApp={profile.data.from_app ?? null} />;
  return <Layout name={profile.data.name ?? ""} userId={session.user.id} />;
}

/** An old address that moved: same query string, new path. */
function KeepQuery({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={to + search} replace />;
}

function Layout({ name, userId }: { name: string; userId: string }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Premium takes the fifth tab once it is offered to her; Conexões moved to her profile (22/12/2026).
  const showPremium = premiumVisible(usePremium().data);
  // The guided tour: once for whoever starts, on Hoje; again from Lembretes.
  const [touring, setTouring] = useState(false);
  const tour = useMemo(() => ({ start: () => setTouring(true) }), []);
  useEffect(() => {
    if (pathname === "/app/diario" && !tourSeen(userId)) setTouring(true);
  }, [pathname, userId]);
  const update = useDiaryUpdate();
  const endTour = () => {
    markTourSeen(userId);
    setTouring(false);
  };
  useEffect(() => {
    void resyncPush();
    // A tapped notification, while the diary was already open: the worker asks the page to go there.
    const onMessage = (e: MessageEvent) => {
      const url = (e.data as { type?: string; url?: string } | null)?.type === "open" ? e.data.url : null;
      if (typeof url !== "string") return;
      const target = new URL(url, location.origin);
      if (target.origin === location.origin && target.pathname.startsWith("/app/diario")) navigate(target.pathname + target.search);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, [navigate]);
  // Meu MEI sits beside Meu negócio under Relatórios, so that tab stays lit there.
  const tab = (to: string, label: string, Icon: typeof PenLine, end = false, tourName?: string, alsoActive = false) => (
    <NavLink
      to={to}
      end={end}
      // Hoje is also "back to the start": a tap while already on it carries a
      // fresh mark, and Today goes back to its main screen (founder, 24/11/2026).
      state={to === "/app/diario" ? { home: Date.now() } : undefined}
      data-tour={tourName}
      aria-current={alsoActive ? "page" : undefined}
      className={({ isActive }) =>
        `group flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
          isActive || alsoActive ? "font-semibold text-accent" : "text-muted-foreground"
        }`}
    >
      {({ isActive }) => (
        <>
          <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${isActive || alsoActive ? "bg-secondary" : ""}`}>
            <Icon size={18} aria-hidden="true" />
          </span>
          {label}
        </>
      )}
    </NavLink>
  );
  return (
    <BusinessProvider userId={userId}>
    <TourContext.Provider value={tour}>
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4">
          <DiaryLogo />
          <Link to="/app/diario/perfil" aria-label={tr({ en: "Your profile and settings", pt: "Seu perfil e configurações" })}
            className="flex min-h-11 min-w-0 items-center gap-3 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="max-w-[8rem] truncate text-sm">{name}</span>
            <Avatar name={name} />
          </Link>
        </div>
      </header>
      <div aria-live="polite">
        {update.ready && (
          <div className="border-b border-border bg-secondary">
            <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-2">
              <p className="flex items-center gap-2 text-sm">
                <RefreshCw size={16} aria-hidden="true" />
                {tr({ en: "A new version of the diary is ready.", pt: "Tem uma versão nova do diário." })}
              </p>
              <Button size="sm" className="h-10 shrink-0" onClick={update.apply}>{tr({ en: "Update", pt: "Atualizar" })}</Button>
            </div>
          </div>
        )}
      </div>
      <main className="mx-auto max-w-md px-4 pb-24 pt-3">
        <Outlet />
      </main>
      <nav
        aria-label="EmpowerFI Diário"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-md">
          {tab("/app/diario", tr({ en: "Today", pt: "Hoje" }), PenLine, true)}
          {tab("/app/diario/historico", tr({ en: "History", pt: "Histórico" }), BookOpen, false, "tab-history")}
          {tab("/app/diario/relatorios", tr({ en: "Reports", pt: "Relatórios" }), ChartColumn, false, undefined, pathname.startsWith("/app/diario/mei"))}
          {tab("/app/diario/desafios", tr({ en: "Challenges", pt: "Desafios" }), Trophy, false, "tab-challenges")}
          {showPremium && tab("/app/diario/premium", "Premium", Sparkles)}
        </div>
      </nav>
      {touring && <Tour steps={TOUR} onClose={endTour} />}
    </TourContext.Provider>
    </BusinessProvider>
  );
}
