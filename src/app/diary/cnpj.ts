// Her business's CNPJ (20270208): the mask, the check digits, the lookup in
// the public registry and what the main CNAE says the business does.
// The lookup runs in the browser: BrasilAPI first, Minha Receita if it fails.
// Both serve the Receita Federal's open CNPJ data. Whatever they return, she
// can correct it before saving.

export type Activity = "comercio" | "industria" | "servicos";

export interface CnpjData {
  cnpj: string;
  legal_name: string | null;
  cnae_code: string | null;
  cnae_text: string | null;
  opened_on: string | null;
  is_mei: boolean | null;
  activities: Activity[];
  source: "brasilapi" | "minhareceita";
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
 * them (comércio), the rest serve (serviços). Farming (01–03) is not a MEI
 * line of its own: she chooses.
 */
export function activitiesFromCnae(code: string | null): Activity[] {
  if (!code || code.length < 2) return [];
  const division = Number(code.slice(0, 2));
  if (division <= 3) return [];
  if (division <= 33) return ["industria"];
  if (division >= 45 && division <= 47) return ["comercio"];
  return ["servicos"];
}

type Raw = Record<string, unknown>;

function normalise(raw: Raw, cnpj: string, source: CnpjData["source"]): CnpjData {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const cnae = raw.cnae_fiscal == null ? null : onlyDigits(String(raw.cnae_fiscal)).padStart(7, "0");
  const opened = text(raw.data_inicio_atividade);
  return {
    cnpj,
    legal_name: text(raw.razao_social),
    cnae_code: cnae && cnae.length === 7 && cnae !== "0000000" ? cnae : null,
    cnae_text: text(raw.cnae_fiscal_descricao),
    opened_on: opened && /^\d{4}-\d{2}-\d{2}$/.test(opened) ? opened : null,
    is_mei: typeof raw.opcao_pelo_mei === "boolean" ? raw.opcao_pelo_mei : null,
    activities: activitiesFromCnae(cnae),
    source,
  };
}

/** Gives up on a slow source; where the browser has no AbortSignal.timeout, it waits. */
const timeout = (ms: number) => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(ms) : undefined);

export class CnpjNotFound extends Error {}

const SOURCES: { source: CnpjData["source"]; url: (cnpj: string) => string }[] = [
  { source: "brasilapi", url: (c) => `https://brasilapi.com.br/api/cnpj/v1/${c}` },
  { source: "minhareceita", url: (c) => `https://minhareceita.org/${c}` },
];

/**
 * Her CNPJ in the public registry. A 404 from a source means the CNPJ does
 * not exist; any other failure tries the next source. Throws CnpjNotFound,
 * or a plain Error when no source answered.
 */
export async function lookupCnpj(input: string, fetcher: typeof fetch = fetch): Promise<CnpjData> {
  const cnpj = onlyDigits(input);
  let notFound = false;
  for (const s of SOURCES) {
    try {
      const res = await fetcher(s.url(cnpj), { headers: { Accept: "application/json" }, signal: timeout(8000) });
      if (res.status === 404) {
        notFound = true;
        continue;
      }
      if (!res.ok) continue;
      return normalise((await res.json()) as Raw, cnpj, s.source);
    } catch {
      // Offline, a timeout or a source down: the next one.
    }
  }
  if (notFound) throw new CnpjNotFound(cnpj);
  throw new Error("cnpj_lookup_unavailable");
}
