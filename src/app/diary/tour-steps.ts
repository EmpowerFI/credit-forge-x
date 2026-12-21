import { createContext, useContext } from "react";
import { WEEKLY_TIP_PARKED } from "./diary";

/** Starts the tutorial from anywhere in the diary (Layout provides it). */
export const TourContext = createContext<{ start: () => void }>({ start: () => undefined });

export const useTour = () => useContext(TourContext);

/** One slide of the tutorial: a picture of the real screen, a title, one sentence. */
export interface TourStep {
  image: { en: string; pt: string };
  /** What the picture shows, for a screen reader. */
  alt: { en: string; pt: string };
  title: { en: string; pt: string };
  body: { en: string; pt: string };
}

// The pictures are screenshots of the diary itself, retaken whenever its
// screens change (scripts/diary/tour-shots.mjs).
const pic = (name: string) => ({ en: `/app/diario-tour/${name}-en.jpg`, pt: `/app/diario-tour/${name}-pt.jpg` });

/** The diary, slide by slide, in the order she uses it. */
const ALL_STEPS: TourStep[] = [
  {
    image: pic("1-today"),
    alt: { en: "The Today screen", pt: "A tela Hoje" },
    title: { en: "Note your day", pt: "Anote o seu dia" },
    body: {
      en: "Tap Sale or Expense. No activity? Tap No activity. Served a client who had already paid? Tap Session already paid.",
      pt: "Toque em Venda ou Gasto. Sem movimento? Toque em Não tive movimento. Atendeu cliente que já tinha pago? Toque em Atendimento já pago.",
    },
  },
  {
    image: pic("2-entry"),
    alt: { en: "The form for a sale or an expense", pt: "O formulário de venda ou gasto" },
    title: { en: "One item at a time", pt: "Um item por vez" },
    body: {
      en: "The amount and how it was paid. Paid later or in instalments? Tick it on the item.",
      pt: "Valor e forma de pagamento. Recebe depois ou parcelou? Marque no item.",
    },
  },
  {
    image: pic("3-saved"),
    alt: { en: "The items already saved, below the form", pt: "Os lançamentos já salvos, abaixo do formulário" },
    title: { en: "Saved at once", pt: "Salvo na hora" },
    body: {
      en: "Each item is saved when you tap Save. Made a mistake? Tap Delete.",
      pt: "Cada item fica salvo quando você toca em Salvar. Errou? Toque em Excluir.",
    },
  },
  {
    image: pic("3b-day"),
    alt: { en: "The day's sales, expenses and personal spending", pt: "As vendas, os gastos e o gasto pessoal do dia" },
    title: { en: "Business and personal", pt: "Negócio e pessoal" },
    body: {
      en: "Sales and business expenses. Below, your personal spending: business money that went to you or the house.",
      pt: "Vendas e gastos do negócio. Embaixo, o seu gasto pessoal: dinheiro do negócio que foi para você ou para a casa.",
    },
  },
  {
    image: pic("4-month"),
    alt: { en: "The month in Reports", pt: "O mês em Relatórios" },
    title: { en: "Your month", pt: "Seu mês" },
    body: {
      en: "In Reports: what is left before your owner's pay, and how close it is to your goal for the month.",
      pt: "Em Relatórios: quanto sobrou antes do seu pró-labore e o quanto já chegou perto da sua meta do mês.",
    },
  },
  {
    image: pic("5-reading"),
    alt: { en: "The tip of the week", pt: "A dica da semana" },
    title: { en: "Tip of the week", pt: "Dica da semana" },
    body: {
      en: "Record 3 days in a week and, from Sunday, a tip for your business is waiting when you open the diary.",
      pt: "Registre 3 dias na semana e, a partir de domingo, chega uma dica para o seu negócio quando você abrir o diário.",
    },
  },
  {
    image: pic("6-challenges"),
    alt: { en: "The Challenges screen", pt: "A tela Desafios" },
    title: { en: "Your journey", pt: "Sua jornada" },
    body: {
      en: "Under Challenges: your progress, your reward and who supports you.",
      pt: "Em Desafios: o seu progresso, a sua recompensa e quem apoia você.",
    },
  },
  {
    image: pic("7-profile"),
    alt: { en: "The profile screen", pt: "A tela do perfil" },
    title: { en: "Your profile", pt: "Seu perfil" },
    body: {
      en: "Tap your initial at the top for reminders, your opening days, your goal and this tutorial.",
      pt: "Toque na sua inicial, lá em cima, para lembretes, dias de funcionamento, sua meta e este tutorial.",
    },
  },
];

/** The tour, without the weekly tip while it is parked. */
export const TOUR: TourStep[] = ALL_STEPS.filter((s) => !(WEEKLY_TIP_PARKED && s.image.pt === pic("5-reading").pt));
