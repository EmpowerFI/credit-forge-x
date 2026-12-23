import { diaryDb } from "./db";
import { localized, tr } from "../i18n";
import type { PdfAnswer } from "./statement";

// The entrepreneur's daily diary, in the browser (/app/diario). Everything
// here goes through the diary_* functions, which find her by her session;
// nothing sends an entrepreneur id. They live in the mobile app's database
// (db.ts), whose generated types this repository does not carry, so they are
// called through one untyped door.

type RpcResult<T> = { data: T | null; error: { message: string; code?: string } | null };
const rpc = <T>(fn: string, args?: Record<string, unknown>) =>
  (diaryDb.rpc as unknown as (this: typeof diaryDb, f: string, a?: Record<string, unknown>) => Promise<RpcResult<T>>)
    .call(diaryDb, fn, args);

export class DiaryError extends Error {
  constructor(public readonly key: string) {
    super(key);
  }
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc<T>(fn, args);
  if (error) throw new DiaryError(error.message);
  return data as T;
}

/** The react-query key of her profile, under which every diary query sits. */
export const PROFILE_KEY = ["diary", "profile"] as const;

/** Her businesses (20270128). Not under "history": switching business does not refetch the list. */
export const BUSINESSES_KEY = ["diary", "businesses"] as const;
export const PREMIUM_KEY = ["diary", "premium"] as const;

/** What a business is: each of hers has its own (20270128). Only the first may go unnamed. */
export interface BusinessProfile {
  name: string | null;
  sector: string | null;
  city: string | null;
  state_uf: string | null;
  months_operating: number | null;
  formalization: "mei" | "cnpj" | "none" | null;
}

/**
 * One of her businesses (20270128), with its own profile, open days and pay
 * goal. Her first one's are mirrored onto her profile, where credit reads them.
 */
export interface DiaryBusiness extends BusinessProfile {
  id: string;
  is_first: boolean;
  archived: boolean;
  open_days: number[] | null;
  monthly_need_cents: number | null;
  created_at: string;
}

/** One option of Conexões' list (20270205), her sector's first. */
export interface MatchOption {
  slug: string;
  label_pt: string;
  label_en: string;
  /** For her business's sector. */
  mine: boolean;
  /** For every business. */
  general: boolean;
}

/** What a business offers and looks for in Conexões, and whether it may be contacted. */
export interface MatchProfile {
  /** In Conexões and seeing the others: visible, with something chosen (D9). */
  joined: boolean;
  offers: string[];
  wants: string[];
  visible: boolean;
  whatsapp_ok: boolean;
  /** Her number as she confirmed it, or her app phone as a suggestion. */
  whatsapp: string | null;
  /** Taken out by the console after a report. */
  removed: boolean;
}

/** A business that fits hers. Never a woman's name nor a number. */
export interface Match {
  business_id: string;
  name: string | null;
  sector: string | null;
  city: string | null;
  state: string | null;
  /** What it offers that she looks for. */
  they_offer: string[];
  /** What it looks for that she offers. */
  they_want: string[];
  mutual: boolean;
  can_contact: boolean;
}

export type MatchReportReason = "spam" | "fake" | "abuse" | "other";

/** +5511987654321 as she writes it: (11) 98765-4321. */
export function phoneText(e164: string | null): string {
  const d = (e164 ?? "").replace(/\D/g, "").replace(/^55/, "");
  if (d.length < 10) return d;
  return `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`;
}

/** Conexões' queries, per business: switching business reads the other's. */
export const conexoesKey = (businessId: string | undefined) => ["diary", "conexoes", businessId ?? "first"] as const;

/**
 * The business the diary's calls are about. Every call that reads or writes a
 * business's lines, days or settings sends it; without one, the server reads
 * her first business. Set by BusinessProvider, which also refetches what was
 * read for the previous one.
 */
let selectedBusiness: string | null = null;
export const setCallsBusiness = (id: string | null) => {
  selectedBusiness = id;
};
const biz = () => (selectedBusiness ? { p_business_id: selectedBusiness } : {});

/**
 * The weekly AI tip is parked (founder's decision, 09/12/2026). Nothing shows
 * it, nothing asks for it (so no week is sent to the AI), and nothing promises
 * it: not Hoje, Relatórios, the assistant's settings, the tour or the consent.
 * A build-time constant, like BILLING_PARKED, so no environment can be
 * misconfigured into showing it. The readings already written, the switch
 * and the diary-reading function stay as they are: setting this to false
 * brings everything back.
 */
export const WEEKLY_TIP_PARKED = true;

/**
 * The week's goal ("meta da semana"), parked (founder decision, 15 Dec 2026):
 * she is no longer asked for one, and no progress line, congratulation or
 * last-week note appears, in the app or on WhatsApp. A build-time constant, as
 * WEEKLY_TIP_PARKED; the goals already set and the journal_goal_* functions
 * stay as they are, so setting this to false brings everything back. Keep it
 * in step with WEEK_GOAL_PARKED in platform/supabase/functions/_shared/journal.ts.
 */
export const WEEK_GOAL_PARKED = true;

/** The consent wording's version, recorded with her enrolment. Change it whenever CONSENT changes. */
export const CONSENT_TEXT_VERSION = WEEKLY_TIP_PARKED ? "web-2026-12e" : "web-2026-12d";

/**
 * The wordings that already asked whether to count her business in the
 * impact figures. Whoever enrolled under one of these has answered it, so the
 * one-time question is not asked again when the wording moves on for another
 * reason. "web-2026-12b" only drops the voice paragraph (voice left the diary);
 * "web-2026-12c" sets the same points as titled items, and says she deletes
 * her account herself, under Reminders. "web-2026-12d" adds the AI that writes
 * the weekly reading. "web-2026-12e" is "web-2026-12c" again, while the weekly
 * tip is parked.
 */
export const IMPACT_ASKED_IN = ["web-2026-12", "web-2026-12b", "web-2026-12c", "web-2026-12d", "web-2026-12e"];

/** The wordings that already tell her the weekly reading is written by AI. Anyone else is told once, on Hoje. */
export const AI_TOLD_IN = ["web-2026-12d"];

// ------------------------------------------------------------------ shapes

export interface DiaryProfile {
  enrolled: boolean;
  today: string;
  name?: string;
  reminders?: { enabled: boolean; remind_at: string; time_zone: string };
  devices?: number;
  /** Not enrolled yet, but she has an account in the EmpowerFI app: what it already knows. */
  from_app?: FromApp | null;
  /** The campaign her days count for today; EmpowerFI's own when she is in none. */
  campaign?: {
    name: string;
    sponsor_name: string;
    is_default: boolean;
    until: string | null;
    offers_rewards?: boolean;
    /** The sponsor's logo in the public sponsor-logos bucket, and where it links. */
    logo_path?: string | null;
    link_url?: string | null;
    /** She joined it by herself (an open campaign), so she may leave it. */
    joined_herself?: boolean;
    /** She has left it: today is its last day. */
    leaving?: boolean;
  } | null;
  /** The icon that marks a day recorded in her week (a PROGRESS_ICONS code). */
  progress_emoji?: string;
  /** The ISO weekdays her business opens (1 = Monday ... 7 = Sunday): her week's base. */
  open_days?: number[];
  /** Whether the weekly reading is written by AI (true) or in fixed sentences only. */
  ai_reading?: boolean;
  /** Every reward she has earned, newest first. */
  rewards?: Reward[];
  /** Her latest answer to "count my business in impact figures", and the wording it was given under. */
  impact_consent?: { share: boolean; text_version: string } | null;
}

/** Her app account, as the diary may reuse it. declared: she made the app's woman-of-18 declaration. */
export interface FromApp {
  name: string | null;
  city: string | null;
  state_uf: string | null;
  business_name: string | null;
  sector: string | null;
  /** The app's answer, in its own buckets (AGE_RANGES), when she gave one. */
  age_range?: AgeRange | null;
  declared: boolean;
}

export type PaymentMethod = "pix" | "cash" | "debit_card" | "credit_card" | "voucher" | "fiado";
/**
 * Why a day had no money in or out: the business did not open, it opened and
 * sold nothing, or she worked for a client who had already paid (a session of
 * a package paid in advance). Only "closed" takes the day out of her open days.
 */
export type QuietReason = "closed" | "no_sales" | "prepaid";

export type Category =
  | "stock" | "packaging" | "fees" | "app_fees" | "transport" | "rent_utilities"
  | "marketing" | "staff" | "withdrawal" | "equipment" | "debt" | "other";

/** One line, as journal_record takes it. */
export interface Line {
  kind: "sale" | "expense";
  amount_cents: number;
  payment_method: PaymentMethod;
  category?: Category;
  due_on?: string;
  installments?: number;
  /** A sale of a package: how many sessions it pays for (20270122). */
  sessions?: number;
}

