import { diaryDb } from "../diary/db";
import { DiaryError } from "../diary/diary";
import { localized, tr } from "../i18n";

// The real impact area (/impacto): one campaign's figures, from the diary,
// in the app's production database. The prototype's /app/impact stays the
// showroom; nothing here reads it.

type RpcResult<T> = { data: T | null; error: { message: string } | null };
const call = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (diaryDb.rpc as unknown as
    (this: typeof diaryDb, f: string, a?: Record<string, unknown>) => Promise<RpcResult<T>>).call(diaryDb, fn, args);
  if (error) throw new DiaryError(error.message);
  return data as T;
};

export interface Campaign {
  id: string;
  name: string;
  sponsor_name: string;
  is_default: boolean;
  period_start: string;
  period_end: string | null;
  /** From impact_campaigns: the sponsor's logo (sponsor-logos bucket) and link. */
  logo_path?: string | null;
  link_url?: string | null;
  /** invited: only the e-mails EmpowerFI names; open: anyone in the diary joins with a tap. */
  enrolment?: "invited" | "open";
  offers_rewards?: boolean;
  /** The caller is one of the sponsor's people, who set its rewards (or, for EmpowerFI's, its dashboard owners). */
  can_edit_rewards?: boolean;
  /** The other sponsors of the campaign (20270106), by name. */
  cosponsors?: string[];
}

/** One milestone of a sponsor's rewards: a gift handed over by code or link. */
export interface SponsorMilestone {
  code: string;
  threshold_days: number;
  title: string;
  how_to_redeem: string | null;
  redeem_url: string | null;
}

export interface CampaignRewards {
  offers_rewards: boolean;
  can_edit: boolean;
  programme: { version: number; published_at: string; note: string | null; milestones: SponsorMilestone[] | null } | null;
  /** How many women earned each milestone, by code. */
  earned: Record<string, number>;
}

export interface Segment { key: string; women: number; started: number }

export interface BusinessMonth {
  month: string;
  suppressed: boolean;
  women: number | null;
  median_sales_cents?: number;
  /** The mean of the same businesses' sales (20261212). */
  mean_sales_cents?: number;
  median_expenses_cents?: number;
  total_sales_cents?: number;
  positive_share_bps?: number;
  median_growth_bps?: number | null;
  growth_women?: number;
}

export interface ImpactLive {
  campaign: Campaign;
  from: string;
  to: string;
  status: "live" | "not_started";
  as_of: string;
  min_group?: number;
  participation?: {
    authorised: number | null;
    enrolled: number;
    started: number;
    active_7d: number;
    days_recorded: number;
    quiet_days: number;
    days_per_week: number | null;
    median_streak: number | null;
    goals_set: number;
    goals_met: number;
  };
  funnel?: { key: FunnelKey; n: number | null }[];
  /** The WhatsApp onboarding totals EmpowerFI typed (20270123); absent for EmpowerFI's own campaign. */
  onboarding?: Onboarding;
  /** Who is on track for each reward of a sponsor's campaign, as of today (20270125); null for EmpowerFI's own. */
  on_track?: OnTrack | null;
  weekly?: { week_start: string; days_recorded: number; women: number }[];
  reminders?: { sent: number; accepted: number; opened: number };
  channels?: { form: number; voice: number; text: number; median_seconds: number | null };
  business?: {
    consenting: number;
    of: number;
    well_recorded_days: number;
    months: BusinessMonth[];
    payment_mix: Record<string, number> | null;
  };
  segments?: Partial<Record<SegmentKey, Segment[]>>;
}

export type SegmentKey = "sector" | "state" | "formalization" | "finance_control" | "age_range";
export const SEGMENT_KEYS: SegmentKey[] = ["sector", "state", "age_range", "formalization", "finance_control"];

export type FunnelKey =
  | "whatsapp_interested" | "whatsapp_onboarded"
  | "authorised" | "enrolled" | "first_day" | "kept_7" | "kept_30" | "kept_60";

/** How many showed interest (initial onboarding) and started the challenge (final), typed in the console. */
export interface Onboarding {
  interested: number | null;
  onboarded: number | null;
  counted_at: string | null;
}

/**
 * A reward of the campaign -- a milestone, or completing it -- falls on a
 * fixed day for everyone. apt: how many of its women can still earn it, or,
 * once its day is past, earned it.
 */
