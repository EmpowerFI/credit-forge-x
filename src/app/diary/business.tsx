import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Settings } from "lucide-react";
import { tr } from "../i18n";
import { BUSINESSES_KEY, diary, setCallsBusiness } from "./diary";
import { BusinessContext, businessLabel, storeKey, stored, useBusiness } from "./businessState";

export function BusinessProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: BUSINESSES_KEY, queryFn: diary.businesses });
  const [picked, setPicked] = useState<string | null>(() => stored(userId));
  const all = useMemo(() => list.data ?? [], [list.data]);
  const active = useMemo(() => all.filter((b) => !b.archived), [all]);
  // The one she picked if it is still hers, else her first.
  const current = all.find((b) => b.id === picked) ?? all.find((b) => b.is_first);

  // The calls follow what is on screen. Set while rendering, before any child
  // asks for anything; whatever was read for another business is read again.
  const sent = useRef<string | null>(null);
  const id = current && !current.is_first ? current.id : null;
  if (sent.current !== id) {
    sent.current = id;
    setCallsBusiness(id);
    if (list.data) {
      queueMicrotask(() => {
        for (const key of [["diary", "history"], ["diary", "sessions"]]) {
          void queryClient.cancelQueries({ queryKey: key }).then(() => queryClient.resetQueries({ queryKey: key }));
        }
      });
    }
  }

  const select = useCallback((next: string) => {
    setPicked(next);
    try {
      localStorage.setItem(storeKey(userId), next);
    } catch {
      // Memory only.
    }
  }, [userId]);

  const value = useMemo(() => ({ all, active, current, select }), [all, active, current, select]);
  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

/**
 * Which business: a row of choices at the top of Today, History and Reports,
 * only when she has more than one. Today offers only the ones she can record in,
 * and a way to the chosen one's profile, opening days and pay goal.
 */
export function BusinessSwitcher({ includeArchived = false, settings = false }: { includeArchived?: boolean; settings?: boolean }) {
  const { all, active, current, select } = useBusiness();
  const options = includeArchived ? all : active;
  if (options.length < 2 && (!current || options.some((b) => b.id === current.id))) return null;
  const chips = (
    <div role="radiogroup" aria-label={tr({ en: "Business", pt: "Negócio" })} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {options.map((b) => {
        const on = b.id === current?.id;
        return (
          <button key={b.id} type="button" role="radio" aria-checked={on} onClick={() => select(b.id)}
            className={`min-h-11 shrink-0 rounded-full border-2 px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}>
            {businessLabel(b)}
            {b.archived && <span className="font-normal"> · {tr({ en: "archived", pt: "arquivado" })}</span>}
          </button>
        );
      })}
    </div>
  );
  if (!settings) return chips;
  return (
    <div className="space-y-1">
      {chips}
      <Link to="/app/diario/perfil/negocio"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Settings size={16} aria-hidden="true" />
        {tr({ en: `Settings of ${businessLabel(current)}`, pt: `Ajustes de ${businessLabel(current)}` })}
      </Link>
    </div>
  );
}