export interface DaySummary {
  day: string;
  quiet: boolean;
  quiet_reason: QuietReason | null;
  sales_cents: number;
  expenses_cents: number;
  week_kept: number;
  week_days: number;
}

/** A reward she earned: what, how to redeem it, and, in a sponsor's campaign, whose it is. */
export interface Reward {
  title: string;
  kind: string;
  how_to_redeem: string | null;
  redeem_url?: string | null;
  sponsor_name?: string | null;
  status?: "granted" | "awaiting_consent";
  granted_at?: string;
}

/** A sponsor of a real campaign she is in today: its logo opens the page it named. */
export interface DiarySponsor {
  name: string;
  logo_path: string | null;
  link_url: string | null;
  campaigns: string[];
}

/** Her reward wallet on Solana devnet (20270104): what is in it, where it goes, what went out. */
export interface DiaryRewards {
  network: "devnet";
  decimals: number;
  paid_units: number;
  withdrawn_units: number;
  balance_units: number;
  destination: string | null;
  destination_active_from: string | null;
  in_flight: { kind: "set_payout" | "withdraw_reward"; status: "pending" | "sent"; destination: string; created_at: string } | null;
  last_failed: { kind: "set_payout" | "withdraw_reward"; created_at: string } | null;
  withdrawals: { amount_units: number; destination: string; confirmed_at: string; signature: string }[];
}

/**
 * A strategic partner of EmpowerFI's (20270103): one tied to no campaign shows to
 * every entrepreneur; one tied to campaigns (20270106), only to the women in them.
 */
export interface DiaryPartner {
  name: string;
  description: string | null;
  logo_path: string | null;
  link_url: string | null;
  /** Her campaigns this partner is part of; empty for a partner of everyone. */
  campaigns?: string[];
}

/** An open campaign she can join with one tap. blocked_by: the campaign she is already named in for later. */
export interface OpenCampaign {
  id: string;
  name: string;
  description: string | null;
  sponsor_name: string;
  period_end: string;
  logo_path: string | null;
  link_url: string | null;
  offers_rewards: boolean;
  /** What each woman who completes it receives, in cents of reward_currency (20270107); null when none. */
  reward_cents?: number | null;
  /** Since 20270115: BRL (absent before) or USD, and, for USD, the approximate value in reais. */
  reward_currency?: RewardCurrency;
  reward_brl_approx_cents?: number | null;
  blocked_by: string | null;
  /** The campaign's first day, and whether joining today can still earn its reward (20270125). */
  period_start?: string;
  reward_reachable?: boolean;
}

/** Her campaign's reward and how far along she is (diary_campaign_reward, 20270107). */
export interface CampaignReward {
  campaign: string;
  reward_cents: number;
  reward_currency?: RewardCurrency;
  reward_brl_approx_cents?: number | null;
  /** The campaign's first day (20270125): the reward counts from it, not from when she joined. */
  from?: string;
  /** The campaign's last day for her. */
  until: string;
  /** Whether she can still receive it: no week of the campaign so far with two open days missed (20270125). */
  on_track?: boolean;
  /** Every day of the campaign, and how many have come that she recorded or her business was closed (20270126). */
  open_days: number;
  kept: number;
  completed: boolean;
  paid_at: string | null;
  /** A campaign with its own goals (20270216): each, in order. Null for a campaign with none. */
  goals?: CampaignGoal[] | null;
}

/** Something she does in the web app that a campaign's goal asks for (20270216). */
export type GoalAction = "signup" | "pay_goal" | "open_days" | "reminder" | "conexoes";

/** One goal of her campaign and where she stands on it (20270216). */
export interface CampaignGoal {
  code: string;
  title: string;
  kind: "actions" | "streak";
  points: number;
  required: boolean;
  /** The goal's last day, inclusive. */
  due_on: string;
  met: boolean;
  /** Actions done, or the days of her current run, out of target. */
  progress: number;
  target: number;
  /** She can still meet it. */
  reachable: boolean;
  /** For actions: the ones not done yet, in order. */
  pending: GoalAction[] | null;
}

export interface Progress {
  streak_days: number;
  earned: (Reward & { code: string; partner_name: string | null; threshold_days: number })[];
  next: { title: string; days_left: number } | null;
}

export interface WeekGoal {
  kind: "days" | "sales";
  target: number;
  met: boolean;
  days_kept: number;
  sales_cents: number;
}

export interface GoalAfter {
  goal: WeekGoal | null;
  just_met: boolean;
  run: number | null;
  last_week: (WeekGoal & { run: number }) | null;
  ask: boolean;
  reference: { days_kept: number; sales_cents: number } | null;
}

export interface AfterRecord {
  recorded: { status: "recorded" | "no_activity" | "duplicate"; day?: string };
  summary: DaySummary;
  progress?: Progress;
  goal?: GoalAfter;
}

/** Sessions of packages paid in advance (20270122): on one day, and in all. */
export interface SessionCounts {
  day: string;
  on_day: number;
  sold: number;
  delivered: number;
}

/** "1 sessão", "5 sessões". */
export const sessionsLabel = (n: number) =>
  n === 1 ? tr({ en: "1 session", pt: "1 sessão" }) : tr({ en: `${n} sessions`, pt: `${n} sessões` });

/** Paid and still to deliver; never below zero (sessions of packages sold before the count began). */
export const sessionsToDeliver = (c: SessionCounts | null | undefined) => (c ? Math.max(0, c.sold - c.delivered) : 0);

export interface HistoryEntry {
  id: string;
  kind: "sale" | "expense";
  amount_cents: number;
  payment_method: PaymentMethod;
  due_on: string | null;
  installments: number;
  category: Category | null;
  /** A sale of a package: how many sessions it paid for (20270122). */
  sessions?: number | null;
  voided: boolean;
}

/**
 * Her Diário Premium (20270206). state: paid (active or grace, from phase 2),
 * trial, comp (given by EmpowerFI or by a campaign milestone), ended (she had
 * it and it is over) or none. remind: a trial with 8 days or fewer left.
 * offer: whether Premium is offered at all, and its price; closed, the diary
 * shows nothing of Premium to whoever never had it.
 */
export interface DiaryPremium {
  premium: boolean;
  state: "active" | "grace" | "trial" | "comp" | "ended" | "none";
  until: string | null;
  days_left: number | null;
  remind: boolean;
  trial_used: boolean;
  trial_started_on: string | null;
  trial_ends_on: string | null;
  plan: "monthly" | "annual" | null;
  comp_source: "console" | "campaign" | null;
  comp_campaign: string | null;
  offer: { open: boolean; monthly_cents: number | null; annual_cents: number | null; trial_days: number };
  /** Her campaign's milestones that give Premium (20270207); absent before that migration. */
  milestones?: PremiumMilestone[];
  /** What she pays (20270212), whether or not it gives Premium today; absent before that migration. */
  subscription?: PremiumSubscription | null;
  can_subscribe?: { monthly: boolean; annual: boolean };
  /** The PSP already has her CPF/CNPJ: the diary does not ask again. */
  has_payer?: boolean;
  /** The QR code she is paying, while it is valid. */
  checkout?: PremiumCheckout | null;
  /** Her subscription runs on the dev simulator. */
  simulated?: boolean;
  payments?: PremiumPayment[];
}

export type PremiumPlan = "monthly" | "annual";

export interface PremiumSubscription {
  plan: PremiumPlan;
  price_cents: number;
  starts_on: string | null;
  paid_until: string;
  renews: boolean;
  next_charge_on: string | null;
  /** The last monthly charge failed and is being tried again. */
  failed: boolean;
  /** Until when she may have her money back (7 days from paying). */
  refund_until: string | null;
}

export interface PremiumCheckout {
  id: string;
  plan: PremiumPlan;
  price_cents: number;
  starts_on: string;
  paid_until: string;
  pix_payload: string;
  /** Who her bank will show as charging. */
  payee: string;
  expires_at: string;
  simulated: boolean;
}

export interface PremiumPayment {
  plan: PremiumPlan;
  amount_cents: number | null;
  due_on: string | null;
  paid_on: string | null;
  status: "overdue" | "received" | "refunded";
  starts_on: string | null;
  paid_until: string | null;
  receipt_url: string | null;
  /** Her nota fiscal once the city authorized it (20270215); the simulator's has no PDF. */
  invoice?: { number: string | null; url: string | null } | null;
}

/** What the dev simulator can make happen (diary-billing, simulator only). */
export type PremiumSimulation = "pay" | "bank_refuses" | "to_due_day" | "charge_paid" | "charge_fails" | "bank_cancels";

export type PremiumBillingAction =
  | { action: "subscribe"; plan: PremiumPlan; document?: string }
  | { action: "cancel" }
  | { action: "refund" }
  | { action: "simulate"; what: PremiumSimulation };

