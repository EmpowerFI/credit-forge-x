import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { LeaveCampaign, MyRewards, OpenCampaigns, RewardPayout } from "./Campaigns";
import { PremiumMilestones } from "./Premium";
import {
  type CampaignReward, ddmm, diary, type DiaryProfile, type HistoryDay, openDaysOf, PROFILE_KEY, progressIcon, rewardMoney,
} from "./diary";
import Sponsors from "./Sponsors";
import { RewardsWallet } from "./Wallet";
import { WeekDots, WeekProgress } from "./Week";
import { Bar, Card, CardTitle, MoreLink } from "./ui";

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
 * On Hoje: the challenge in one card -- the campaign's progress and reward
 * when she is in one, and always her week -- with the rest a tap away.
 */
export function ChallengeCard({ profile, today, days }: { profile: DiaryProfile; today: string; days: HistoryDay[] }) {
  const { inCampaign, reward: r } = useCampaignReward(profile);
  const open = useQuery({
    queryKey: [...PROFILE_KEY, "open-campaigns"], queryFn: diary.openCampaigns, enabled: !inCampaign,
  });
  const icon = progressIcon(profile.progress_emoji);
  const openDays = openDaysOf(profile);
  const title = inCampaign ? profile.campaign!.name : tr({ en: "Your week", pt: "Sua semana" });

  return (
    <Card tour="week" labelledBy="challenge-title">
      <CardTitle id="challenge-title">{title}</CardTitle>
      {r && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{tr({ en: "Your progress", pt: "Seu progresso" })}</span>
            <span className="font-ui font-semibold tabular-nums">
              {tr({ en: `${r.kept} of ${r.open_days} days`, pt: `${r.kept} de ${r.open_days} dias` })}
            </span>
          </div>
          <Bar share={share(r)} label={tr({ en: "Days recorded in the campaign", pt: "Dias registrados na campanha" })} />
        </div>
      )}
      <WeekDots icon={icon} today={today} days={days} openDays={openDays} />
      {r && (
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted-foreground">{tr({ en: "Final reward", pt: "Recompensa final" })}</span>
          <RewardAmount r={r} />
        </div>
      )}
      {!inCampaign && (open.data?.length ?? 0) > 0 && (
        <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
          {tr({ en: "A campaign is open for you to join.", pt: "Tem campanha aberta para você participar." })}
        </p>
      )}
      <MoreLink to="/app/diario/desafios">
        {inCampaign ? tr({ en: "See my journey", pt: "Ver minha jornada" }) : tr({ en: "See challenges", pt: "Ver desafios" })}
      </MoreLink>
    </Card>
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
