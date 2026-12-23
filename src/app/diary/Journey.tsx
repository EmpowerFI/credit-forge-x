import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, Trophy } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { LeaveCampaign, MyRewards, OpenCampaigns, RewardPayout } from "./Campaigns";
import { GoalsProgress } from "./Goals";
import { goalPoints, goalShare } from "./goalSteps";
import { PremiumMilestones } from "./Premium";
import {
  type CampaignReward, ddmm, diary, type DiaryProfile, openDaysOf, PROFILE_KEY, progressIcon, rewardMoney,
} from "./diary";
import Sponsors from "./Sponsors";
import { RewardsWallet } from "./Wallet";
import { WeekProgress } from "./Week";
import { Bar, Card } from "./ui";

/** Her campaign's reward and progress, while she is in a sponsor's campaign. */
function useCampaignReward(profile: DiaryProfile | undefined) {
  const inCampaign = Boolean(profile?.campaign && !profile.campaign.is_default);
  const reward = useQuery({ queryKey: [...PROFILE_KEY, "campaign-reward"], queryFn: diary.campaignReward, enabled: inCampaign });
  return { inCampaign, reward: inCampaign ? reward.data ?? null : null, loading: inCampaign && reward.isLoading };
}

const share = (r: CampaignReward) => (r.open_days > 0 ? Math.min(1, r.kept / r.open_days) : 0);

/** "US$ 1,50", and for dollars the reais beside it when known. */
function RewardAmount({ r }: { r: CampaignReward }) {
  return (
    <span className="font-ui font-semibold tabular-nums">
      {rewardMoney(r.reward_cents, r.reward_currency)}
      {r.reward_currency === "USD" && r.reward_brl_approx_cents ? (
        <span className="ml-1 text-xs font-normal text-muted-foreground">≈ {rewardMoney(r.reward_brl_approx_cents)}</span>
      ) : null}
    </span>
  );
}

function rewardStatus(r: CampaignReward) {
  if (r.paid_at) return tr({ en: "Paid. Thank you for keeping every day!", pt: "Recompensa paga. Parabéns por registrar todos os dias!" });
  if (r.completed) return tr({ en: "You completed it! EmpowerFI will send your reward.", pt: "Você completou! A EmpowerFI vai enviar a sua recompensa." });
  if (r.goals?.length) {
    if (r.on_track === false) {
      return tr({
        en: "This campaign's reward is out of reach: a goal passed its day. Keep recording for your history.",
        pt: "A recompensa desta campanha não está mais ao seu alcance: uma meta passou do prazo. Continue registrando pelo seu histórico.",
      });
    }
    return tr({ en: "Meet every goal by its day to receive it.", pt: "Cumpra todas as metas no prazo para receber." });
  }
  if (r.on_track === false) {
    return tr({
      en: "This campaign's reward is out of reach: a week had more than one day without a record. Keep recording for your history.",
      pt: "A recompensa desta campanha não está mais ao seu alcance: uma semana teve mais de um dia sem registro. Continue registrando pelo seu histórico.",
    });
  }
  return tr({
    en: `Record every day your business opens until ${ddmm(r.until)} to receive it. At most one missed day a week.`,
    pt: `Registre todos os dias em que o seu negócio abrir até ${ddmm(r.until)} para receber. No máximo uma falta por semana.`,
  });
}

/**
 * On Hoje, while she is in a sponsor's campaign: its progress in one line, a
 * tap from Desafios, where her week, the reward and the rest live (her
 * review, 21/12/2026: Hoje had too much on it).
 */