export interface PremiumMilestone {
  code: string;
  title: string;
  threshold_days: number;
  days: number;
  earned: boolean;
}

/** A business's CNPJ data (20270208), from the registry or typed by her. */
export interface MeiFiscal {
  cnpj: string;
  legal_name: string | null;
  cnae_code: string | null;
  cnae_text: string | null;
  opened_on: string | null;
  is_mei: boolean | null;
  activities: ("comercio" | "industria" | "servicos")[];
  source: "typed" | "brasilapi" | "minhareceita" | "cnpja";
  updated_at: string;
}

/**
 * A business's MEI year (20270208): the limit (proportional in the opening
 * year), revenue so far by competência month by month, and how near the
 * limit it is. Businesses sharing a CNPJ share the limit.
 */
export interface DiaryMei {
  business_id: string;
  fiscal: MeiFiscal | null;
  year: number;
  today: string;
  limit_cents: number;
  proportional: boolean;
  sales_cents: number;
  months: { month: number; cents: number }[];
  shared_businesses: number;
  level: "ok" | "near" | "over" | "far_over";
}

export type MeiFiscalInput = Partial<Omit<MeiFiscal, "updated_at">> & { cnpj: string };

export type MeiActivity = MeiFiscal["activities"][number];

/** One activity's month in the monthly report: the total, and how much had a nota fiscal. */
export interface MeiReportLine { total_cents: number; with_nf_cents: number; without_nf_cents: number }

/** A report she made (20270209), frozen as it was: readable with or without Premium (D7). */
export interface MeiReport {
  id: string;
  kind: "month" | "dasn";
  business_id: string;
  cnpj: string;
  legal_name: string | null;
  year: number;
  month: number | null;
  total_cents: number;
  lines: Partial<Record<MeiActivity, MeiReportLine>> & { icms_cents?: number; iss_cents?: number; had_employee?: boolean };
  partial: boolean;
  generated_at: string;
}

/** The month as the report will show it, and the report she already made for it. */
export interface MeiReportDraft {
  business_id: string;
  year: number;
  month: number;
  total_cents: number;
  activities: MeiActivity[];
  partial: boolean;
  saved: MeiReport | null;
}

/** The year's DASN-SIMEI as the diary sees it. months_missing: months with sales and no up-to-date report. */
export interface DasnDraft {
  business_id: string;
  year: number;
  total_cents: number;
  activities: MeiActivity[];
  icms_cents: number;
  months_missing: number[];
  partial: boolean;
  deadline: string;
  saved: MeiReport | null;
}

/** The DAS of a year, as the table by year gives it (20270210). estimated: the year is not filled in yet. */
export interface MeiDasValue {
  year: number;
  from_year: number;
  estimated: boolean;
  inss_cents: number;
  icms_cents: number;
  iss_cents: number;
  extra_cents: number;
  total_cents: number | null;
}

/** Meu MEI's DAS card (20270210): the next DAS, last month's if overdue, the DASN and her notices. */
export interface MeiDas {
  business_id: string;
  cnpj: string;
  today: string;
  activities: MeiActivity[];
  pgmei_url: string;
  dasn_url: string;
  next: {
    year: number; month: number; due_on: string; value: MeiDasValue | null; paid_on: string | null;
    reserved_cents: number; weeks_left: number; per_week_cents: number;
  };
  overdue: { year: number; month: number; due_on: string } | null;
  dasn: { year: number; deadline: string; sent_on: string | null } | null;
  alerts: { enabled: boolean; has_device: boolean };
}

/**
 * Her Atestado de engajamento (20270203): building until sixty days of diary,
 * issued at sixty, complete at ninety. An attestation that she kept her diary,
 * never of credit.
 */
export interface Attestation {
  status: "building" | "issued" | "complete";
  days_kept: number;
  issue_days: number;
  complete_days: number;
  since: string;
  to: string;
  issued_on: string | null;
  completed_on: string | null;
  business: { name: string | null; sector: string | null; city: string | null; state: string | null } | null;
  months: { period: string; complete: boolean; days_kept: number; sales_cents: number; expenses_cents: number; result_cents: number }[];
  payment: { method: PaymentMethod; lines: number; cents: number; total_lines: number } | null;
  biggest_fixed: { category: Category; cents: number } | null;
  biggest_variable: { category: Category; cents: number } | null;
}

/** The money that moved on a day: lines paid on the spot, and instalments falling due that day. */
export interface DayCash {
  sales_cents: number;
  expenses_cents: number;
  taken_home_cents: number;
}

export interface HistoryDay {
  day: string;
  no_activity: boolean;
  quiet_reason: QuietReason | null;
  /** Sessions paid in advance delivered that day (20270122). */
  sessions?: number;
  /** What moved that day; absent from a database older than 20261221. */
  money?: DayCash;
  /** Instalments of lines from other days that fell due that day (20270113). */
  falling_due?: FallingDue[];
  /** What the day's own lines leave for later: not in that day's figures (20270113). */
  later_cents?: { sales: number; expenses: number };
  entries: HistoryEntry[];
}

/** One instalment of a line from another day, falling due on this one. */
export interface FallingDue {
  kind: "sale" | "expense";
  category: Category | null;
  /** Since 20270114; absent before. */
  payment_method?: PaymentMethod;
  amount_cents: number;
  instalment: number;
  installments: number;
  from_day: string;
}

export interface GoalNow {
  goal: WeekGoal | null;
  reference?: { days_kept: number; sales_cents: number };
  max_days?: number;
}

// ------------------------------------------------------------------ calls

