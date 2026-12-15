import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Matches } from "./Conexoes";
import { diary, type Match, type MatchOption, phoneText } from "./diary";

const options: MatchOption[] = [
  { slug: "embalagens", label_pt: "Embalagens", label_en: "Packaging", mine: false, general: true },
  { slug: "entrega", label_pt: "Entrega e motoboy", label_en: "Delivery", mine: false, general: true },
  { slug: "foto_video", label_pt: "Foto e vídeo de produto", label_en: "Product photos and video", mine: false, general: true },
];

const match = (m: Partial<Match>): Match => ({
  business_id: crypto.randomUUID(), name: null, sector: null, city: null, state: null,
  they_offer: [], they_want: [], mutual: false, can_contact: false, ...m,
});

function show(matches: Match[]) {
  vi.spyOn(diary, "matches").mockResolvedValue({ joined: true, matches });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Matches options={options} /></QueryClientProvider>);
}

afterEach(() => vi.restoreAllMocks());

describe("Conexões' matches", () => {
  it("are shown in the server's order, with what fits", async () => {
    show([
      match({ name: "Bia Entregas", city: "São Paulo", state: "SP", they_offer: ["entrega"], they_want: ["embalagens"], mutual: true }),
      match({ name: "Cris Foto", city: "Campinas", state: "SP", they_offer: ["foto_video"] }),
    ]);
    const cards = await screen.findAllByRole("listitem");
    expect(within(cards[0]).getByRole("heading").textContent).toBe("Bia Entregas");
    expect(within(cards[0]).getByText(/Fits both ways|Combina nos dois sentidos/)).toBeTruthy();
    expect(within(cards[0]).getByText(/Delivery|Entrega e motoboy/)).toBeTruthy();
    expect(within(cards[1]).queryByText(/Fits both ways|Combina nos dois sentidos/)).toBeNull();
    expect(within(cards[1]).getByText(/Campinas · SP/)).toBeTruthy();
  });

  it("offer WhatsApp only where the owner allowed it", async () => {
    show([match({ name: "Allowed", can_contact: true, they_offer: ["entrega"] }), match({ name: "Not allowed", they_offer: ["entrega"] })]);
    const cards = await screen.findAllByRole("listitem");
    expect(within(cards[0]).getByRole("button", { name: /WhatsApp/ })).toBeTruthy();
    expect(within(cards[1]).queryByRole("button", { name: /WhatsApp/ })).toBeNull();
    expect(within(cards[1]).getByRole("button", { name: /Hide|Ocultar/ })).toBeTruthy();
    expect(within(cards[1]).getByRole("button", { name: /Report|Denunciar/ })).toBeTruthy();
  });

  it("say so when nothing fits yet", async () => {
    show([]);
    expect(await screen.findByText(/No business fits yours yet|Ainda não há negócios/)).toBeTruthy();
  });
});

describe("phoneText", () => {
  it("writes a number as she does", () => {
    expect(phoneText("+5511987654321")).toBe("(11) 98765-4321");
    expect(phoneText("+551133334444")).toBe("(11) 3333-4444");
    expect(phoneText(null)).toBe("");
  });
});
