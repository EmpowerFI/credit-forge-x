// The diary's Web Push: what a notification says, and how a push service's
// answer is read. Kept apart from diary-push so the rules can be tested
// without a network.
//
// A notification carries no figure and no name: a lock screen is read by
// whoever holds the phone.

export type ReminderKind = "daily" | "pause";

export interface Notification {
  title: string;
  body: string;
  /** Where a tap takes her: inside the diary, with the reminder's id when there is one. */
  url: string;
  /** One reminder at a time on her screen: a newer one replaces an older one. */
  tag: string;
}

export function reminderNotification(kind: ReminderKind, reminderId: string): Notification {
  const url = `/app/diario?lembrete=${encodeURIComponent(reminderId)}`;
  if (kind === "pause") {
    return {
      title: "Vamos pausar os lembretes",
      body: "Faz uma semana sem registro. Quando quiser voltar, é só abrir o diário.",
      url,
      tag: "diario-lembrete",
    };
  }
  return {
    title: "Como foram suas vendas hoje? 💜",
    body: "Registre seu dia na EmpowerFI. Leva menos de 1 minuto!",
    url,
    tag: "diario-lembrete",
  };
}

/** The MEI's DAS and DASN notices (20270210). */
export type MeiAlertKind = "das_soon" | "das_due" | "dasn_soon" | "dasn_due";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro",
  "novembro", "dezembro"];

/**
 * A DAS or DASN notice. Like the reminder it carries no amount and no name:
 * only the month it is about and the due date, which are the same for every
 * MEI. A tap opens Meu MEI, where the value and the official link are.
 */
export function meiAlertNotification(
  kind: MeiAlertKind, alertId: string, year: number, month: number | null, dueOn: string,
): Notification {
  const url = `/app/diario/perfil/mei?aviso=${encodeURIComponent(alertId)}`;
  const [, mm, dd] = dueOn.split("-");
  const due = `${dd}/${mm}`;
  const of = month ? `de ${MONTHS[month - 1]}` : "";
  switch (kind) {
    case "das_soon":
      return {
        title: `O DAS ${of} vence dia ${due}`,
        body: "Gere a guia no PGMEI e pague em dia. O valor e o link estão no Meu MEI.",
        url, tag: "diario-mei-das",
      };
    case "das_due":
      return {
        title: `Hoje vence o DAS ${of}`,
        body: "Se já pagou, marque no Meu MEI e este aviso não volta.",
        url, tag: "diario-mei-das",
      };
    case "dasn_soon":
      return {
        title: `A DASN-SIMEI de ${year} vence em 31/05`,
        body: "O diário prepara os números. Confira e envie no gov.br.",
        url, tag: "diario-mei-dasn",
      };
    case "dasn_due":
      return {
        title: `Faltam poucos dias para a DASN-SIMEI de ${year}`,
        body: "O prazo acaba em 31/05. Se já enviou, marque no Meu MEI.",
        url, tag: "diario-mei-dasn",
      };
  }
}

/** A notice about a due date is no use after it: kept by the push service for up to a day. */
export const MEI_ALERT_TTL_SECONDS = 24 * 60 * 60;

/** The Premium notices (20270213). */
export type PremiumAlertKind =
  | "trial_soon" | "trial_last" | "comp_soon" | "comp_last" | "annual_soon" | "annual_last" | "charge_failed";

/**
 * A notice about her Premium. No price and no name, like every notification:
 * only the day her period ends. A tap opens the Premium page, where she
 * subscribes or renews with a Pix.
 */
export function premiumAlertNotification(kind: PremiumAlertKind, alertId: string, endsOn: string): Notification {
  const url = `/app/diario/premium?aviso=${encodeURIComponent(alertId)}`;
  const [, mm, dd] = endsOn.split("-");
  const day = `${dd}/${mm}`;
  const tag = "diario-premium";
  switch (kind) {
    case "trial_soon":
      return { title: `Seu Premium grátis vai até ${day}`, body: "Assine para continuar com o Meu MEI completo.", url, tag };
    case "trial_last":
      return { title: "Hoje é o último dia do Premium grátis", body: "Assine com um Pix para não parar amanhã.", url, tag };
    case "comp_soon":
      return { title: `Seu Premium de presente vai até ${day}`, body: "Assine para continuar com o Meu MEI completo.", url, tag };
    case "comp_last":
      return { title: "Hoje é o último dia do seu Premium de presente", body: "Assine com um Pix para não parar amanhã.", url, tag };
    case "annual_soon":
      return { title: `Seu Premium anual vai até ${day}`, body: "Renove com um Pix. Você não perde nenhum dia.", url, tag };
    case "annual_last":
      return { title: "Hoje é o último dia do seu Premium anual", body: "Renove com um Pix para não parar amanhã.", url, tag };
    case "charge_failed":
      return { title: "O Pix do Premium não passou", body: "Deixe o valor na conta: o banco tenta de novo nos próximos dias.", url, tag };
  }
}