export const diary = {
  profile: () => call<DiaryProfile>("diary_profile"),
  enrol: (profile: EnrolForm) =>
    call<string>("diary_enrol", { p_profile: profile, p_text_version: CONSENT_TEXT_VERSION }),
  record: (args: { requestId: string; day: string; lines: Line[]; noActivity?: boolean; quietReason?: QuietReason | null; seconds?: number }) =>
    call<AfterRecord>("diary_record", {
      p_request_id: args.requestId,
      p_day: args.day,
      p_entries: args.lines,
      p_no_activity: args.noActivity ?? false,
      p_quiet_reason: args.quietReason ?? null,
      p_seconds: args.seconds ?? null,
      ...biz(),
    }),
  history: (days = 31) => call<HistoryDay[]>("diary_history", { p_days: days, ...biz() }),
  /** Opens an import of a bank statement for the business on screen (20270130): what it is, not its content. */
  statementStart: (args: { format: "ofx" | "csv" | "pdf"; bank: string | null; from: string; to: string; suggested: number }) =>
    call<{ id: string; since: string; today: string }>("diary_statement_start", {
      p_business_id: selectedBusiness, p_format: args.format, p_bank: args.bank,
      p_period_from: args.from, p_period_to: args.to, p_lines_suggested: args.suggested,
    }),
  /** One past day's movements she confirmed from an import, as ordinary lines. */
  statementRecord: (args: { importId: string; requestId: string; day: string; lines: Line[] }) =>
    call<{ recorded: { status: string; lines?: number }; summary: DaySummary }>("diary_statement_record", {
      p_import_id: args.importId, p_request_id: args.requestId, p_day: args.day, p_entries: args.lines,
    }),
  /** Her days, whichever business kept them: what the campaign counts. Lines are not included. */
  herDays: (days = 7) => call<HistoryDay[]>("diary_her_days", { p_days: days }),
  businesses: () => call<DiaryBusiness[]>("diary_businesses"),
  matchOptions: () => call<MatchOption[]>("diary_match_options", { p_business_id: selectedBusiness }),
  matchProfile: () => call<MatchProfile>("diary_match_profile", { p_business_id: selectedBusiness }),
  matchProfileSet: (p: { offers: string[]; wants: string[]; visible: boolean; whatsappOk: boolean; whatsapp: string | null }) =>
    call<MatchProfile>("diary_match_profile_set", {
      p_business_id: selectedBusiness, p_offers: p.offers, p_wants: p.wants, p_visible: p.visible,
      p_whatsapp_ok: p.whatsappOk, p_whatsapp: p.whatsappOk ? p.whatsapp : null,
    }),
  matches: () => call<{ joined: boolean; matches: Match[] }>("diary_matches", { p_business_id: selectedBusiness }),
  /** The wa.me link to a business that allowed it; at most 5 businesses a day. */
  matchContact: (other: string) =>
    call<{ url: string }>("diary_match_contact", { p_business_id: selectedBusiness, p_other_business_id: other }),
  matchHide: (other: string) =>
    call<{ status: string }>("diary_match_hide", { p_business_id: selectedBusiness, p_other_business_id: other }),
  matchReport: (other: string, reason: MatchReportReason, details: string | null) =>
    call<{ status: string }>("diary_match_report", {
      p_business_id: selectedBusiness, p_other_business_id: other, p_reason: reason, p_details: details,
    }),
  addBusiness: (profile: BusinessProfile) => call<DiaryBusiness>("diary_business_add", { p_profile: profile }),
  updateBusiness: (id: string, profile: BusinessProfile) =>
    call<DiaryBusiness>("diary_business_update", { p_business_id: id, p_profile: profile }),
  archiveBusiness: (id: string, archived: boolean) =>
    call<DiaryBusiness>("diary_business_archive", { p_business_id: id, p_archived: archived }),
  voidEntry: (entryId: string) => call<{ status: "voided" | "already_voided" }>("diary_void_entry", { p_entry_id: entryId }),
  correctEntry: (entryId: string, line: Line, requestId: string) =>
    call<{ status: "corrected" | "duplicate" }>("diary_correct_entry", { p_entry_id: entryId, p_entry: line, p_request_id: requestId }),
  goalNow: () => call<GoalNow>("diary_goal_now"),
  goalAnswer: (choice: "days" | "sales" | "skip", target?: number) =>
    call<{ status: string }>("diary_goal_answer", { p_choice: choice, p_target: target ?? null }),
  setReminders: (enabled: boolean, remindAt?: string) =>
    call<{ enabled: boolean; remind_at: string }>("diary_reminders_set", { p_enabled: enabled, p_remind_at: remindAt ?? null }),
  reminderOpened: (reminderId: string) => call<null>("diary_reminder_opened", { p_reminder_id: reminderId }),
  pushSubscribe: (endpoint: string, p256dh: string, auth: string) =>
    call<{ devices: number }>("diary_push_subscribe", {
      p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_user_agent: navigator.userAgent,
    }),
  setImpactConsent: (share: boolean) =>
    call<{ share: boolean }>("diary_impact_consent_set", { p_share: share, p_text_version: CONSENT_TEXT_VERSION }),
  pushUnsubscribe: (endpoint: string) => call<{ devices: number }>("diary_push_unsubscribe", { p_endpoint: endpoint }),
  categories: () => call<{ slug: string; label: string; icon: string | null }[]>("diary_categories"),
  setEmoji: (emoji: string) => call<string>("diary_emoji_set", { p_emoji: emoji }),
  forget: () => call<{ erased: boolean }>("diary_account_forget", { p_confirmation: "EXCLUIR" }),
  openCampaigns: () => call<OpenCampaign[]>("diary_campaigns"),
  campaignReward: () => call<CampaignReward | null>("diary_campaign_reward"),
  /** Her Conta.vc user, without the "@", or null (20270115). */
  contavc: () => call<string | null>("diary_contavc_get"),
  setContavc: (handle: string) => call<string | null>("diary_contavc_set", { p_handle: handle }),
  sponsors: () => call<DiarySponsor[]>("diary_sponsors"),
  partners: () => call<DiaryPartner[]>("diary_partners"),
  joinCampaign: (id: string) => call<{ starts_on: string; until: string }>("diary_campaign_join", { p_program_id: id }),
  leaveCampaign: () => call<{ ends_on: string }>("diary_campaign_leave"),
  sessions: (day: string) => call<SessionCounts>("diary_sessions", { p_day: day, ...biz() }),
  sessionDelivered: (args: { requestId: string; day: string; seconds?: number }) =>
    call<{ recorded_day: AfterRecord | null; sessions: SessionCounts }>("diary_session_delivered",
      { p_request_id: args.requestId, p_day: args.day, p_seconds: args.seconds ?? null, ...biz() }),
  sessionUndo: (day: string) => call<SessionCounts>("diary_session_undo", { p_day: day, ...biz() }),
  month: () => call<MonthSoFar>("diary_month", biz()),
  statement: (period?: string) => call<MonthStatement>("diary_month_statement", { ...(period ? { p_period: period } : {}), ...biz() }),
  /** Her Atestado de engajamento (20270203): her days, and the chosen business's money since her diary began. */
  attestation: () => call<Attestation>("diary_attestation", biz()),
  /** The chosen business's MEI year (20270208). Free (D6). */
  mei: (year?: number) => call<DiaryMei>("diary_mei", { ...(year ? { p_year: year } : {}), ...biz() }),
  setFiscal: (businessId: string, p: MeiFiscalInput) =>
    call<DiaryMei>("diary_business_fiscal_set", { p_business_id: businessId, p }),
  /** The monthly report and the DASN (20270209). Making one is Premium; reading one is not. */
  meiReportDraft: (year: number, month: number) =>
    call<MeiReportDraft>("diary_mei_report_draft", { p_year: year, p_month: month, p_business_id: selectedBusiness ?? null }),
  meiReportSave: (businessId: string, year: number, month: number, lines: Partial<Record<MeiActivity, { total_cents?: number; with_nf_cents: number }>>) =>
    call<MeiReport>("diary_mei_report_save", { p_business_id: businessId, p_year: year, p_month: month, p_lines: lines }),
  dasnDraft: (year: number) => call<DasnDraft>("diary_dasn_draft", { p_year: year, p_business_id: selectedBusiness ?? null }),
  dasnSave: (businessId: string, year: number, p: { icms_cents: number; had_employee: boolean }) =>
    call<MeiReport>("diary_dasn_save", { p_business_id: businessId, p_year: year, p }),
  meiReports: () => call<MeiReport[]>("diary_mei_reports", biz()),
  meiReport: (id: string) => call<MeiReport>("diary_mei_report", { p_id: id }),
  /** The DAS and DASN calendar and the DAS reserve (20270210). The reserve is Premium; the rest is free. */
  meiDas: () => call<MeiDas>("diary_mei_das", biz()),
  meiDasPaid: (businessId: string, year: number, month: number, paid: boolean) =>
    call<MeiDas>("diary_mei_das_paid", { p_business_id: businessId, p_year: year, p_month: month, p_paid: paid }),
  meiDasReserve: (businessId: string, year: number, month: number, addCents: number) =>
    call<MeiDas>("diary_mei_das_reserve", { p_business_id: businessId, p_year: year, p_month: month, p_add_cents: addCents }),
  meiDasnSent: (businessId: string, year: number, sent: boolean) =>
    call<MeiDas>("diary_mei_dasn_sent", { p_business_id: businessId, p_year: year, p_sent: sent }),
  setMeiAlerts: (on: boolean) => call<null>("diary_mei_alerts_set", { p_enabled: on }),
  monthExport: (period: string) => call<MonthExport>("diary_month_export", { p_period: period, ...biz() }),
  /** Projections and the export of a period (20270211), Premium. */
  projection: () => call<Projection>("diary_projection", biz()),
  periodExport: (from: string, to: string) => call<PeriodExport>("diary_period_export", { p_from: from, p_to: to, ...biz() }),
  setMonthlyNeed: (cents: number | null) => call<number | null>("diary_monthly_need_set", { p_cents: cents, ...biz() }),
  setOpenDays: (days: number[]) => call<number[]>("diary_open_days_set", { p_days: days, ...biz() }),
  setAiReading: (on: boolean) => call<boolean>("diary_ai_reading_set", { p_on: on }),
  readings: (limit = 12) => call<WeekReading[]>("diary_readings", { p_limit: limit }),
  rewards: () => call<DiaryRewards>("diary_rewards"),
  /** Her Premium and the offer (20270206). */
  premium: () => call<DiaryPremium>("diary_premium"),
  startPremiumTrial: () => call<DiaryPremium>("diary_premium_start_trial"),
  /** Subscribe, cancel, have it back, or (dev) simulate: diary-billing answers with her Premium. */
  premiumBilling: async (body: PremiumBillingAction) => {
    const { data, error } = await diaryDb.functions.invoke<DiaryPremium>("diary-billing", { method: "POST", body });
    if (error) {
      const context = (error as { context?: Response }).context;
      const code = await context?.json().then((b: { error?: string }) => b?.error).catch(() => undefined);
      throw new Error(code ?? "billing_failed");
    }
    if (!data) throw new Error("billing_failed");
    return data;
  },
  setPayout: (destination: string) => call<DiaryRewards>("diary_payout_set", { p_destination: destination }),
  withdrawReward: () => call<DiaryRewards>("diary_reward_withdraw"),
  /** Makes the payout queue move now rather than at the next ten-minute run. Quiet on failure: the cron picks it up. */
  runPayout: async () => {
    await diaryDb.functions.invoke("reward-payout", { method: "POST" }).catch(() => undefined);
  },
  /**
   * A bank statement PDF's masked text (maskStatement), read by the AI
   * (statement-pdf). Only after she agreed, for this file; the PDF never leaves
   * her phone and nothing is stored.
   */
  readStatementText: async (text: string) => {
    const { data, error } = await diaryDb.functions.invoke<PdfAnswer>("statement-pdf", {
      method: "POST", body: { text },
    });
    if (error) {
      // The function answers { error: code }; that code is what the screen explains.
      const context = (error as { context?: Response }).context;
      const code = await context?.json().then((b: { error?: string }) => b?.error).catch(() => undefined);
      throw new Error(code ?? "pdf_unreadable");
    }
    if (!data) throw new Error("pdf_unreadable");
    return data;
  },
  /** Writes the week that has just closed, if it is due a reading. Once per week, whoever asks. */
  checkReading: async () => {
    const { data, error } = await diaryDb.functions.invoke<{ week_start: string; status: "not_due" | "written" | "busy" | "failed" }>(
      "diary-reading", { method: "POST" });
    if (error) throw error;
    return data;
  },
};

