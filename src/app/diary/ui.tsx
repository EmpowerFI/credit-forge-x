import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { brl } from "./diary";
import { tr } from "../i18n";

// The diary's building blocks after the design review of December 2026:
// serif titles, sans values with tabular figures, cards of 14px corners
// spaced on an 8px grid, money in its own colour and never by colour alone.

/** A card: white on the cream field, a hairline border. */
export function Card({ children, className = "", labelledBy, tour }: {
  children: ReactNode; className?: string; labelledBy?: string; tour?: string;
}) {
  return (
    <section data-tour={tour} aria-labelledby={labelledBy} className={`space-y-3 rounded-xl border border-border bg-card p-4 ${className}`}>
      {children}
    </section>
  );
}

/** A card's title, in the brand's serif. */
export function CardTitle({ id, children, aside }: { id?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="font-heading text-lg font-semibold leading-snug">{children}</h2>
      {aside && <span className="shrink-0 text-sm font-semibold">{aside}</span>}
    </div>
  );
}

/** An amount in reais, in the sans with tabular figures. A negative one keeps its minus sign. */
export function Money({ cents, tone, size = "lg", signed = false, className = "" }: {
  cents: number; tone?: "sales" | "expense" | "personal" | "positive" | "alert"; size?: "sm" | "md" | "lg" | "xl"; signed?: boolean; className?: string;
}) {
  const color = tone ? { sales: "text-sales", expense: "text-expense", personal: "text-personal", positive: "text-positive", alert: "text-alert" }[tone] : "";
  const sizes = { sm: "text-sm", md: "text-lg", lg: "text-2xl", xl: "text-[1.75rem] leading-tight" };
  const text = cents < 0 ? `−${brl(-cents)}` : signed && cents > 0 ? `+ ${brl(cents)}` : brl(cents);
  return <span className={`whitespace-nowrap font-ui font-semibold tabular-nums ${sizes[size]} ${color} ${className}`}>{text}</span>;
}

/** A thin progress bar. `share` runs from 0 to 1; the label names it for a screen reader. */
export function Bar({ share, label, tone = "gold", valueText }: {
  share: number; label: string; tone?: "gold" | "sales" | "positive"; valueText?: string;
}) {
  const pct = Math.max(0, Math.min(1, share)) * 100;
  const fill = tone === "gold" ? "bg-gold" : tone === "sales" ? "bg-sales" : "bg-positive";
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label} aria-valuetext={valueText}
      className="h-2 overflow-hidden rounded-full bg-secondary">
      <div className={`h-full rounded-full ${fill} ${pct > 0 ? "min-w-2" : ""}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** "Ver relatório ›": a quiet link to the screen that holds the rest. */
export function MoreLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to}
      className="inline-flex min-h-10 items-center gap-0.5 text-sm font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
      <ChevronRight size={16} aria-hidden="true" />
    </Link>
  );
}


/**
 * The two pages under Relatórios, side by side at the top: her business and her
 * MEI. Underlined in gold, so it never reads as the MEI's own tabs below it
 * (founder, 22/12/2026: Meu MEI was too hidden inside the profile).
 */
export function ReportPages() {
  const page = (to: string, label: string) => (
    <NavLink to={to} end
      className={({ isActive }) =>
        `flex min-h-11 items-center border-b-2 font-heading text-xl font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          isActive ? "border-gold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
        }`}>
      {label}
    </NavLink>
  );
  return (
    <nav aria-label={tr({ en: "Reports", pt: "Relatórios" })} className="flex gap-6">
      {page("/app/diario/relatorios", tr({ en: "My business", pt: "Meu negócio" }))}
      {page("/app/diario/mei", tr({ en: "My MEI", pt: "Meu MEI" }))}
    </nav>
  );
}