/** A notice about today is no use tomorrow. */
export const PREMIUM_ALERT_TTL_SECONDS = 24 * 60 * 60;

/** The campaign goal notices (20270217). */
export type GoalAlertKind = "goal_soon" | "goal_last" | "streak_broken";
export type GoalAction = "signup" | "pay_goal" | "open_days" | "reminder" | "conexoes";

/** Where each thing a goal asks for is done, as the diary's goalSteps.ts. */
const GOAL_STEP: Record<GoalAction, { url: string; body: string }> = {
  signup: { url: "/app/diario/perfil/dados", body: "Complete seu cadastro no Diário." },
  pay_goal: { url: "/app/diario/perfil/negocio", body: "Defina sua meta de pró-labore no Diário." },
  open_days: { url: "/app/diario/perfil/negocio", body: "Defina os dias em que seu negócio abre." },
  reminder: { url: "/app/diario/perfil/lembretes", body: "Escolha o horário do seu lembrete." },
  conexoes: { url: "/app/diario/conexoes", body: "Preencha o que você oferece e procura em Conexões." },
};

/**
 * A notice about a goal of her campaign: its title, as the console wrote it,
 * and its day; nothing of hers. A tap opens where the next step is done.
 */
export function goalAlertNotification(
  kind: GoalAlertKind, alertId: string, title: string, dueOn: string, action: GoalAction | null,
): Notification {
  const aviso = `aviso=${encodeURIComponent(alertId)}`;
  const tag = "diario-meta";
  if (kind === "streak_broken") {
    return { title: "Sua sequência recomeçou", body: `Ainda dá tempo para a meta "${title}". Registre o dia hoje.`, url: `/app/diario?${aviso}`, tag };
  }
  const step = action ? GOAL_STEP[action] : null;
  const url = `${step?.url ?? "/app/diario"}?${aviso}`;
  const body = step?.body ?? "Veja o que falta no Diário.";
  if (kind === "goal_last") return { title: `Hoje é o último dia da meta "${title}"`, body, url, tag };
  const [, mm, dd] = dueOn.split("-");
  return { title: `A meta "${title}" vai até ${dd}/${mm}`, body, url, tag };
}

/** A notice about today is no use tomorrow. */
export const GOAL_ALERT_TTL_SECONDS = 24 * 60 * 60;

export function testNotification(): Notification {
  return {
    title: "Notificações ativadas ✅",
    body: "É assim que o lembrete do diário vai chegar neste celular.",
    url: "/app/diario/lembretes",
    tag: "diario-teste",
  };
}

/** How long a push service should keep trying: a reminder about today is no use tomorrow. */
export const REMINDER_TTL_SECONDS = 4 * 60 * 60;
export const TEST_TTL_SECONDS = 10 * 60;

export type PushOutcome = "accepted" | "failed" | "gone";

/**
 * A push service's HTTP answer, as diary_push_finished records it. 404 and
 * 410 mean the subscription no longer exists (she uninstalled, cleared the
 * site, or the browser rotated it): it is dropped. Anything else that is not
 * a success counts as a failure; five in a row and the device is dropped.
 * Accepted is all a 201 says -- not delivered, not seen.
 */
export function outcomeOf(status: number): PushOutcome {
  if (status >= 200 && status < 300) return "accepted";
  if (status === 404 || status === 410) return "gone";
  return "failed";
}

/** The same list as private.is_push_service: never POST to an address that is not a push service. */
export function isPushService(endpoint: string): boolean {
  let host: string;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port !== "") return false;
    host = url.hostname;
  } catch {
    return false;
  }
  return /^(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/
    .test(host);
}

/** VAPID_KEYS_B64: the JWK pair from scripts/diary/generate-push-keys.mts, base64url of its JSON. */
export function decodeVapidKeys(b64: string): { publicKey: JsonWebKey; privateKey: JsonWebKey } {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64.length / 4) * 4, "=");
  const parsed = JSON.parse(atob(padded));
  if (parsed?.publicKey?.kty !== "EC" || parsed?.privateKey?.kty !== "EC" || !parsed.privateKey.d) {
    throw new Error("VAPID_KEYS_B64 is not a P-256 key pair");
  }
  return parsed;
}