/** The month so far (diary_month), as money that moved: each instalment in the month it falls due. Taking home is apart. */
export interface MonthSoFar {
  period: string;
  first_day: string;
  today: string;
  sales_cents: number;
  expenses_cents: number;
  profit_cents: number;
  taken_home_cents: number;
  days_kept: number;
  /** "Coloque aqui o seu salário mensal": her pay, the month's break-even. Null until she says. */
  monthly_need_cents: number | null;
}

/** Lines made in a month on terms: how many, the whole amount, and how much falls due in the month and after it. */
export interface OnTerms { lines: number; total_cents: number; in_month_cents: number; later_cents: number }

/** One month as a statement (diary_month_statement): the same money as "Seu mês", laid out like a DRE. */
/**
 * A month to download (diary_month_export, 20270127). The server decides: "ok"
 * only for a month that has ended, with no week missing more than one day (a
 * day her business does not open is not missing). Only "ok" carries lines.
 */
export interface MonthExport {
  period: string;
  first_day: string;
  last_day: string;
  status: "ok" | "not_ended" | "not_kept";
  days: number;
  recorded: number;
  closed: number;
  missing: number;
  worst_week_missing: number;
  weeks_short: number;
  lines?: ExportLine[];
  quiet_days?: string[];
  summary?: MonthStatement;
}

/** Her year at its pace and the next three months of cash (diary_projection, 20270211). */
export interface Projection {
  business_id: string;
  today: string;
  is_mei: boolean;
  year: {
    status: "ok" | "too_early";
    year: number;
    since?: string;
    sales_cents: number;
    projected_cents?: number;
    limit_cents: number | null;
    crosses_on?: string | null;
    room_per_month_cents?: number | null;
    level?: "ok" | "near" | "will_cross" | "over" | null;
    days?: number;
  };
  cash: {
    history_months: number;
    usual_in_cents: number;
    usual_out_cents: number;
    months: ProjectedMonth[];
  };
}

export interface ProjectedMonth {
  period: string;
  done_in_cents: number;
  done_out_cents: number;
  scheduled_in_cents: number;
  scheduled_out_cents: number;
  usual_in_cents: number;
  usual_out_cents: number;
  in_cents: number;
  out_cents: number;
  balance_cents: number;
}

/** Months from one to another in one file (diary_period_export, 20270211): every line, each month marked. */
export interface PeriodExport {
  from: string;
  to: string;
  months: (Omit<MonthExport, "lines" | "quiet_days"> & { summary: MonthStatement })[];
  lines: ExportLine[];
  quiet_days: string[];
}

export interface ExportLine {
  day: string;
  kind: "sale" | "expense";
  category: Category | null;
  payment_method: PaymentMethod;
  amount_cents: number;
  installments: number;
  due_on: string | null;
  sessions: number | null;
  /** Confirmed from a bank statement rather than written by her (absent before 20270131). */
  from_statement?: boolean;
}

export interface MonthStatement {
  period: string;
  first_day: string;
  last_day: string;
  /** The last day counted: the month's last, or today while it runs. */
  to: string;
  complete: boolean;
  days_kept: number;
  sales_cents: number;
  sales_by_method: Partial<Record<PaymentMethod, number>>;
  expenses_by_category: { category: Category | null; group: "cogs" | "opex" | "staff" | "investment" | "financing" | null; cents: number }[];
  expenses_cents: number;
  /** Marketing counts as fixed this month: about the same in each of the last three complete months (absent before 20270204). */
  marketing_fixed?: boolean;
  /** Sales less the business's expenses, before her salary. */
  result_cents: number;
  salary_cents: number | null;
  profit_cents: number | null;
  taken_home_cents: number;
  receivable_cents: number;
  payable_cents: number;
  /** Sales she made in the month to receive later or in instalments; null if none. */
  sold_on_terms: OnTerms | null;
  /** Purchases she made in the month to pay later or in instalments; null if none. */
  bought_on_terms: OnTerms | null;
  /** Every month she can open, newest first (YYYY-MM). */
  months: string[];
}

/** A week's reading: what the model wrote (checked) or the fixed-sentence fallback, in Portuguese. */
export interface WeekReading {
  week_start: string;
  source: "model" | "fallback";
  /** Since 13/11/2026 a week is one tip (report.tip); a reading written before shows its action, which was its tip. */
  report: { summary: string; observations: string[]; action: string; limits: string; tip?: string };
  days_kept: number;
  /** The days a week her business opened, the week's base. */
  open_days: number;
  /** The figures the reading was written from (20261225); null where a cost was unknown or her salary not set. */
  figures?: {
    sales_cents: number;
    expenses_cents: number | null;
    result_cents: number | null;
    pay_cents: number | null;
    profit_cents: number | null;
  };
  completed_at: string;
}

export interface EnrolForm {
  name: string;
  adult_woman: boolean;
  consented: boolean;
  /** Optional: her business counted, with others and never alone, in the figures the sponsor sees. */
  share_impact: boolean;
  city: string;
  state_uf: string;
  sector: string;
  age_range: AgeRange;
  months_operating: number | null;
  formalization: "mei" | "cnpj" | "none" | null;
  finance_control: "notebook" | "spreadsheet" | "app" | "memory" | "none" | null;
  /** Optional: the name of her (first) business. */
  business_name?: string | null;
  /** Her other businesses, when she has more than one (20270128). */
  businesses?: BusinessProfile[];
}

/** The app's age buckets (public.users.age_range), in the app's own words; the database checks the same set. */
export const AGE_RANGES = localized([
  { value: "18_24", label: { en: "18 to 24", pt: "18 a 24 anos" } },
  { value: "25_34", label: { en: "25 to 34", pt: "25 a 34 anos" } },
  { value: "35_44", label: { en: "35 to 44", pt: "35 a 44 anos" } },
  { value: "45_54", label: { en: "45 to 54", pt: "45 a 54 anos" } },
  { value: "55_64", label: { en: "55 to 64", pt: "55 a 64 anos" } },
  { value: "65_plus", label: { en: "65 or over", pt: "65 anos ou mais" } },
  { value: "prefere_nao_declarar", label: { en: "I prefer not to say", pt: "Prefiro não declarar" } },
]);
export type AgeRange = "18_24" | "25_34" | "35_44" | "45_54" | "55_64" | "65_plus" | "prefere_nao_declarar";

// ------------------------------------------------------------------ what she reads

export const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = localized([
  { id: "pix", label: { en: "Pix", pt: "Pix" } },
  { id: "cash", label: { en: "Cash", pt: "Dinheiro" } },
  { id: "debit_card", label: { en: "Debit card", pt: "Cartão de débito" } },
  { id: "credit_card", label: { en: "Credit card", pt: "Cartão de crédito" } },
  { id: "voucher", label: { en: "Meal voucher", pt: "Voucher (VR/VA)" } },
  { id: "fiado", label: { en: "On credit (fiado)", pt: "Fiado" } },
]);

/** The keys match private.journal_group in the database. */
export const CATEGORIES: { id: Category; label: string }[] = localized([
  { id: "stock", label: { en: "Goods or raw materials", pt: "Mercadoria ou matéria-prima" } },
  { id: "packaging", label: { en: "Packaging", pt: "Embalagem" } },
  { id: "fees", label: { en: "Card machine fee", pt: "Taxa da maquininha" } },
  { id: "app_fees", label: { en: "App or marketplace fee", pt: "Taxa de app ou marketplace" } },
  { id: "transport", label: { en: "Transport and delivery", pt: "Transporte e entrega" } },
  { id: "rent_utilities", label: { en: "Rent, water, power, internet", pt: "Aluguel, água, luz, internet" } },
  { id: "marketing", label: { en: "Advertising", pt: "Divulgação" } },
  { id: "staff", label: { en: "Helper or employee", pt: "Ajudante ou funcionário" } },
  { id: "withdrawal", label: { en: "Personal spending", pt: "Gasto pessoal" } },
  { id: "equipment", label: { en: "Equipment", pt: "Equipamento" } },
  { id: "debt", label: { en: "Loan instalment", pt: "Parcela de empréstimo" } },
  { id: "other", label: { en: "Other business expense", pt: "Outro gasto do negócio" } },
]);

export const methodLabel = (id: string) => PAYMENT_METHODS.find((m) => m.id === id)?.label ?? id;
export const categoryLabel = (id: string | null) => CATEGORIES.find((c) => c.id === id)?.label ?? "";

