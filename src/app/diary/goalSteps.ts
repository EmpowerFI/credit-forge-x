import { Bell, CalendarDays, ClipboardCheck, PiggyBank, Users } from "lucide-react";
import type { CampaignGoal, GoalAction } from "./diary";

/** Her points so far, out of the campaign's (20270216). Points only show progress. */
export function goalPoints(goals: CampaignGoal[]) {
  return {
    earned: goals.reduce((n, g) => n + (g.met ? g.points : 0), 0),
    total: goals.reduce((n, g) => n + g.points, 0),
  };
}

/** The share of the bar: points when the goals carry any, else goals met. */
export function goalShare(goals: CampaignGoal[]) {
  const { earned, total } = goalPoints(goals);
  if (total > 0) return earned / total;
  return goals.length ? goals.filter((g) => g.met).length / goals.length : 0;
}

/** Where each thing a goal asks for is done in the diary. */
const STEP: Record<GoalAction | "streak", { to: string; icon: typeof Bell; label: { en: string; pt: string } }> = {
  signup: { to: "/app/diario/perfil/dados", icon: Users, label: { en: "Complete your sign-up", pt: "Completar o cadastro" } },
  pay_goal: { to: "/app/diario/perfil/negocio", icon: PiggyBank, label: { en: "Set your pay goal", pt: "Definir a meta de pró-labore" } },
  open_days: { to: "/app/diario/perfil/negocio", icon: CalendarDays, label: { en: "Set the days you open", pt: "Definir os dias de funcionamento" } },
  reminder: { to: "/app/diario/perfil/lembretes", icon: Bell, label: { en: "Choose your reminder time", pt: "Escolher o horário do lembrete" } },
  conexoes: { to: "/app/diario/conexoes", icon: Users, label: { en: "Fill in Conexões", pt: "Preencher Conexões" } },
  streak: { to: "/app/diario", icon: ClipboardCheck, label: { en: "Record today", pt: "Registrar o dia" } },
};

/** The next thing to do: the first goal not met that she can still meet, and its first step. */
export function nextStep(goals: CampaignGoal[]) {
  const g = goals.find((x) => !x.met && x.reachable);
  if (!g) return null;
  const key = g.kind === "streak" ? "streak" : g.pending?.[0];
  return key ? { goal: g, ...STEP[key] } : null;
}
