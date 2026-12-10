import { localized } from "../i18n";

/**
 * The answers a business's profile is given in, at enrolment and under
 * Perfil > Meus negócios: the same lists, so the same words (20270128).
 */
export const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
  "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];

export const SINCE = localized([
  { value: "1", label: { en: "Less than 6 months", pt: "Menos de 6 meses" } },
  { value: "6", label: { en: "6 months to 1 year", pt: "De 6 meses a 1 ano" } },
  { value: "12", label: { en: "1 to 3 years", pt: "De 1 a 3 anos" } },
  { value: "36", label: { en: "3 to 5 years", pt: "De 3 a 5 anos" } },
  { value: "60", label: { en: "More than 5 years", pt: "Mais de 5 anos" } },
  { value: "", label: { en: "I don't know", pt: "Não sei" } },
]);

export const FORMALIZATION = localized([
  { value: "mei", label: { en: "Yes, I am a MEI", pt: "Sim, sou MEI" } },
  { value: "cnpj", label: { en: "Yes, another CNPJ", pt: "Sim, outro CNPJ" } },
  { value: "none", label: { en: "Not yet", pt: "Ainda não tenho" } },
]);