/**
 * Her pay for one day: her monthly salary, split over
 * the days her business opens that month. A closed day carries none.
 */
export function payShare(need: number | null | undefined, day: string, openDays: number[]): number {
  if (!need || !openDays.includes(isoWeekday(day))) return 0;
  const [y, m] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let open = 0;
  for (let d = 1; d <= last; d++) if (openDays.includes(isoWeekday(`${day.slice(0, 8)}${String(d).padStart(2, "0")}`))) open++;
  return open ? Math.round(need / open) : 0;
}

/**
 * A day as the diary says it to her: what came in from sales, the business's
 * expenses, her pay for the day (a cost like the others), and the profit --
 * what is left after all of them. Money counts on the day it moves: a sale or
 * a purchase paid later counts each instalment on its own due date, so the
 * day's figures come from the server ("money"), which knows the instalments
 * of earlier days too. Personal spending ("Gasto pessoal", category
 * `withdrawal`, once "Retirada para casa") is business money she used for
 * herself or the house: shown apart so she sees how much leaves the
 * business, never added to its expenses.
 */
export function dayMoney(
  day: { entries: { kind: "sale" | "expense"; category: string | null; amount_cents: number; due_on?: string | null; voided?: boolean }[]; money?: DayCash } | undefined,
  pay = 0,
) {
  // Before the server says (an older database), only the lines paid on the spot.
  const paidNow = (day?.entries ?? []).filter((e) => !e.voided && !e.due_on);
  const sum = (f: (e: (typeof paidNow)[number]) => boolean) => paidNow.filter(f).reduce((t, e) => t + e.amount_cents, 0);
  const m = day?.money ?? {
    sales_cents: sum((e) => e.kind === "sale"),
    expenses_cents: sum((e) => e.kind === "expense" && e.category !== "withdrawal"),
    taken_home_cents: sum((e) => e.kind === "expense" && e.category === "withdrawal"),
  };
  return {
    sales: m.sales_cents,
    expenses: m.expenses_cents,
    pay,
    profit: m.sales_cents - m.expenses_cents - pay,
    takenHome: m.taken_home_cents,
  };
}

/**
 * The month against its whole cost -- the business's expenses so far plus
 * what she needs to get through it: how much of that the sales cover, what
 * is still missing, and the sales each open day still has to bring. Past
 * the cost, what is left is profit.
 */
export function breakEven(
  m: Pick<MonthSoFar, "sales_cents" | "expenses_cents" | "monthly_need_cents" | "today">,
  openDays: number[],
  todayKept: boolean,
) {
  const need = m.monthly_need_cents;
  if (!need) return null;
  const cost = m.expenses_cents + need;
  const profit = m.sales_cents - cost;
  const missing = Math.max(0, -profit);
  // Open days still ahead this month: from tomorrow, and today too if not yet recorded.
  const [y, mo] = m.today.split("-").map(Number);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  let left = 0;
  for (let d = Number(m.today.slice(8)) + (todayKept ? 1 : 0); d <= last; d++) {
    if (openDays.includes(isoWeekday(`${m.today.slice(0, 8)}${String(d).padStart(2, "0")}`))) left++;
  }
  return {
    need,
    cost,
    profit,
    covered: cost > 0 ? Math.min(1, m.sales_cents / cost) : 1,
    missing,
    openDaysLeft: left,
    perOpenDay: missing > 0 && left > 0 ? Math.ceil(missing / left) : null,
  };
}

