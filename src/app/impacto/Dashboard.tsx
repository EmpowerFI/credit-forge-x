import { lazy, Suspense, type ReactNode } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { brl, WEEK_GOAL_PARKED } from "../diary/diary";
import SponsorLogo from "../diary/SponsorLogo";
import { tr } from "../i18n";
import {
  type BusinessMonth, type Campaign, type OnTrackGoal, cohortSales, hasOwnGoals, ddmm, FUNNEL, FUNNEL_OPEN, type ImpactLive, keyLabel, monthName, onboardingRates,
  pct, ratio,
  SEGMENT_KEYS, SEGMENT_TITLE, type Segment,
} from "./impacto";

const WeeklyChart = lazy(() => import("./WeeklyChart"));

function Card({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4 break-inside-avoid sm:p-5">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A horizontal bar per row, one hue, the value written beside it: the number never depends on the bar. */
function Bars({ rows, max }: { rows: { key: string; label: string; value: number; text: string; hint?: string }[]; max: number }) {
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(7rem,10rem)_1fr_auto] items-center gap-3 text-sm">
          <span>
            {r.label}
            {r.hint && <span className="block text-xs text-muted-foreground">{r.hint}</span>}
          </span>
          <span className="h-3 rounded-sm bg-muted" aria-hidden="true">
            <span className="block h-3 rounded-sm bg-primary" style={{ width: `${max > 0 && r.value > 0 ? Math.max(2, (r.value / max) * 100) : 0}%` }} />
          </span>
          <span className="tabular-nums">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

function SegmentTable({ title, rows }: { title: string; rows: Segment[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tr({ en: "No group of 5 or more yet.", pt: "Ainda nenhum grupo com 5 ou mais." })}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 font-normal">{tr({ en: "Group", pt: "Grupo" })}</th>
              <th className="py-1 text-right font-normal">{tr({ en: "Women", pt: "Empreendedoras" })}</th>
              <th className="py-1 text-right font-normal">{tr({ en: "Recorded", pt: "Registraram" })}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="py-1.5">{keyLabel(r.key)}</td>
                <td className="py-1.5 text-right tabular-nums">{r.women}</td>
                <td className="py-1.5 text-right tabular-nums">{ratio(r.started, r.women)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function MonthRow({ m }: { m: BusinessMonth }) {
  if (m.suppressed) {
    return (
      <tr className="border-t border-border">
        <td className="py-2">{monthName(m.month)}</td>
        <td colSpan={6} className="py-2 text-muted-foreground">
          {tr({ en: "Fewer than 5 well-recorded businesses: hidden.", pt: "Menos de 5 negócios bem registrados: oculto." })}
        </td>
      </tr>
    );
  }
  return (
    <tr className="border-t border-border">
      <td className="py-2">{monthName(m.month)}</td>
      <td className="py-2 text-right tabular-nums">{m.women}</td>
      <td className="py-2 text-right tabular-nums">{m.mean_sales_cents == null ? "—" : brl(m.mean_sales_cents)}</td>
      <td className="py-2 text-right tabular-nums">{brl(m.median_sales_cents ?? 0)}</td>
      <td className="py-2 text-right tabular-nums">{brl(m.median_expenses_cents ?? 0)}</td>
      <td className="py-2 text-right tabular-nums">{pct(m.positive_share_bps)}</td>
      <td className="py-2 text-right tabular-nums">
        {m.median_growth_bps == null ? "—" : `${m.median_growth_bps > 0 ? "+" : ""}${pct(m.median_growth_bps)}`}
      </td>
    </tr>
  );
}

/**
 * The cohort's sales in the latest complete month: mean, median and which way
 * the median went against the month before. The arrow carries a word and a
 * number too, so the trend never rests on the icon or its colour.
 */
function CohortSalesTiles({ months, to }: { months: BusinessMonth[]; to: string }) {
  const c = cohortSales(months, to);
  if (!c) return null;
  const Icon = c.trend === "up" ? TrendingUp : c.trend === "down" ? TrendingDown : Minus;
  const word = c.trend === "up" ? tr({ en: "Up", pt: "Subindo" }) : c.trend === "down" ? tr({ en: "Down", pt: "Caindo" }) : tr({ en: "Steady", pt: "Estável" });
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">
        {tr({ en: "The cohort's sales in ", pt: "Vendas do grupo em " })}{monthName(c.month).toLowerCase()}
      </h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label={tr({ en: "Mean per business", pt: "Média por negócio" })} value={brl(c.mean_cents)} />
        <Tile label={tr({ en: "Median per business", pt: "Mediana por negócio" })} value={brl(c.median_cents)}
          hint={tr({ en: `${c.women} businesses`, pt: `${c.women} negócios` })} />
        {c.trend && c.previous ? (
          <div className="rounded-md border border-border p-3">
            <p className="text-sm text-muted-foreground">{tr({ en: "Trend (median)", pt: "Tendência (mediana)" })}</p>
            <p className="mt-1 flex items-center gap-2 text-2xl font-semibold">
              <Icon size={22} aria-hidden="true" className={c.trend === "up" ? "text-positive" : c.trend === "down" ? "text-alert" : "text-muted-foreground"} />
              {word}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {`${c.change_bps! > 0 ? "+" : ""}${pct(c.change_bps)} `}
              {tr({ en: "vs ", pt: "vs " })}{monthName(c.previous.month).toLowerCase()}
            </p>
          </div>
        ) : (
          <Tile label={tr({ en: "Trend (median)", pt: "Tendência (mediana)" })} value="—"
            hint={tr({ en: "Needs the month before, complete and with 5+ businesses", pt: "Precisa do mês anterior completo, com 5+ negócios" })} />
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {tr({
          en: "Only complete months: the month still running is not compared. The mean can be pulled by one large business; the median cannot.",
          pt: "Só meses completos: o mês em andamento não entra na comparação. A média pode ser puxada por um negócio grande; a mediana, não.",
        })}
      </p>
    </div>
  );
}

/**
 * The WhatsApp onboarding EmpowerFI ran before the diary, and how far the
 * women who went through it got. Shown before the campaign starts too: the
 * onboarding comes first.
 */
function OnboardingCard({ data }: { data: ImpactLive }) {
  const o = data.onboarding;
  if (!o || (o.interested == null && o.onboarded == null)) return null;
  const rates = onboardingRates(data);
  return (
    <Card title={tr({ en: "WhatsApp onboarding and engagement", pt: "Onboarding WhatsApp e engajamento" })}
      note={o.counted_at
        ? tr({ en: `Totals counted by EmpowerFI, updated ${ddmm(o.counted_at)}.`, pt: `Totais contados pela EmpowerFI, atualizados em ${ddmm(o.counted_at)}.` })
        : undefined}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label={FUNNEL.whatsapp_interested.label} value={o.interested ?? "—"} hint={FUNNEL.whatsapp_interested.hint} />
        <Tile label={FUNNEL.whatsapp_onboarded.label} value={o.onboarded ?? "—"} hint={FUNNEL.whatsapp_onboarded.hint} />
        <Tile label={tr({ en: "Finished the onboarding", pt: "Concluíram o onboarding" })}
          value={o.interested != null && o.onboarded != null ? ratio(o.onboarded, o.interested) : "—"}
          hint={tr({ en: "Final of the initial", pt: "Final sobre o inicial" })} />
      </div>
      {rates.length > 1 && (
        <>
          <Bars
            max={10000}
            rows={rates.filter((r) => r.key !== "finished").map((r) => ({
              key: r.key, label: r.label, hint: r.hint,
              value: Math.min(10000, Math.round((r.n * 10000) / r.of)),
              text: `${r.n} ${tr({ en: "of", pt: "de" })} ${r.of} · ${ratio(r.n, r.of)}`,
            }))}
          />
          <p className="text-xs text-muted-foreground">
            {tr({
              en: "Women can also join without the WhatsApp onboarding, so a rate can pass 100%.",
              pt: "Também há quem entre sem passar pelo onboarding WhatsApp; por isso uma taxa pode passar de 100%.",
            })}
          </p>
        </>
      )}
    </Card>
  );
}

function goalLabel(g: OnTrackGoal): string {
  if (g.kind === "completion") return tr({ en: "Completing the campaign", pt: "Completar a campanha" });
  const days = tr({ en: `${g.threshold_days} days`, pt: `${g.threshold_days} dias` });
  return g.title ? `${days} · ${g.title}` : days;
}

/**
 * For each reward of the campaign, on its fixed day: how many women can still
 * earn it (no week of the campaign so far with two open days missed), or,
 * once the day is past, earned it.
 */
function OnTrackCard({ data }: { data: ImpactLive }) {
  const t = data.on_track;
  if (!t || t.goals.length === 0) return null;
  if (hasOwnGoals(t)) return <GoalsCard data={data} />;
  return (
    <Card title={tr({ en: "On track for each reward", pt: "Aptas a cada prêmio" })}
      note={tr({
        en: "Each reward falls on a fixed day of the campaign, the same for everyone. It counts from the campaign's first day, with at most one missed day a week.",
        pt: "Cada prêmio cai num dia fixo da campanha, o mesmo para todas. Conta desde o primeiro dia da campanha, com no máximo uma falta por semana.",
      })}>
      <Bars
        max={Math.max(t.women, 1)}
        rows={t.goals.map((g) => ({
          key: g.code,
          label: goalLabel(g),
          hint: g.past
            ? tr({ en: `Was on ${ddmm(g.on)} · earned it`, pt: `Foi em ${ddmm(g.on)} · conquistaram` })
            : tr({ en: `On ${ddmm(g.on)} · can still earn it`, pt: `Em ${ddmm(g.on)} · ainda podem ganhar` }),
          value: g.apt,
          text: `${g.apt} ${tr({ en: "of", pt: "de" })} ${t.women} · ${ratio(g.apt, t.women)}`,
        }))}
      />
    </Card>
  );
}

/**
 * A campaign with its own goals (20270218): each goal met by its day, over who
 * signed up and who started; completing it; and who went on recording after it.
 */
function GoalsCard({ data }: { data: ImpactLive }) {
  const t = data.on_track!;
  const started = t.started ?? 0;
  const of = tr({ en: "of", pt: "de" });
  return (
    <Card title={tr({ en: "Challenge goals", pt: "Metas do desafio" })}
      note={tr({ en: `${t.women} signed up · ${started} started`, pt: `${t.women} inscritas · ${started} iniciantes` })}>
      <ul className="space-y-3">
        {t.goals.map((g) => {
          const met = g.met ?? 0;
          const still = g.past ? 0 : Math.max(0, g.apt - met);
          const by = tr({ en: `By ${ddmm(g.on)}`, pt: `Até ${ddmm(g.on)}` });
          return (
            <li key={g.code} className="space-y-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">
                  {g.kind === "completion"
                    ? g.past
                      ? tr({ en: "Completed the challenge", pt: "Concluíram o desafio" })
                      : tr({ en: "Every required goal so far", pt: "Todas as metas obrigatórias até agora" })
                    : g.title ?? tr({ en: `Goal by day ${g.threshold_days}`, pt: `Meta até o dia ${g.threshold_days}` })}
                </span>
                <span className="text-xs text-muted-foreground">
                  {still > 0 ? `${by} · ${tr({ en: `${still} more can still make it`, pt: `mais ${still} ainda podem cumprir` })}` : by}
                </span>
              </div>
              <span className="block h-3 rounded-sm bg-muted" aria-hidden="true">
                <span className="block h-3 rounded-sm bg-primary"
                  style={{ width: `${t.women > 0 && met > 0 ? Math.max(2, (met / t.women) * 100) : 0}%` }} />
              </span>
              <p className="tabular-nums text-muted-foreground">
                <span className="text-foreground">{met} {of} {t.women}</span> {tr({ en: "signed up", pt: "inscritas" })} ({ratio(met, t.women)})
                {" · "}
                <span className="text-foreground">{g.met_started ?? 0} {of} {started}</span> {tr({ en: "started", pt: "iniciantes" })} ({ratio(g.met_started ?? 0, started)})
              </p>
            </li>
          );
        })}
      </ul>
      {t.continuity && t.continuity.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {t.continuity.map((c) => (
            <Tile key={c.days}
              label={tr({ en: `Still recording ${c.days} days after`, pt: `Seguem registrando ${c.days} dias depois` })}
              value={c.over && c.of_started != null ? ratio(c.of_started, started) : "—"}
              hint={c.over && c.of_started != null
                ? `${c.of_started} ${of} ${started} ${tr({ en: "started", pt: "iniciantes" })} · ${c.of_completed ?? 0} ${of} ${t.completed ?? 0} ${tr({ en: "completed", pt: "concluintes" })}`
                : tr({ en: `From ${ddmm(c.to)}`, pt: `A partir de ${ddmm(c.to)}` })} />
          ))}
        </div>
      )}
    </Card>
  );
}

export default function Dashboard({ data, face }: { data: ImpactLive; face?: Campaign }) {
  const c = data.campaign;
  const p = data.participation;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        {face?.logo_path && !c.is_default ? (
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">{tr({ en: "Sponsored by", pt: "Patrocinado por" })}</span>
            <SponsorLogo sponsor={c.sponsor_name} logoPath={face.logo_path} linkUrl={face.link_url} className="h-10 max-w-[10rem]" />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {c.is_default ? c.sponsor_name : `${tr({ en: "Sponsored by", pt: "Patrocinado por" })} ${c.sponsor_name}`}
          </p>
        )}
        {!c.is_default && c.cosponsors && c.cosponsors.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {tr({ en: "With ", pt: "Com " })}{c.cosponsors.join(", ")}
          </p>
        )}
        <h1 className="text-2xl font-semibold sm:text-3xl">{c.name}</h1>
        <p className="text-sm text-muted-foreground">
          {tr({ en: "Campaign ", pt: "Campanha " })}{ddmm(c.period_start)} – {c.period_end ? ddmm(c.period_end) : tr({ en: "ongoing", pt: "contínua" })}
          {" · "}
          {tr({ en: "showing ", pt: "mostrando " })}{ddmm(data.from)} – {ddmm(data.to)}
          {" · "}
          {tr({ en: "updated ", pt: "atualizado " })}{new Date(data.as_of).toLocaleString(tr({ en: "en-GB", pt: "pt-BR" }), { dateStyle: "short", timeStyle: "short" })}
        </p>
        <p className="text-sm">
          {tr({
            en: "Real data from the EmpowerFI diary, kept day by day by the entrepreneurs themselves.",
            pt: "Dados reais do diário EmpowerFI, registrados dia a dia pelas próprias empreendedoras.",
          })}
        </p>
      </header>

      {data.status === "not_started" || !p ? (
        <>
          <Card title={tr({ en: "Not started yet", pt: "Ainda não começou" })}>
            <p className="text-sm">{tr({ en: "The figures appear from the campaign's first day.", pt: "Os números aparecem a partir do primeiro dia da campanha." })}</p>
          </Card>
          <OnboardingCard data={data} />
          <OnTrackCard data={data} />
        </>
      ) : (
        <>
          <Card title={tr({ en: "Participation", pt: "Participação" })}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {p.authorised != null && <Tile label={face?.enrolment === "open" ? FUNNEL_OPEN.label : tr({ en: "Authorised", pt: "Autorizadas" })} value={p.authorised} />}
              <Tile label={tr({ en: "Signed up", pt: "Cadastradas" })} value={p.enrolled} />
              <Tile label={tr({ en: "Recorded in the period", pt: "Registraram no período" })} value={p.started} hint={ratio(p.started, p.enrolled)} />
              <Tile label={tr({ en: "Active, last 7 days", pt: "Ativas nos últimos 7 dias" })} value={p.active_7d} hint={ratio(p.active_7d, p.enrolled)} />
              <Tile label={tr({ en: "Days recorded", pt: "Dias registrados" })} value={p.days_recorded.toLocaleString("pt-BR")}
                hint={tr({ en: `${p.quiet_days} without sales or closed`, pt: `${p.quiet_days} sem venda ou fechado` })} />
              <Tile label={tr({ en: "Days per week, each", pt: "Dias por semana, cada uma" })}
                value={p.days_per_week == null ? "—" : p.days_per_week.toLocaleString("pt-BR")} />
              <Tile label={tr({ en: "Median streak", pt: "Sequência mediana" })}
                value={p.median_streak == null ? "—" : `${p.median_streak.toLocaleString("pt-BR")} ${tr({ en: "days", pt: "dias" })}`} />
              {!WEEK_GOAL_PARKED && <Tile label={tr({ en: "Weekly goals met", pt: "Metas semanais cumpridas" })} value={`${p.goals_met}/${p.goals_set}`} />}
            </div>
          </Card>

          <OnboardingCard data={data} />

          <OnTrackCard data={data} />

          {data.funnel && (
            <Card title={tr({ en: "From invitation to a credit history", pt: "Do convite ao histórico de crédito" })}
              note={tr({ en: "Each step counts the women who reached it.", pt: "Cada etapa conta as empreendedoras que chegaram nela." })}>
              <Bars
                max={Math.max(...data.funnel.map((f) => f.n ?? 0), 1)}
                rows={data.funnel.filter((f) => f.n != null).map((f) => ({
                  key: f.key, value: f.n ?? 0, text: String(f.n),
                  ...(f.key === "authorised" && face?.enrolment === "open" ? FUNNEL_OPEN : FUNNEL[f.key]),
                }))}
              />
            </Card>
          )}

          {data.weekly && data.weekly.length > 0 && (
            <Card title={tr({ en: "Days recorded per week", pt: "Dias registrados por semana" })}>
              <Suspense fallback={<div className="h-56" />}>
                <WeeklyChart weeks={data.weekly} />
              </Suspense>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">{tr({ en: "See as a table", pt: "Ver em tabela" })}</summary>
                <table className="mt-2 w-full">
                  <thead>
                    <tr className="text-left text-muted-foreground">
                      <th className="py-1 font-normal">{tr({ en: "Week of", pt: "Semana de" })}</th>
                      <th className="py-1 text-right font-normal">{tr({ en: "Days", pt: "Dias" })}</th>
                      <th className="py-1 text-right font-normal">{tr({ en: "Women", pt: "Empreendedoras" })}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.weekly.map((w) => (
                      <tr key={w.week_start} className="border-t border-border">
                        <td className="py-1">{ddmm(w.week_start)}</td>
                        <td className="py-1 text-right tabular-nums">{w.days_recorded}</td>
                        <td className="py-1 text-right tabular-nums">{w.women}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </Card>
          )}

          {data.business && (
            <Card
              title={tr({ en: "The businesses", pt: "Os negócios" })}
              note={tr({
                en: `${data.business.consenting} of ${data.business.of} chose to have their business counted. Only months with at least ${data.business.well_recorded_days} days recorded; medians, never one business.`,
                pt: `${data.business.consenting} de ${data.business.of} escolheram incluir o negócio nos números. Só meses com pelo menos ${data.business.well_recorded_days} dias registrados; medianas, nunca um negócio sozinho.`,
              })}
            >
              <CohortSalesTiles months={data.business.months} to={data.to} />
              {data.business.months.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {tr({ en: "No well-recorded month yet.", pt: "Ainda nenhum mês bem registrado." })}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[34rem] text-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 font-normal">{tr({ en: "Month", pt: "Mês" })}</th>
                        <th className="py-1 text-right font-normal">{tr({ en: "Businesses", pt: "Negócios" })}</th>
                        <th className="py-1 text-right font-normal">{tr({ en: "Mean sales", pt: "Vendas (média)" })}</th>
                        <th className="py-1 text-right font-normal">{tr({ en: "Median sales", pt: "Vendas (mediana)" })}</th>
                        <th className="py-1 text-right font-normal">{tr({ en: "Median expenses", pt: "Gastos (mediana)" })}</th>
                        <th className="py-1 text-right font-normal">{tr({ en: "Sold more than spent", pt: "Venderam mais que gastaram" })}</th>
                        <th className="py-1 text-right font-normal">{tr({ en: "Sales vs. last month", pt: "Vendas vs. mês anterior" })}</th>
                      </tr>
                    </thead>
                    <tbody>{data.business.months.map((m) => <MonthRow key={m.month} m={m} />)}</tbody>
                  </table>
                </div>
              )}
              {data.business.payment_mix && Object.keys(data.business.payment_mix).length > 0 && (
                <div className="pt-2">
                  <h3 className="mb-2 text-sm font-semibold">{tr({ en: "How they are paid", pt: "Como recebem" })}</h3>
                  <Bars
                    max={10000}
                    rows={Object.entries(data.business.payment_mix).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
                      key: k, label: keyLabel(k), value: v, text: pct(v),
                    }))}
                  />
                </div>
              )}
            </Card>
          )}

          <Card title={tr({ en: "How they record", pt: "Como registram" })}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {data.channels && (
                <>
                  <Tile label={tr({ en: "By form", pt: "Pelo formulário" })} value={data.channels.form} />
                  {/* Voice and free text left the diary (20261210): shown only for the days recorded that way before. */}
                  {data.channels.voice > 0 && <Tile label={tr({ en: "By voice", pt: "Por áudio" })} value={data.channels.voice} />}
                  {data.channels.text > 0 && <Tile label={tr({ en: "In their words", pt: "Escrevendo" })} value={data.channels.text} />}
                  <Tile label={tr({ en: "Median time to record", pt: "Tempo mediano para registrar" })}
                    value={data.channels.median_seconds == null ? "—" : `${data.channels.median_seconds}s`} />
                </>
              )}
              {data.reminders && (
                <>
                  <Tile label={tr({ en: "Reminders sent", pt: "Lembretes enviados" })} value={data.reminders.sent} />
                  <Tile label={tr({ en: "Accepted by the phone's service", pt: "Aceitos pelo serviço do celular" })}
                    value={data.reminders.accepted} hint={ratio(data.reminders.accepted, data.reminders.sent)} />
                  <Tile label={tr({ en: "Opened", pt: "Abertos" })} value={data.reminders.opened}
                    hint={ratio(data.reminders.opened, data.reminders.accepted)} />
                </>
              )}
            </div>
          </Card>

          {data.segments && (
            <Card title={tr({ en: "Who takes part", pt: "Quem participa" })}
              note={tr({ en: "Groups under 5 are folded into \"Others\", or left out.", pt: "Grupos com menos de 5 entram em \"Outros\", ou ficam de fora." })}>
              <div className="grid gap-5 md:grid-cols-2">
                {SEGMENT_KEYS.filter((k) => data.segments![k]).map((k) => (
                  <SegmentTable key={k} title={SEGMENT_TITLE[k]} rows={data.segments![k]!} />
                ))}
              </div>
            </Card>
          )}
        </>
      )}

    </div>
  );
}
