// Her business's CNPJ (20270208): the mask, the check digits, the lookup in
// the public registry and what the main CNAE says the business does.
// The lookup runs in the browser: BrasilAPI first, then Minha Receita, then
// CNPJá's open API. All three serve the Receita Federal's open CNPJ data and
// all three limit how often one phone may ask (BrasilAPI answers 429 without
// CORS headers, so the browser sees only a failed request). When none
// answers, the diary waits a moment and asks once more. Whatever they return,
// she can correct it before saving.

export type Activity = "comercio" | "industria" | "servicos";

export interface CnpjData {
  cnpj: string;
  legal_name: string | null;
  cnae_code: string | null;
  cnae_text: string | null;
  opened_on: string | null;
  is_mei: boolean | null;
  activities: Activity[];
  source: "brasilapi" | "minhareceita" | "cnpja";
}

export const onlyDigits = (s: string) => s.replace(/\D/g, "");

/** "11.222.333/0001-81", as far as she has typed. */
export function formatCnpj(s: string): string {
  const d = onlyDigits(s).slice(0, 14);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8)].filter(Boolean).join(".")
    + (d.length > 8 ? `/${d.slice(8, 12)}` : "")
    + (d.length > 12 ? `-${d.slice(12)}` : "");
}

/** The two check digits, as the database checks them. */
export function cnpjValid(s: string): boolean {
  const d = onlyDigits(s);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const digit = (n: number) => {
    const weights = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    return sum % 11 < 2 ? 0 : 11 - (sum % 11);
  };
  return digit(12) === Number(d[12]) && digit(13) === Number(d[13]);
}

/** "1091-1/02" for a CNAE's seven digits. */
export const formatCnae = (code: string) =>
  code.length === 7 ? `${code.slice(0, 4)}-${code.slice(4, 5)}/${code.slice(5)}` : code;

/**
 * What the main CNAE's division says the business does, for the monthly
 * revenue report's three lines: 05–33 make things (indústria), 45–47 sell
 * them (comércio), 56 serves food (comércio for the MEI), the rest serve
 * (serviços). Farming (01–03) is not a MEI
 * line of its own: she chooses.
 */
export function activitiesFromCnae(code: string | null): Activity[] {
  if (!code || code.length < 2) return [];
  const division = Number(code.slice(0, 2));
  if (division <= 3) return [];
  if (division <= 33) return ["industria"];
  if (division >= 45 && division <= 47) return ["comercio"];
  // Food service (restaurants, snack bars, street food): the MEI pays ICMS on it, like a sale of goods.
  if (division === 56) return ["comercio"];
  return ["servicos"];
}

type Raw = Record<string, unknown>;

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function fromParts(cnpj: string, source: CnpjData["source"], p: {
  name: unknown; cnae: unknown; cnaeText: unknown; opened: unknown; mei: unknown;
}): CnpjData {
  const cnae = p.cnae == null ? null : onlyDigits(String(p.cnae)).padStart(7, "0");
  const opened = text(p.opened);
  return {
    cnpj,
    legal_name: text(p.name),
    cnae_code: cnae && cnae.length === 7 && cnae !== "0000000" ? cnae : null,
    cnae_text: text(p.cnaeText),
    opened_on: opened && /^\d{4}-\d{2}-\d{2}$/.test(opened) ? opened : null,
    is_mei: typeof p.mei === "boolean" ? p.mei : null,
    activities: activitiesFromCnae(cnae),
    source,
  };
}

/** BrasilAPI and Minha Receita share the Receita's field names. */
const receitaShape = (source: CnpjData["source"]) => (raw: Raw, cnpj: string) => fromParts(cnpj, source, {
  name: raw.razao_social, cnae: raw.cnae_fiscal, cnaeText: raw.cnae_fiscal_descricao,
  opened: raw.data_inicio_atividade, mei: raw.opcao_pelo_mei,
});

/** CNPJá's open API names things in English and does not say whether it is a MEI. */
const cnpjaShape = (raw: Raw, cnpj: string) => {
  const company = (raw.company ?? {}) as Raw;
  const main = (raw.mainActivity ?? {}) as Raw;
  return fromParts(cnpj, "cnpja", { name: company.name, cnae: main.id, cnaeText: main.text, opened: raw.founded, mei: null });
};

/** Gives up on a slow source; where the browser has no AbortSignal.timeout, it waits. */
const timeout = (ms: number) => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(ms) : undefined);

export class CnpjNotFound extends Error {}

const SOURCES: { url: (cnpj: string) => string; read: (raw: Raw, cnpj: string) => CnpjData }[] = [
  { url: (c) => `https://brasilapi.com.br/api/cnpj/v1/${c}`, read: receitaShape("brasilapi") },
  { url: (c) => `https://minhareceita.org/${c}`, read: receitaShape("minhareceita") },
  { url: (c) => `https://open.cnpja.com/office/${c}`, read: cnpjaShape },
];

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Her CNPJ in the public registry. A 404 from a source means the CNPJ does
 * not exist there; any other failure tries the next source. When every
 * source failed without a 404, it waits `retryAfterMs` and goes round once
 * more. Throws CnpjNotFound, or a plain Error when no source answered.
 */
export async function lookupCnpj(input: string, fetcher: typeof fetch = fetch, retryAfterMs = 2000): Promise<CnpjData> {
  const cnpj = onlyDigits(input);
  let notFound = false;
  for (let round = 0; round < 2; round++) {
    if (round > 0) await pause(retryAfterMs);
    for (const s of SOURCES) {
      try {
        const res = await fetcher(s.url(cnpj), { headers: { Accept: "application/json" }, signal: timeout(10000) });
        if (res.status === 404) {
          notFound = true;
          continue;
        }
        if (!res.ok) continue;
        return s.read((await res.json()) as Raw, cnpj);
      } catch {
        // Offline, a timeout, a source down or refusing for now: the next one.
      }
    }
    if (notFound) throw new CnpjNotFound(cnpj);
  }
  throw new Error("cnpj_lookup_unavailable");
}
