import { describe, expect, it, vi } from "vitest";
import { activitiesFromCnae, cnpjValid, CnpjNotFound, formatCnae, formatCnpj, lookupCnpj } from "./cnpj";

const json = (status: number, body: unknown) =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

describe("CNPJ", () => {
  it("masks as she types", () => {
    expect(formatCnpj("11")).toBe("11");
    expect(formatCnpj("11222")).toBe("11.222");
    expect(formatCnpj("112223330001")).toBe("11.222.333/0001");
    expect(formatCnpj("11222333000181999")).toBe("11.222.333/0001-81");
  });

  it("checks the two check digits", () => {
    expect(cnpjValid("11.222.333/0001-81")).toBe(true);
    expect(cnpjValid("11.222.333/0001-82")).toBe(false);
    expect(cnpjValid("11111111111111")).toBe(false);
    expect(cnpjValid("1122233300018")).toBe(false);
  });

  it("reads what the business does from the CNAE", () => {
    expect(activitiesFromCnae("5612100")).toEqual(["comercio"]);
    expect(activitiesFromCnae("1091102")).toEqual(["industria"]);
    expect(activitiesFromCnae("4721102")).toEqual(["comercio"]);
    expect(activitiesFromCnae("9602501")).toEqual(["servicos"]);
    expect(activitiesFromCnae("0113000")).toEqual([]);
    expect(formatCnae("1091102")).toBe("1091-1/02");
  });

  it("asks BrasilAPI, and Minha Receita when BrasilAPI fails", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(503, {}))
      .mockResolvedValueOnce(json(200, {
        razao_social: "BIA PAES", cnae_fiscal: 1091102, cnae_fiscal_descricao: "Fabricação de produtos de panificação",
        data_inicio_atividade: "2026-04-10", opcao_pelo_mei: true,
      }));
    const d = await lookupCnpj("11.222.333/0001-81", fetcher as unknown as typeof fetch);
    expect(fetcher.mock.calls[0][0]).toContain("brasilapi.com.br/api/cnpj/v1/11222333000181");
    expect(fetcher.mock.calls[1][0]).toContain("minhareceita.org/11222333000181");
    expect(d).toMatchObject({ legal_name: "BIA PAES", cnae_code: "1091102", opened_on: "2026-04-10", is_mei: true, activities: ["industria"], source: "minhareceita" });
  });

  it("says so when the CNPJ does not exist", async () => {
    const fetcher = vi.fn().mockResolvedValue(json(404, {}));
    await expect(lookupCnpj("11222333000181", fetcher as unknown as typeof fetch)).rejects.toBeInstanceOf(CnpjNotFound);
  });

  it("fails plainly when no source answers", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("offline"));
    await expect(lookupCnpj("11222333000181", fetcher as unknown as typeof fetch, 0)).rejects.toThrow("cnpj_lookup_unavailable");
    expect(fetcher).toHaveBeenCalledTimes(6);
  });

  it("asks CNPJá when the other two refuse, and says nothing about MEI from it", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(429, {}))
      .mockRejectedValueOnce(new TypeError("blocked"))
      .mockResolvedValueOnce(json(200, {
        founded: "2026-02-10", company: { name: "65.056.077 ALINE" }, mainActivity: { id: 7319002, text: "Promoção de vendas" },
      }));
    const d = await lookupCnpj("65056077000129", fetcher as unknown as typeof fetch, 0);
    expect(fetcher.mock.calls[2][0]).toContain("open.cnpja.com/office/65056077000129");
    expect(d).toMatchObject({ source: "cnpja", legal_name: "65.056.077 ALINE", cnae_code: "7319002", opened_on: "2026-02-10", is_mei: null, activities: ["servicos"] });
  });

  it("tries once more after a moment when every source refused", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(429, {})).mockResolvedValueOnce(json(503, {})).mockResolvedValueOnce(json(429, {}))
      .mockResolvedValueOnce(json(200, { razao_social: "BIA", cnae_fiscal: 1091102, opcao_pelo_mei: true }));
    const d = await lookupCnpj("11222333000181", fetcher as unknown as typeof fetch, 0);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(d).toMatchObject({ source: "brasilapi", is_mei: true });
  });
});
