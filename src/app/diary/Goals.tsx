import { Link } from "react-router-dom";
import { CheckCircle2, Circle, CircleSlash } from "lucide-react";
import { tr } from "../i18n";
import { type CampaignGoal, type CampaignReward, ddmm } from "./diary";
import { goalPoints, goalShare, nextStep } from "./goalSteps";
import { Bar } from "./ui";

function goalDetail(g: CampaignGoal) {
  if (g.met) return tr({ en: "Done", pt: "Feito" });
  if (!g.reachable) return tr({ en: "Missed", pt: "Não cumprida" });
  if (g.kind === "streak") {
    return tr({ en: `${g.progress} of ${g.target} days · by ${ddmm(g.due_on)}`, pt: `${g.progress} de ${g.target} dias · até ${ddmm(g.due_on)}` });
  }
  return tr({ en: `By ${ddmm(g.due_on)}`, pt: `Até ${ddmm(g.due_on)}` });
}

/** Her campaign's goals: the points, each goal, and the one next step. */
export function GoalsProgress({ r }: { r: CampaignReward }) {
  const goals = r.goals ?? [];
  const { earned, total } = goalPoints(goals);
  const step = !r.completed && r.on_track !== false ? nextStep(goals) : null;
  return (
    <>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-ui text-4xl font-semibold tabular-nums leading-none">
            {total > 0 ? tr({ en: `${earned} of ${total}`, pt: `${earned} de ${total}` })
              : tr({ en: `${goals.filter((g) => g.met).length} of ${goals.length}`, pt: `${goals.filter((g) => g.met).length} de ${goals.length}` })}
          </p>
          <p className="pt-1 text-sm text-muted-foreground">{total > 0 ? tr({ en: "points", pt: "pontos" }) : tr({ en: "goals", pt: "metas" })}</p>
        </div>
      </div>
      <Bar share={goalShare(goals)} label={tr({ en: "Campaign goals", pt: "Metas da campanha" })} />
      <ul className="divide-y divide-border" aria-label={tr({ en: "Goals", pt: "Metas" })}>
        {goals.map((g) => {
          const Icon = g.met ? CheckCircle2 : g.reachable ? Circle : CircleSlash;
          return (
            <li key={g.code} className="flex items-center gap-3 py-2.5">
              <Icon size={20} aria-hidden="true"
                className={`shrink-0 ${g.met ? "text-accent" : "text-muted-foreground"}`} />
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${g.reachable || g.met ? "" : "text-muted-foreground"}`}>{g.title}</span>
                <span className="block text-xs text-muted-foreground">{goalDetail(g)}</span>
              </span>
              {g.points > 0 && <span className="shrink-0 font-ui text-sm font-semibold tabular-nums">{g.points}</span>}
            </li>
          );
        })}
      </ul>
      {step && (
        <Link to={step.to}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl border-2 border-gold bg-secondary px-4 py-2 text-left transition-colors hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-card">
            <step.icon size={20} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-base font-semibold">{tr(step.label)}</span>
            <span className="block text-sm text-muted-foreground">{step.goal.title}</span>
          </span>
        </Link>
      )}
    </>
  );
}