export interface OnTrackGoal {
  code: string;
  title: string | null;
  /** goal: one of the campaign's own goals (20270216); threshold_days is then its day. */
  kind: "perk" | "partner_benefit" | "completion" | "goal";
  threshold_days: number;
  on: string;
  past: boolean;
  apt: number;
  /** Met by its day, of who signed up and of who started (20270218); null for a milestone. */
  met?: number | null;
  met_started?: number | null;
  points?: number | null;
  required?: boolean | null;
  reward_cents: number | null;
}

/** Who recorded a day in days 1-7, or 24-30, after the campaign (20270218); null until that week is over. */
export interface Continuity {
  days: 7 | 30;
  from: string;
  to: string;
  over: boolean;
  of_started: number | null;
  of_completed: number | null;
}

export interface OnTrack {
  /** The campaign's women with a diary who have not left it: who signed up. */
  women: number;
  /** Of them, who recorded at least one day from its first day (20270218). */
  started?: number;
  /** Who completed it, once it is over (20270218). */
  completed?: number | null;
  goals: OnTrackGoal[];
  continuity?: Continuity[];
}

/** A campaign with goals of its own, rather than milestones. */
export const hasOwnGoals = (t: OnTrack | null | undefined) => !!t && t.goals.some((g) => g.kind === "goal");

export const impacto = {
  campaigns: () => call<Campaign[]>("impact_campaigns"),
  live: (id: string, from?: string | null, to?: string | null) =>
    call<ImpactLive>("impact_live", { p_program_id: id, p_from: from ?? null, p_to: to ?? null }),
  rewards: (id: string) => call<CampaignRewards>("impact_rewards", { p_program_id: id }),
  offerRewards: (id: string, on: boolean) => call<boolean>("impact_rewards_offer", { p_program_id: id, p_on: on }),
  publishRewards: (id: string, milestones: SponsorMilestone[]) =>
    call<{ version: number }>("reward_programme_publish", {
      p_program_id: id,
      p_note: null,
      p_milestones: milestones.map((m) => ({
        code: m.code, threshold_days: m.threshold_days, kind: "perk", title: m.title.trim(),
        how_to_redeem: m.how_to_redeem?.trim() ?? "", ...(m.redeem_url?.trim() ? { redeem_url: m.redeem_url.trim() } : {}),
      })),
    }),
};

/** The open campaign's first step: whoever is in it, named by e-mail or joined with a tap. */
export const FUNNEL_OPEN = localized({
  label: { en: "In the campaign", pt: "Na campanha" },
  hint: { en: "Named by e-mail or joined in the diary", pt: "Incluídas por e-mail ou que aderiram no diário" },
});

/**
 * Why a sponsor's rewards cannot be published yet, or null. None at all is
 * fine: a campaign may offer no reward (20261209). The database
 * checks the same; this only says it before the round trip.
 */
export function rewardsProblem(milestones: SponsorMilestone[]): string | null {
  const days = new Set<number>();
  for (const [i, m] of milestones.entries()) {
    const n = tr({ en: `Reward ${i + 1}: `, pt: `Prêmio ${i + 1}: ` });
    if (!Number.isInteger(m.threshold_days) || m.threshold_days < 1 || m.threshold_days > 3650)
      return n + tr({ en: "days between 1 and 3650.", pt: "dias entre 1 e 3650." });
    if (days.has(m.threshold_days)) return n + tr({ en: "another reward falls on the same day.", pt: "outro prêmio cai no mesmo dia." });
    days.add(m.threshold_days);
    if (!m.title.trim() || m.title.trim().length > 80) return n + tr({ en: "a name of up to 80 characters.", pt: "um nome de até 80 caracteres." });
    if (!m.how_to_redeem?.trim() || m.how_to_redeem.trim().length > 300)
      return n + tr({ en: "say how to redeem it (a code or an instruction), up to 300 characters.", pt: "diga como resgatar (um código ou uma instrução), em até 300 caracteres." });
    if (m.redeem_url?.trim() && !/^https:\/\/\S+$/.test(m.redeem_url.trim()))
      return n + tr({ en: "the link must start with https://", pt: "o link precisa começar com https://" });
  }
  return null;
}