export function ChallengeCard({ profile }: { profile: DiaryProfile }) {
  const { reward: r } = useCampaignReward(profile);
  if (!r) return null;
  const goals = r.goals?.length ? r.goals : null;
  const pts = goals ? goalPoints(goals) : null;
  return (
    <Link to="/app/diario/desafios" data-tour="week"
      className="block space-y-2 rounded-xl border border-border bg-card px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex items-center gap-2 text-sm">
        <Trophy size={16} className="shrink-0 text-gold" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-semibold">{profile.campaign!.name}</span>
        <span className="shrink-0 font-ui font-semibold tabular-nums">
          {goals && pts
            ? pts.total > 0
              ? tr({ en: `${pts.earned} of ${pts.total} pts`, pt: `${pts.earned} de ${pts.total} pts` })
              : tr({ en: `${goals.filter((g) => g.met).length} of ${goals.length} goals`, pt: `${goals.filter((g) => g.met).length} de ${goals.length} metas` })
            : tr({ en: `${r.kept} of ${r.open_days} days`, pt: `${r.kept} de ${r.open_days} dias` })}
        </span>
        <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
      </span>
      {goals
        ? <Bar share={goalShare(goals)} label={tr({ en: "Campaign goals", pt: "Metas da campanha" })} />
        : <Bar share={share(r)} label={tr({ en: "Days recorded in the campaign", pt: "Dias registrados na campanha" })} />}
    </Link>
  );
}

/**
 * Desafios: her journey in one place. The campaign's progress and reward,
 * her week (and her icon), what she has earned, how the reward reaches her,
 * the campaigns she can join and who supports her.
 */
export default function Journey() {
  const me = useQuery({ queryKey: [...PROFILE_KEY, "reminders"], queryFn: diary.profile });
  // Her days, whichever business kept them (20270128).
  const week = useQuery({ queryKey: ["diary", "history", "her", 7], queryFn: () => diary.herDays(7) });
  const profile = me.data;
  const { inCampaign, reward: r, loading } = useCampaignReward(profile);

  if (!profile) return <div className="space-y-3"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-48 w-full" /></div>;
  const c = profile.campaign;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold leading-tight">{tr({ en: "My journey", pt: "Minha jornada" })}</h1>
        <p className="text-sm text-muted-foreground">
          {inCampaign && c ? c.name : tr({ en: "EmpowerFI diary", pt: "Diário EmpowerFI" })}
        </p>
      </div>

      {loading && <Skeleton className="h-40 w-full" />}
      {r && (
        <Card labelledBy="journey-progress">
          <h2 id="journey-progress" className="sr-only">{tr({ en: "Campaign progress", pt: "Progresso na campanha" })}</h2>
          {r.goals?.length ? <GoalsProgress r={r} /> : (
            <>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="font-ui text-4xl font-semibold tabular-nums leading-none">
                    {tr({ en: `${r.kept} of ${r.open_days}`, pt: `${r.kept} de ${r.open_days}` })}
                  </p>
                  <p className="pt-1 text-sm text-muted-foreground">{tr({ en: "days recorded", pt: "dias registrados" })}</p>
                </div>
                <span className="font-ui text-2xl font-semibold tabular-nums text-accent">{Math.round(share(r) * 100)}%</span>
              </div>
              <Bar share={share(r)} label={tr({ en: "Days recorded in the campaign", pt: "Dias registrados na campanha" })} />
            </>
          )}
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-sm">
            <span className="flex items-center gap-2"><Trophy size={16} className="text-accent" aria-hidden="true" />{tr({ en: "Final reward", pt: "Recompensa final" })}</span>
            <RewardAmount r={r} />
          </div>
          <p className="text-sm font-medium">{rewardStatus(r)}</p>
          {c?.sponsor_name && (
            <p className="text-xs text-muted-foreground">
              {tr({ en: `Backed by ${c.sponsor_name}.`, pt: `Com apoio de ${c.sponsor_name}.` })}
            </p>
          )}
        </Card>
      )}
      {inCampaign && !loading && !r && c && (
        <Card>
          <p className="text-sm">
            {tr({
              en: `You take part in "${c.name}"${c.until ? `, until ${ddmm(c.until)}` : ""}.`,
              pt: `Você participa de "${c.name}"${c.until ? `, até ${ddmm(c.until)}` : ""}.`,
            })}
          </p>
        </Card>
      )}

      <PremiumMilestones />

      <WeekProgress icon={progressIcon(profile.progress_emoji)} openDays={openDaysOf(profile)} today={profile.today} days={week.data ?? []} />

      <MyRewards profile={profile} />

      {r && !r.paid_at && <RewardPayout />}
      <RewardsWallet />

      <OpenCampaigns profile={profile} />

      <Sponsors />

      {inCampaign && <div className="text-sm"><LeaveCampaign profile={profile} /></div>}
    </div>
  );
}