/** R$ 1.234,56 in both languages: reais are written the Brazilian way. */
export function brl(cents: number): string {
  return `R$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type RewardCurrency = "BRL" | "USD";

/** A campaign's reward as she reads it: "R$ 50,00", or "US$ 1,50 (≈ R$ 8,00)" when it is in dollars (20270115). */
export function rewardMoney(cents: number, currency: RewardCurrency = "BRL", brlApprox?: number | null): string {
  if (currency !== "USD") return brl(cents);
  const usd = `US$ ${(cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return brlApprox ? `${usd} (≈ ${brl(brlApprox)})` : usd;
}

/** "Lucro" or "Prejuízo", by the sign. */
export const profitLabel = (cents: number) => (cents < 0 ? tr({ en: "Loss", pt: "Prejuízo" }) : tr({ en: "Profit", pt: "Lucro" }));

/** The month's query: under ["diary", "history"], so whatever refreshes her days after a record or a correction refreshes it too. */
export const MONTH_KEY = ["diary", "history", "month"] as const;

/** A profit or a loss: "R$ 300,00", or "−R$ 300,00" with a real minus sign. */
export const signedBrl = (cents: number) => (cents < 0 ? `−${brl(-cents)}` : brl(cents));

/**
 * What she typed in a money field, in centavos; null when it is not an amount.
 * Takes "250", "250,5", "1.250,00", "R$ 1.250", and "1250.75" (a dot followed by
 * exactly one or two digits is a decimal point; otherwise dots group thousands).
 */
export function parseReais(text: string): number | null {
  let s = text.replace(/r\$/i, "").replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;
  if (s.includes(",")) {
    if ((s.match(/,/g) ?? []).length > 1) return null;
    const [whole, frac] = s.split(",");
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(whole) || !/^\d{0,2}$/.test(frac)) return null;
    s = `${whole.replace(/\./g, "")}.${frac || "0"}`;
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    // a decimal point
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  } else if (!/^\d+$/.test(s)) {
    return null;
  }
  const cents = Math.round(Number(s) * 100);
  return Number.isFinite(cents) && cents >= 1 && cents <= 10_000_000_000 ? cents : null;
}

/** A fresh id for one write, so a double tap or a retry records once. */
export const newRequestId = () => crypto.randomUUID();

/** The database's refusals, in words she can act on. */
export function diaryErrorText(error: unknown): string {
  const key = error instanceof Error ? error.message : String(error);
  // No signal: the page opens from the phone, but every figure lives on the server.
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (offline || /Failed to fetch|NetworkError|Load failed/i.test(key)) {
    return tr({
      en: "No internet right now. The diary needs a connection to show and save your days. Try again when the signal is back.",
      pt: "Sem internet agora. O diário precisa de conexão para mostrar e guardar os seus dias. Tente de novo quando o sinal voltar.",
    });
  }
  const known: [RegExp | string, { en: string; pt: string }][] = [
    ["not_signed_in", { en: "Your session ended. Sign in again.", pt: "Sua sessão terminou. Entre de novo." }],
    ["forbidden", { en: "This e-mail has no access to that.", pt: "Este e-mail não tem acesso a isso." }],
    ["not_enrolled", { en: "Finish your sign-up first.", pt: "Termine o seu cadastro primeiro." }],
    ["premium_trial_used", { en: "You have already used your free trial.", pt: "Você já usou o seu período grátis." }],
    ["cnpj_invalid", { en: "This CNPJ is not valid. Check the numbers.", pt: "Este CNPJ não é válido. Confira os números." }],
    ["cnae_invalid", { en: "The CNAE has seven digits.", pt: "O CNAE tem sete dígitos." }],
    ["mei_activity_invalid", { en: "Choose what the business does.", pt: "Escolha o que o negócio faz." }],
    ["mei_opened_in_future", { en: "The opening date cannot be in the future.", pt: "A data de abertura não pode ser no futuro." }],
    ["premium_required", { en: "This is part of Premium.", pt: "Isto faz parte do Premium." }],
    ["mei_cnpj_required", { en: "Save your MEI's CNPJ first, under Meu MEI.", pt: "Salve primeiro o CNPJ do seu MEI, em Meu MEI." }],
    ["mei_activity_required", { en: "Mark what your business does (retail, manufacturing or services) under Meu MEI.", pt: "Marque o que o seu negócio faz (comércio, indústria ou serviços) em Meu MEI." }],
    ["mei_report_split_mismatch", { en: "The activities must add up to the month's sales.", pt: "As atividades precisam somar o total de vendas do mês." }],
    ["mei_report_amount_invalid", { en: "Check the amounts: what had a nota cannot be more than the total.", pt: "Confira os valores: o que teve nota não pode passar do total." }],
    ["mei_period_in_future", { en: "That month has not come yet.", pt: "Esse mês ainda não chegou." }],
    ["mei_period_before_opening", { en: "The CNPJ did not exist yet then.", pt: "O CNPJ ainda não existia nessa época." }],
    ["dasn_employee_required", { en: "Say whether you had an employee.", pt: "Diga se você teve empregado." }],
    ["mei_report_not_found", { en: "This report was not found.", pt: "Não encontramos este relatório." }],
    ["period_order", { en: "The first month must come before the last.", pt: "O primeiro mês precisa vir antes do último." }],
    ["period_too_long", { en: "Choose up to 24 months.", pt: "Escolha até 24 meses." }],
    ["period_in_the_future", { en: "That month has not come yet.", pt: "Esse mês ainda não chegou." }],
    ["mei_reserve_below_zero", { en: "That is more than you have set aside.", pt: "Isso é mais do que você já separou." }],
    ["mei_reserve_amount_invalid", { en: "Type an amount, like 20,00.", pt: "Digite um valor, como 20,00." }],
    ["mei_year_before_opening", { en: "The business did not exist yet that year.", pt: "O negócio ainda não existia nesse ano." }],
    ["premium_trial_closed", { en: "The free trial is not open right now.", pt: "O período grátis não está aberto agora." }],
    ["premium_closed", { en: "Premium is not open for subscriptions right now.", pt: "O Premium não está aberto para assinatura agora." }],
    ["premium_already_subscribed", { en: "You already have a subscription that renews.", pt: "Você já tem uma assinatura que renova." }],
    ["premium_already_paid", { en: "Your Premium is paid. You can renew in its last 30 days.", pt: "Seu Premium está pago. Dá para renovar nos últimos 30 dias." }],
    ["document_invalid", { en: "This CPF or CNPJ is not valid. Check the numbers.", pt: "Este CPF ou CNPJ não é válido. Confira os números." }],
    ["psp_failed", { en: "The payment service did not answer. Try again in a few minutes.", pt: "O serviço de pagamento não respondeu. Tente de novo em alguns minutos." }],
    ["refund_closed", { en: "The 7 days to have your money back are over.", pt: "Os 7 dias para receber o dinheiro de volta já passaram." }],
    ["too_many_attempts", { en: "Too many attempts. Wait a little and try again.", pt: "Muitas tentativas. Espere um pouco e tente de novo." }],
    [/on the day or the day after/, { en: "You can record today or yesterday only.", pt: "Só dá para registrar hoje ou ontem." }],
    [/already has lines/, { en: "This day already has sales or expenses recorded.", pt: "Esse dia já tem vendas ou gastos registrados." }],
    [/nothing to record/, { en: "Add a sale or an expense, or mark the day as quiet.", pt: "Inclua uma venda ou um gasto, ou marque o dia sem movimento." }],
    ["too_old_to_correct", { en: "Only today's and yesterday's lines can be corrected.", pt: "Só dá para corrigir lançamentos de hoje e de ontem." }],
    ["month_closed", { en: "That month is already closed.", pt: "Esse mês já foi fechado." }],
    ["no_such_line", { en: "That line was not found.", pt: "Esse lançamento não foi encontrado." }],
    ["monthly_need_out_of_range", { en: "Write an amount between R$ 1 and R$ 1,000,000.", pt: "Escreva um valor entre R$ 1 e R$ 1.000.000." }],
    ["open_days_invalid", { en: "Choose at least one day.", pt: "Escolha pelo menos um dia." }],
    ["statement_not_found", { en: "That import was not found. Choose the file again.", pt: "Essa importação não foi encontrada. Escolha o arquivo de novo." }],
    ["statement_day_out_of_range", {
      en: "A statement can fill days from when this business joined the diary until today.",
      pt: "O extrato só preenche dias desde que este negócio entrou no diário até hoje.",
    }],
    ["statement_period_invalid", { en: "This statement's dates do not make sense. Try another file.", pt: "As datas deste extrato não fazem sentido. Tente outro arquivo." }],
    ["not_ofx", {
      en: "This is not an OFX file. In your bank's app, export the statement as OFX (sometimes called Money or Quicken).",
      pt: "Este arquivo não é OFX. No app do seu banco, exporte o extrato em OFX (às vezes aparece como Money ou Quicken).",
    }],
    ["no_movements", { en: "This statement has no movements in it.", pt: "Este extrato não tem nenhum movimento." }],
    ["csv_columns", {
      en: "We could not find the date and amount columns in this file. Try exporting the statement as OFX, or send us the file's first line so we can add your bank.",
      pt: "Não encontramos as colunas de data e valor neste arquivo. Tente exportar o extrato em OFX, ou mande para a gente a primeira linha do arquivo para incluirmos o seu banco.",
    }],
    ["ai_off", {
      en: "Reading a PDF uses the AI, which you turned off in Profile. Turn it on there, or export the statement as OFX or CSV.",
      pt: "Ler PDF usa a inteligência artificial, que você desligou no Perfil. Ligue lá, ou exporte o extrato em OFX ou CSV.",
    }],
    ["pdf_unavailable", { en: "Reading PDFs is not available right now. Try OFX or CSV.", pt: "A leitura de PDF não está disponível agora. Tente OFX ou CSV." }],
    ["pdf_too_large", { en: "This PDF is too large. Choose a shorter period.", pt: "Este PDF é grande demais. Escolha um período menor." }],
    ["pdf_no_text", {
      en: "This PDF has no text we can read: it looks like a scan or a photo. Download the statement again from your bank's app, or export it as OFX or CSV.",
      pt: "Este PDF não tem texto que dê para ler: parece uma foto ou um documento escaneado. Baixe o extrato de novo no app do seu banco, ou exporte em OFX ou CSV.",
    }],
    ["pdf_locked", {
      en: "We could not open this PDF. If it asks for a password, save it from your bank's app without one, or export the statement as OFX or CSV.",
      pt: "Não conseguimos abrir este PDF. Se ele pede senha, salve sem senha no app do seu banco, ou exporte o extrato em OFX ou CSV.",
    }],
    ["pdf_invalid", { en: "This file is not a PDF we can open.", pt: "Não conseguimos abrir este arquivo como PDF." }],
    ["not_a_statement", { en: "This PDF does not look like a bank statement or a card bill.", pt: "Este PDF não parece um extrato bancário nem uma fatura de cartão." }],
    ["pdf_unreadable", {
      en: "We could not read this PDF. Try again, or export the statement as OFX or CSV.",
      pt: "Não conseguimos ler este PDF. Tente de novo, ou exporte o extrato em OFX ou CSV.",
    }],
    ["pdf_not_yet", {
      en: "PDF statements are not read yet. In your bank's app, export the statement as OFX or CSV (Excel).",
      pt: "Ainda não lemos extrato em PDF. No app do seu banco, exporte o extrato em OFX ou CSV (Excel).",
    }],
    ["no_such_business", { en: "That business was not found.", pt: "Esse negócio não foi encontrado." }],
    ["match_options_invalid", { en: "Choose from the list, up to 10 in each.", pt: "Escolha na lista, até 10 em cada." }],
    ["match_phone_invalid", { en: "Write your WhatsApp with the area code, e.g. (11) 98765-4321.", pt: "Escreva o seu WhatsApp com DDD, ex.: (11) 98765-4321." }],
    ["match_removed", { en: "Your business was taken out of Conexões.", pt: "Seu negócio foi retirado de Conexões." }],
    ["match_not_joined", { en: "Choose what you offer or look for first.", pt: "Escolha primeiro o que você oferece ou procura." }],
    ["match_no_contact", { en: "This business does not take WhatsApp contact now.", pt: "Este negócio não está recebendo contato pelo WhatsApp agora." }],
    ["match_contact_limit", { en: "You reached today's 5 contacts. Try again tomorrow.", pt: "Você chegou aos 5 contatos de hoje. Tente de novo amanhã." }],
    ["match_report_invalid", { en: "Choose a reason.", pt: "Escolha um motivo." }],
    ["business_archived", { en: "This business is archived. Bring it back under Profile to record in it.", pt: "Este negócio está arquivado. Para anotar nele, reative em Perfil." }],
    ["business_name_invalid", { en: "Give the business a name, up to 60 letters.", pt: "Dê um nome ao negócio, com até 60 letras." }],
    ["too_many_businesses", { en: "You can keep up to 5 businesses at once. Archive one to add another.", pt: "Você pode ter até 5 negócios ao mesmo tempo. Arquive um para adicionar outro." }],
    ["business_profile_invalid", { en: "Check the business's state, time running and CNPJ.", pt: "Confira o estado, o tempo e o CNPJ do negócio." }],
    ["first_business_stays", { en: "Your first business cannot be archived.", pt: "O seu primeiro negócio não pode ser arquivado." }],
    ["already_voided", { en: "That line was already taken back.", pt: "Esse lançamento já tinha sido desfeito." }],
    ["not_a_push_service", { en: "This browser cannot receive the reminder. Try Chrome or Safari.", pt: "Este navegador não recebe o lembrete. Tente o Chrome ou o Safari." }],
    ["age_range_required", { en: "Choose your age range.", pt: "Escolha a sua faixa etária." }],
    ["sector_not_a_category", { en: "Choose what you sell from the list.", pt: "Escolha o que você vende na lista." }],
    ["emoji_not_offered", { en: "Choose one of the icons offered.", pt: "Escolha um dos ícones da lista." }],
    ["contavc_handle_invalid", {
      en: "That is not a Conta.vc user. Use only letters, numbers, dot or underscore, as it appears under your name in the app.",
      pt: "Esse não parece um usuário do Conta.vc. Use só letras, números, ponto ou sublinhado, como aparece abaixo do seu nome no app.",
    }],
    ["campaign_full", { en: "All the places in this campaign are taken.", pt: "Todas as vagas desta campanha já foram preenchidas." }],
    ["campaign_not_open", { en: "This campaign is not open to join.", pt: "Esta campanha não está aberta para adesão." }],
    ["campaign_not_running", { en: "This campaign is not running today.", pt: "Esta campanha não está acontecendo hoje." }],
    ["already_in_this_campaign", { en: "You have already taken part in this campaign.", pt: "Você já participou desta campanha." }],
    [/^in_another_campaign/, { en: "You are already in another campaign at the same time.", pt: "Você já está em outra campanha no mesmo período." }],
    ["already_left", { en: "You have already left this campaign.", pt: "Você já saiu desta campanha." }],
    ["campaign_named_you", { en: "EmpowerFI included you in this campaign; to leave it, talk to EmpowerFI.", pt: "A EmpowerFI incluiu você nesta campanha; para sair, fale com a EmpowerFI." }],
    ["not_in_a_campaign", { en: "You are not in a campaign.", pt: "Você não está em uma campanha." }],
    ["not_allowed_to_publish_rewards", { en: "Only the sponsor's people can change these rewards.", pt: "Só as pessoas do patrocinador podem mudar estes prêmios." }],
    ["a_sponsor_reward_is_a_gift", { en: "A sponsor's reward is a gift redeemed by code or link.", pt: "O prêmio do patrocinador é um presente resgatado por código ou link." }],
    ["a_sponsor_reward_says_how_to_redeem", { en: "Each reward needs to say how to redeem it.", pt: "Cada prêmio precisa dizer como resgatar." }],
    ["link_must_be_https", { en: "The link must start with https://", pt: "O link precisa começar com https://" }],
    ["too_many_devices", { en: "Reminders are on in 10 devices already. Turn one off first.", pt: "Os lembretes já estão ligados em 10 aparelhos. Desligue um primeiro." }],
    ["no_reward_yet", { en: "Your wallet has received no reward yet.", pt: "Sua carteira ainda não recebeu recompensa." }],
    ["payout_destination_invalid", { en: "That is not a valid account address.", pt: "Esse não é um endereço de conta válido." }],
    ["payout_destination_missing", { en: "Connect your account first.", pt: "Conecte sua conta primeiro." }],
    ["payout_destination_not_active", { en: "For your safety, a new account receives transfers after 24 hours.", pt: "Por segurança, uma conta nova recebe transferências depois de 24 horas." }],
    ["payout_in_flight", { en: "A transfer is already on its way. Wait a moment.", pt: "Já tem uma transferência a caminho. Espere um pouco." }],
    ["nothing_to_withdraw", { en: "There is nothing to transfer right now.", pt: "Não tem nada para transferir agora." }],
    [/consent/, { en: "Your consent is needed to continue.", pt: "Precisamos do seu consentimento para continuar." }],
    [/woman of 18/, { en: "This diary is for women entrepreneurs aged 18 or over.", pt: "Este diário é para mulheres empreendedoras com 18 anos ou mais." }],
  ];
  for (const [pattern, text] of known) {
    if (typeof pattern === "string" ? key === pattern : pattern.test(key)) return tr(text);
  }
  return tr({ en: "Something went wrong. Try again in a moment.", pt: "Algo deu errado. Tente de novo daqui a pouco." });
}

/** "hoje" / "ontem" / a date, for a day she may record. */
export function dayName(day: string, today: string): string {
  if (day === today) return tr({ en: "today", pt: "hoje" });
  if (day === addDays(today, -1)) return tr({ en: "yesterday", pt: "ontem" });
  const [y, m, d] = day.split("-");
  return `${d}/${m}${y === today.slice(0, 4) ? "" : `/${y}`}`;
}

/**
 * Today where she is. The server's date (diary_profile.today) is the one
 * that counts; this is what to show until it arrives, and never the UTC
 * date, which after 21:00 in São Paulo is already tomorrow.
 */
export function spToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The server's today from whichever cached profile query has it, else São Paulo's. */
export function cachedToday(queries: ReadonlyArray<readonly [unknown, unknown]>): string {
  for (const [, data] of queries) {
    const today = (data as { today?: unknown } | undefined)?.today;
    if (typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today)) return today;
  }
  return spToday();
}