/** A milestone's stable code: kept across versions, so whoever earned it does not earn it again. */
export const newMilestoneCode = () => `m_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

export const FUNNEL: Record<FunnelKey, { label: string; hint: string }> = localized({
  whatsapp_interested: {
    label: { en: "WhatsApp onboarding, initial", pt: "Onboarding WhatsApp inicial" },
    hint: { en: "Showed interest in the campaign", pt: "Tiveram interesse na campanha" },
  },
  whatsapp_onboarded: {
    label: { en: "WhatsApp onboarding, final", pt: "Onboarding WhatsApp final" },
    hint: { en: "Started the challenge", pt: "Iniciaram o desafio" },
  },
  authorised: { label: { en: "Authorised", pt: "Autorizadas" }, hint: { en: "E-mails the campaign names", pt: "E-mails que a campanha inclui" } },
  enrolled: { label: { en: "Signed up", pt: "Cadastradas" }, hint: { en: "Joined the diary", pt: "Entraram no diário" } },
  first_day: { label: { en: "Recorded a day", pt: "Registraram um dia" }, hint: { en: "In this period", pt: "Neste período" } },
  kept_7: { label: { en: "7+ days", pt: "7+ dias" }, hint: { en: "Days recorded in total", pt: "Dias registrados no total" } },
  kept_30: { label: { en: "30+ days", pt: "30+ dias" }, hint: { en: "Days recorded in total", pt: "Dias registrados no total" } },
  kept_60: { label: { en: "60+ days", pt: "60+ dias" }, hint: { en: "Engagement attestation issued", pt: "Atestado de engajamento emitido" } },
});

export const SEGMENT_TITLE = localized({
  sector: { en: "By what she sells", pt: "Por ramo" },
  state: { en: "By state", pt: "Por estado" },
  formalization: { en: "By formalisation", pt: "Por formalização" },
  finance_control: { en: "By how she tracked money before", pt: "Por como controlava o dinheiro antes" },
  age_range: { en: "By age range", pt: "Por faixa etária" },
});

const KEY_LABEL: Record<string, { en: string; pt: string }> = {
  mei: { en: "MEI", pt: "MEI" },
  cnpj: { en: "Other CNPJ", pt: "Outro CNPJ" },
  none: { en: "None", pt: "Nenhum" },
  notebook: { en: "Notebook", pt: "Caderno" },
  spreadsheet: { en: "Spreadsheet", pt: "Planilha" },
  app: { en: "An app", pt: "Aplicativo" },
  memory: { en: "In her head", pt: "De cabeça" },
  outros: { en: "Others (small groups)", pt: "Outros (grupos pequenos)" },
  "não informado": { en: "Not said", pt: "Não informado" },
  "18_24": { en: "18 to 24", pt: "18 a 24 anos" },
  "25_34": { en: "25 to 34", pt: "25 a 34 anos" },
  "35_44": { en: "35 to 44", pt: "35 a 44 anos" },
  "45_54": { en: "45 to 54", pt: "45 a 54 anos" },
  "55_64": { en: "55 to 64", pt: "55 a 64 anos" },
  "65_plus": { en: "65 or over", pt: "65 anos ou mais" },
  prefere_nao_declarar: { en: "Prefer not to say", pt: "Prefere não declarar" },
  pix: { en: "Pix", pt: "Pix" },
  cash: { en: "Cash", pt: "Dinheiro" },
  debit_card: { en: "Debit card", pt: "Cartão de débito" },
  credit_card: { en: "Credit card", pt: "Cartão de crédito" },
  voucher: { en: "Meal voucher", pt: "Voucher (VR/VA)" },
  fiado: { en: "On credit (fiado)", pt: "Fiado" },
};

/** A segment or payment key in words; a free-text sector keeps its own, capitalised. */
export function keyLabel(key: string): string {
  const known = KEY_LABEL[key];
  if (known) return tr(known);
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export const pct = (bps: number | null | undefined) =>
  bps == null ? "—" : `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export const ratio = (a: number, b: number) => (b > 0 ? pct(Math.round((a * 10000) / b)) : "—");

/** One engagement rate: who reached a step, of whom it is counted against. */
export interface Rate {
  key: string;
  label: string;
  hint: string;
  n: number;
  of: number;
}

/**
 * Engagement measured from the WhatsApp onboarding: what share of the women
 * interested finished it, and what share of those who finished it joined the
 * diary, recorded, stayed active and kept going. A rate is left out when
 * either side is missing or its base is zero. Women may join a campaign
 * without the WhatsApp onboarding, so a rate can pass 100%.
 */
