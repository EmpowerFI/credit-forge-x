import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Gift, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tr } from "../i18n";
import { diary, diaryErrorText, type DiaryProfile, type OpenCampaign, PROFILE_KEY, type Reward, rewardMoney } from "./diary";
import SponsorLogo from "./SponsorLogo";

// Conta.vc pays the campaign rewards; new accounts open through EmpowerFI's referral link.
const CONTAVC_SIGNUP = "https://app.conta.vc/ref/danbr";

const ddmm = (day: string) => day.slice(0, 10).split("-").reverse().join("/");

/**
 * Open campaigns, joined with one tap. Shown only while she is EmpowerFI's:
 * one campaign at a time, so whoever is in one sees none. What a sponsor sees
 * and that leaving is for good are said before the tap, not after.
 */
export function OpenCampaigns({ profile }: { profile: DiaryProfile }) {
  const queryClient = useQueryClient();
  const house = profile.campaign?.is_default ?? false;
  const list = useQuery({ queryKey: [...PROFILE_KEY, "open-campaigns"], queryFn: diary.openCampaigns, enabled: house });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);

  if (!house || !list.data?.length) return null;

  const join = async (c: OpenCampaign) => {
    setBusy(c.id);
    setError(null);
    try {
      await diary.joinCampaign(c.id);
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
    } catch (e) {
      setError({ id: c.id, text: diaryErrorText(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-3" aria-labelledby="open-campaigns">
      <h2 id="open-campaigns" className="font-heading text-lg font-semibold">
        {tr({ en: "Campaigns you can join", pt: "Campanhas abertas para você" })}
      </h2>
      {list.data.map((c) => (
        <article key={c.id} className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-muted-foreground">{c.sponsor_name}</p>
              <h3 className="font-heading text-lg font-semibold">{c.name}</h3>
            </div>
            {c.logo_path && <SponsorLogo sponsor={c.sponsor_name} logoPath={c.logo_path} linkUrl={c.link_url} />}
          </div>
          {c.description && <p>{c.description}</p>}
          <p className="text-muted-foreground">
            {tr({ en: `Until ${ddmm(c.period_end)}`, pt: `Até ${ddmm(c.period_end)}` })}
            {c.offers_rewards && tr({ en: " · rewards for recording", pt: " · tem prêmios por registrar" })}
          </p>
          {c.reward_cents ? (
            <p className="font-medium">
              {tr({
                en: `Reward of ${rewardMoney(c.reward_cents, c.reward_currency, c.reward_brl_approx_cents)} if you record every day your business opens until the end.`,
                pt: `Recompensa de ${rewardMoney(c.reward_cents, c.reward_currency, c.reward_brl_approx_cents)} se você registrar todos os dias em que o seu negócio abrir, até o fim.`,
              })}
            </p>
          ) : null}
          {c.blocked_by ? (
            <p className="rounded-md bg-muted p-3">
              {tr({
                en: `You are already in "${c.blocked_by}" for part of this period, so you cannot join this one.`,
                pt: `Você já está em "${c.blocked_by}" em parte deste período, por isso não pode participar desta.`,
              })}
            </p>
          ) : (
            <>
              <p className="text-muted-foreground">
                {tr({
                  en: `${c.sponsor_name} sees only group totals, never your name. If you leave, you cannot come back.`,
                  pt: `${c.sponsor_name} vê só totais do grupo, nunca o seu nome. Se sair, não dá para voltar.`,
                })}
              </p>
              <Button className="h-11 w-full" disabled={busy !== null} onClick={() => void join(c)}>
                {busy === c.id && <Loader2 className="animate-spin" aria-hidden="true" />}
                {tr({ en: "Join", pt: "Participar" })}
              </Button>
            </>
          )}
          {error?.id === c.id && <p role="alert" className="font-medium text-destructive">{error.text}</p>}
        </article>
      ))}
    </section>
  );
}

/** Leaving a campaign she joined by herself: asked twice, because she cannot come back. */
export function LeaveCampaign({ profile }: { profile: DiaryProfile }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = profile.campaign;
  if (!c || c.is_default || !c.joined_herself) return null;

  if (c.leaving) {
    return (
      <p className="rounded-md bg-muted p-3">
        {tr({
          en: "You left this campaign: today is your last day in it. From tomorrow your days count for EmpowerFI's diary.",
          pt: "Você saiu desta campanha: hoje é o seu último dia nela. A partir de amanhã, os seus dias contam para o diário da EmpowerFI.",
        })}
      </p>
    );
  }

  const leave = async () => {
    setBusy(true);
    setError(null);
    try {
      await diary.leaveCampaign();
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      setAsking(false);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {asking ? (
        <div className="space-y-3 rounded-md border border-destructive/40 p-3" role="group" aria-labelledby="leave-ask">
          <p id="leave-ask">
            {tr({
              en: `Leave "${c.name}"? Today still counts for it; from tomorrow you are back in EmpowerFI's diary. You cannot join this campaign again.`,
              pt: `Sair de "${c.name}"? Hoje ainda conta para ela; a partir de amanhã você volta para o diário da EmpowerFI. Não dá para participar desta campanha de novo.`,
            })}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void leave()}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {tr({ en: "Yes, leave", pt: "Sim, sair" })}
            </Button>
            <Button variant="outline" className="h-11" disabled={busy} onClick={() => setAsking(false)}>
              {tr({ en: "Stay", pt: "Ficar" })}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="outline" className="h-11" onClick={() => setAsking(true)}>
          {tr({ en: "Leave this campaign", pt: "Sair desta campanha" })}
        </Button>
      )}
      {error && <p role="alert" className="font-medium text-destructive">{error}</p>}
    </div>
  );
}

/** One reward: what it is, whose, and how to get it. */
export function RewardCard({ reward }: { reward: Reward }) {
  const link = reward.redeem_url && /^https:\/\/\S+$/.test(reward.redeem_url) ? reward.redeem_url : null;
  return (
    <section className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-4 text-sm">
      <p className="font-heading text-lg font-semibold">
        🎁 {reward.title}
        {reward.sponsor_name && (
          <span className="font-normal text-muted-foreground">{tr({ en: `, from ${reward.sponsor_name}`, pt: `, de ${reward.sponsor_name}` })}</span>
        )}
      </p>
      {reward.how_to_redeem && <p className="whitespace-pre-line">{reward.how_to_redeem}</p>}
      {link && (
        <Button asChild variant="outline" className="h-11">
          <a href={link} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden="true" />
            {tr({ en: "Redeem", pt: "Resgatar" })}
          </a>
        </Button>
      )}
      {reward.granted_at && (
        <p className="text-xs text-muted-foreground">
          {tr({ en: "Earned on ", pt: "Ganho em " })}
          {new Date(reward.granted_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
        </p>
      )}
    </section>
  );
}

/** Everything she has earned, so a code is never lost once the moment has passed. */
export function MyRewards({ profile }: { profile: DiaryProfile }) {
  const rewards = profile.rewards ?? [];
  if (!rewards.length) return null;
  return (
    <section className="space-y-3" aria-labelledby="my-rewards">
      <h2 id="my-rewards" className="font-heading text-lg font-semibold">{tr({ en: "Your rewards", pt: "Seus prêmios" })}</h2>
      {rewards.map((r, i) => <RewardCard key={`${r.title}-${r.granted_at ?? i}`} reward={r} />)}
    </section>
  );
}

/**
 * On Today, while she is in a campaign that pays each woman who completes it
 * (20270107): the amount, the days she has recorded of those she opens, and
 * what happens next. EmpowerFI pays it by hand for now.
 */
export function CampaignRewardCard({ profile }: { profile: DiaryProfile }) {
  const inCampaign = Boolean(profile.campaign && !profile.campaign.is_default);
  const reward = useQuery({ queryKey: [...PROFILE_KEY, "campaign-reward"], queryFn: diary.campaignReward, enabled: inCampaign });
  const r = reward.data;
  if (!inCampaign || !r) return null;
  const share = r.open_days > 0 ? Math.min(100, Math.round((r.kept / r.open_days) * 100)) : 0;

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="campaign-reward-title">
      <div className="flex items-start justify-between gap-3">
        <h2 id="campaign-reward-title" className="flex items-center gap-2 font-heading text-lg font-semibold">
          <Gift size={18} className="text-primary" aria-hidden="true" />
          {tr({ en: "Your campaign reward", pt: "Recompensa da campanha" })}
        </h2>
        <span className="shrink-0 text-right font-heading text-lg font-semibold tabular-nums">
          {rewardMoney(r.reward_cents, r.reward_currency)}
          {r.reward_currency === "USD" && r.reward_brl_approx_cents ? (
            <span className="block text-xs font-normal text-muted-foreground">≈ {rewardMoney(r.reward_brl_approx_cents)}</span>
          ) : null}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{r.campaign}</p>
      <div className="space-y-1.5">
        <div className="flex justify-between text-sm">
          <span>{tr({ en: "Days recorded", pt: "Dias registrados" })}</span>
          <span className="tabular-nums">{tr({ en: `${r.kept} of ${r.open_days}`, pt: `${r.kept} de ${r.open_days}` })}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={r.open_days} aria-valuenow={r.kept}
          aria-label={tr({ en: "Days recorded", pt: "Dias registrados" })}>
          <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
        </div>
      </div>
      <p className="text-sm">
        {r.paid_at
          ? tr({ en: "Paid. Thank you for keeping every day!", pt: "Recompensa paga. Parabéns por registrar todos os dias!" })
          : r.completed
            ? tr({ en: "You completed it! EmpowerFI will send your reward.", pt: "Você completou! A EmpowerFI vai enviar a sua recompensa." })
            : tr({
              en: `Record every day your business opens until ${ddmm(r.until)} to receive it.`,
              pt: `Registre todos os dias em que o seu negócio abrir até ${ddmm(r.until)} para receber.`,
            })}
      </p>
      {!r.paid_at && <ContaVc />}
    </section>
  );
}

/**
 * Where her reward goes: her personal account at Conta.vc (20270115). She
 * opens it herself, subject to Conta.vc's approval, and gives her user, the
 * "@" under her name in the app. EmpowerFI deposits there by hand.
 */
function ContaVc() {
  const queryClient = useQueryClient();
  const saved = useQuery({ queryKey: [...PROFILE_KEY, "contavc"], queryFn: diary.contavc });
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handle = saved.data ?? null;
  const showForm = editing || (!saved.isLoading && !handle);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await diary.setContavc(value);
      await queryClient.invalidateQueries({ queryKey: [...PROFILE_KEY, "contavc"] });
      setEditing(false);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <h3 className="font-heading text-base font-semibold">{tr({ en: "Receive it at Conta.vc", pt: "Receber no Conta.vc" })}</h3>
      <p className="text-sm text-muted-foreground">
        {tr({
          en: "When you complete the campaign, EmpowerFI deposits the reward in your personal Conta.vc account, subject to Conta.vc's account conditions.",
          pt: "Quando você completar a campanha, a EmpowerFI deposita a recompensa na sua conta pessoal do Conta.vc, sujeito às condições de abertura de conta do Conta.vc.",
        })}
      </p>
      {saved.isError && <p role="alert" className="text-sm text-destructive">{diaryErrorText(saved.error)}</p>}
      {handle && !editing && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-secondary px-3 py-2">
          <span className="text-sm">
            {tr({ en: "Your Conta.vc user: ", pt: "Seu usuário no Conta.vc: " })}
            <strong>@{handle}</strong>
          </span>
          <Button variant="outline" className="h-11" onClick={() => { setValue(`@${handle}`); setError(null); setEditing(true); }}>
            {tr({ en: "Change", pt: "Alterar" })}
          </Button>
        </div>
      )}
      {showForm && (
        <form className="space-y-2" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Label htmlFor="contavc-handle">{tr({ en: "Your Conta.vc user", pt: "Seu usuário no Conta.vc" })}</Label>
          <Input id="contavc-handle" value={value} onChange={(e) => setValue(e.target.value)} placeholder="@seuusuario"
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email"
            aria-describedby="contavc-steps" aria-invalid={error ? true : undefined} className="h-11 text-base" />
          <p role="alert" aria-live="polite" className="min-h-0 text-sm text-destructive">{error}</p>
          <div className="flex gap-2">
            <Button type="submit" className="h-11" disabled={busy || !value.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {tr({ en: "Save", pt: "Salvar" })}
            </Button>
            {editing && (
              <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={() => { setEditing(false); setError(null); }}>
                {tr({ en: "Cancel", pt: "Cancelar" })}
              </Button>
            )}
          </div>
        </form>
      )}
      <ol id="contavc-steps" className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          <a href={CONTAVC_SIGNUP} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-2">
            {tr({ en: "Open your personal account at Conta.vc", pt: "Crie sua conta pessoal no Conta.vc" })}
          </a>
          {tr({ en: ". Opening the account is subject to approval.", pt: ". A abertura da conta está sujeita a aprovação." })}
        </li>
        <li>{tr({ en: "In the app, tap your round icon in the top right corner.", pt: "No app, toque no seu ícone redondo no canto superior direito." })}</li>
        <li>{tr({ en: "Under your name is your user, starting with @ (for example: @danbr).", pt: "Abaixo do seu nome aparece o seu usuário, começando com @ (por exemplo: @danbr)." })}</li>
        <li>{tr({ en: "Type that user here.", pt: "Digite esse usuário aqui." })}</li>
      </ol>
    </div>
  );
}