export function addDays(day: string, n: number): string {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/**
 * EmpowerFI's own progress icons, the same codes the database accepts
 * (20261216). The files live where the service worker keeps them for offline
 * use, cache-first: a redrawn icon gets a new file name, not the same one.
 */
export const PROGRESS_ICONS = [
  { code: "growth", label: { en: "Coins growing", pt: "Moedas crescendo" } },
  { code: "money_bag", label: { en: "Money bag", pt: "Saco de dinheiro" } },
  { code: "dashboard", label: { en: "Dashboard", pt: "Painel" } },
  { code: "calendar", label: { en: "Calendar", pt: "Calendário" } },
  { code: "folder", label: { en: "Folder in order", pt: "Pasta organizada" } },
] as const;
export type ProgressIcon = (typeof PROGRESS_ICONS)[number]["code"];

/** Her icon, or the first one for anything else (an old emoji, nothing yet). */
export function progressIcon(code: string | null | undefined): ProgressIcon {
  return PROGRESS_ICONS.find((i) => i.code === code)?.code ?? "growth";
}

export const progressIconSrc = (code: ProgressIcon) => `/app/diario-icons/progress/${code}.png`;

/** Monday of the week a day is in (YYYY-MM-DD in, YYYY-MM-DD out). */
export function mondayOf(day: string): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** "qua, 4/11": the day as the day switch names it. */
// The first-time tour, seen once per person on this phone. A new phone shows
// it again, which is no harm: it is short, and "Pular" is always there.
// Storage may be refused (private mode); then it shows each time the diary
// opens, until skipped.
const tourKey = (userId: string) => `empowerfi-diary-tour:${userId}`;

export function tourSeen(userId: string): boolean {
  try {
    return localStorage.getItem(tourKey(userId)) !== null;
  } catch {
    return false;
  }
}

export function markTourSeen(userId: string) {
  try {
    localStorage.setItem(tourKey(userId), new Date().toISOString());
  } catch {
    // Memory only: the tour closes for this visit either way.
  }
}

/** Every weekday, Monday first, by ISO number. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** One letter per weekday, Monday first, in her language. */
export const weekdayLetters = () => tr({ en: "MTWTFSS", pt: "STQQSSD" }).split("");

/** Weekday names, Monday first, in her language. */
export const weekdayNames = () => tr({
  en: "Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday",
  pt: "Segunda,Terça,Quarta,Quinta,Sexta,Sábado,Domingo",
}).split(",");

/** The days her business opens, every day when she has not said. */
export const openDaysOf = (p: { open_days?: number[] | null } | undefined): number[] =>
  p?.open_days?.length ? p.open_days : [...WEEKDAYS];

/** ISO weekday of a YYYY-MM-DD day (1 = Monday ... 7 = Sunday). */
export const isoWeekday = (day: string) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** "2 a 8/11", or "29/12 a 4/1" across months. */
export function weekSpan(monday: string): string {
  const a = new Date(`${monday}T12:00:00Z`);
  const b = new Date(a);
  b.setUTCDate(b.getUTCDate() + 6);
  const to = `${b.getUTCDate()}/${b.getUTCMonth() + 1}`;
  const from = a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}` : `${a.getUTCDate()}/${a.getUTCMonth() + 1}`;
  return tr({ en: `${from} to ${to}`, pt: `${from} a ${to}` });
}

export function shortDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const weekday = d.toLocaleDateString(tr({ en: "en-GB", pt: "pt-BR" }), { weekday: "short", timeZone: "UTC" }).replace(".", "");
  return `${weekday}, ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

// ------------------------------------------------------------------ the design review of December 2026

/** "30/12/2026" from "2026-12-30". */
export const ddmm = (day: string) => day.slice(0, 10).split("-").reverse().join("/");

export const NEED_QUESTION = { en: "How much do you want to earn from your business a month?", pt: "Quanto você quer receber do seu negócio por mês?" };

/** How far the month's result has come towards her pay target: the share, and what is still missing. */
export function goalProgress(resultCents: number, needCents: number) {
  const share = needCents > 0 ? Math.max(0, resultCents) / needCents : 0;
  return { share, pct: Math.min(999, Math.floor(share * 100)), missing: Math.max(0, needCents - Math.max(0, resultCents)) };
}

/** "Quarta-feira, 2 de dezembro". */
export function longDay(day: string, locale: string): string {
  const s = new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