export function onboardingRates(data: Pick<ImpactLive, "onboarding" | "participation" | "funnel">): Rate[] {
  const o = data.onboarding;
  if (!o) return [];
  const step = (k: FunnelKey) => data.funnel?.find((f) => f.key === k)?.n ?? null;
  const p = data.participation;
  const rows: (Omit<Rate, "n" | "of"> & { n: number | null | undefined; of: number | null | undefined })[] = [
    { key: "finished", n: o.onboarded, of: o.interested,
      label: tr({ en: "Finished the onboarding", pt: "Concluíram o onboarding" }),
      hint: tr({ en: "Final of the initial", pt: "Final sobre o inicial" }) },
    { key: "enrolled", n: p?.enrolled, of: o.onboarded,
      label: tr({ en: "Joined the diary", pt: "Entraram no diário" }),
      hint: tr({ en: "Signed up, of the final onboarding", pt: "Cadastradas, sobre o onboarding final" }) },
    { key: "first_day", n: p?.started, of: o.onboarded,
      label: tr({ en: "Recorded their first day", pt: "Registraram o primeiro dia" }),
      hint: tr({ en: "In this period, of the final onboarding", pt: "Neste período, sobre o onboarding final" }) },
    { key: "active_7d", n: p?.active_7d, of: o.onboarded,
      label: tr({ en: "Active in the last 7 days", pt: "Ativas nos últimos 7 dias" }),
      hint: tr({ en: "Of the final onboarding", pt: "Sobre o onboarding final" }) },
    { key: "kept_7", n: step("kept_7"), of: o.onboarded,
      label: tr({ en: "Reached 7+ days", pt: "Chegaram a 7+ dias" }),
      hint: tr({ en: "Of the final onboarding", pt: "Sobre o onboarding final" }) },
    { key: "end_to_end", n: step("kept_7"), of: o.interested,
      label: tr({ en: "From interest to 7+ days", pt: "Do interesse aos 7+ dias" }),
      hint: tr({ en: "Of the initial onboarding", pt: "Sobre o onboarding inicial" }) },
  ];
  return rows.filter((r): r is Rate => r.n != null && r.of != null && r.of > 0);
}

/** dd/mm/aaaa from an ISO day. */
export const ddmm = (day: string | null | undefined) => (day ? day.slice(0, 10).split("-").reverse().join("/") : "—");

export function monthName(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  const text = d.toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { month: "long", year: "numeric", timeZone: "UTC" });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface CohortSales {
  /** The month the figures describe: the latest complete month shown. */
  month: string;
  women: number;
  mean_cents: number;
  median_cents: number;
  /** The complete month before it, when it is shown too. */
  previous?: { month: string; mean_cents: number; median_cents: number };
  /** The median's change, in basis points, and which way it went (within ±1%: steady). */
  change_bps?: number;
  trend?: "up" | "down" | "steady";
}

/**
 * The cohort's sales: mean and median of the last complete month shown, and
 * the trend against the complete month before. A month still running is left
 * out of the comparison -- half a month against a whole one would read as a
 * fall -- and suppressed months (under 5 businesses) never count. The trend
 * follows the median, which one large business cannot move.
 */
export function cohortSales(months: BusinessMonth[], to: string): CohortSales | null {
  const running = to.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate();
  const complete = months
    .filter((m) => !m.suppressed && m.median_sales_cents != null && m.mean_sales_cents != null)
    .filter((m) => m.month.slice(0, 7) !== running || Number(to.slice(8, 10)) === lastDay)
    .sort((a, b) => a.month.localeCompare(b.month));
  const last = complete[complete.length - 1];
  if (!last) return null;
  const out: CohortSales = {
    month: last.month, women: last.women ?? 0, mean_cents: last.mean_sales_cents!, median_cents: last.median_sales_cents!,
  };
  const prev = complete[complete.length - 2];
  const monthBefore = new Date(Date.UTC(Number(last.month.slice(0, 4)), Number(last.month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  if (prev && prev.month.slice(0, 7) === monthBefore && prev.median_sales_cents! > 0) {
    out.previous = { month: prev.month, mean_cents: prev.mean_sales_cents!, median_cents: prev.median_sales_cents! };
    out.change_bps = Math.round(((last.median_sales_cents! - prev.median_sales_cents!) * 10000) / prev.median_sales_cents!);
    out.trend = out.change_bps > 100 ? "up" : out.change_bps < -100 ? "down" : "steady";
  }
  return out;
}
