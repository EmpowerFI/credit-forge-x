import { describe, expect, it } from "vitest";
import type { HistoryDay } from "./diary";
import { confirmedDays, decodeOfx, guessCategory, guessMethod, ofxCents, parseOfx, StatementError, suggest } from "./statement";

// The SGML form most Brazilian banks still export: a header, no closing tags
// on values, Windows-1252, and comma decimals from some of them.
const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX>
<SIGNONMSGSRSV1><SONRS><FI><ORG>Banco Teste</ORG></FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>0260<ACCTID>123</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261201000000[-3:BRT]
<DTEND>20261210000000[-3:BRT]
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261202120000[-3:BRT]
<TRNAMT>150,00
<FITID>A1
<MEMO>Transferência recebida pelo Pix - MARIA DA SILVA
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261203
<TRNAMT>-42.90
<FITID>A2
<MEMO>Compra no débito - ATACADAO SA
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261205
<TRNAMT>0.00
<FITID>A3
<MEMO>Estorno zero
</STMTTRN>
</BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="211"?>
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>341</BANKID></BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261208</DTPOSTED><TRNAMT>-1.234,56</TRNAMT><FITID>X1</FITID><NAME>ALUGUEL &amp; CONDOMINIO</NAME></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261209</DTPOSTED><TRNAMT>80.00</TRNAMT><FITID>X2</FITID><MEMO>STONE PAGAMENTOS credito</MEMO></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe("reading an OFX", () => {
  it("reads the SGML form: dates, signed cents, the bank and the period", () => {
    const s = parseOfx(SGML);
    expect(s.bank).toBe("Banco Teste");
    expect(s.from).toBe("2026-12-01");
    expect(s.to).toBe("2026-12-10");
    expect(s.movements.map((m) => [m.day, m.amount_cents])).toEqual([["2026-12-02", 15000], ["2026-12-03", -4290]]);
    expect(s.movements[0].memo).toContain("Pix");
  });

  it("reads the XML form, names the bank by its code, and unescapes", () => {
    const s = parseOfx(XML);
    expect(s.bank).toBe("Itaú");
    expect(s.movements[0]).toMatchObject({ day: "2026-12-08", amount_cents: -123456, memo: "ALUGUEL & CONDOMINIO" });
    // No DTSTART/DTEND: the period is the movements' own.
    expect([s.from, s.to]).toEqual(["2026-12-08", "2026-12-09"]);
  });

  it("unescapes once, so an escaped entity stays as written", () => {
    const s = parseOfx(XML.replace("ALUGUEL &amp; CONDOMINIO", "LOJA &amp;lt;3 &amp; CIA"));
    expect(s.movements[0].memo).toBe("LOJA &lt;3 & CIA");
  });

  it("refuses what is not an OFX, or one with nothing in it", () => {
    expect(() => parseOfx("Data;Valor\n01/12;10")).toThrow(StatementError);
    expect(() => parseOfx("<OFX><BANKTRANLIST></BANKTRANLIST></OFX>")).toThrow("no_movements");
  });

  it("reads amounts in either decimal style", () => {
    expect(ofxCents("-50.00")).toBe(-5000);
    expect(ofxCents("-50,5")).toBe(-5050);
    expect(ofxCents("1.234,56")).toBe(123456);
    expect(ofxCents("abc")).toBeNull();
  });

  it("decodes a Windows-1252 file as the header says", () => {
    const bytes = new Uint8Array([...new TextEncoder().encode("CHARSET:1252\n<OFX><MEMO>Transfer"), 0xea, ...new TextEncoder().encode("ncia")]);
    expect(decodeOfx(bytes.buffer)).toContain("Transferência");
  });
});

describe("what a description makes obvious", () => {
  it("guesses the category of an expense", () => {
    expect(guessCategory("Compra no débito - ATACADAO SA")).toBe("stock");
    expect(guessCategory("Pagamento de boleto - ENEL DISTRIBUICAO")).toBe("rent_utilities");
    expect(guessCategory("IFOOD.COM AGENCIA")).toBe("app_fees");
    expect(guessCategory("Tarifa mensal pacote")).toBe("fees");
    expect(guessCategory("UBER *TRIP")).toBe("transport");
    expect(guessCategory("Pagamento Mercado Pago")).toBe("other");
    expect(guessCategory("PIX ENVIADO JOANA")).toBe("other");
  });

  it("guesses how it was paid", () => {
    expect(guessMethod("Transferência recebida pelo Pix", "sale")).toBe("pix");
    expect(guessMethod("STONE PAGAMENTOS credito", "sale")).toBe("credit_card");
    expect(guessMethod("CIELO VENDAS", "sale")).toBe("debit_card");
    expect(guessMethod("Compra no débito - PADARIA", "expense")).toBe("debit_card");
    expect(guessMethod("Saque 24h", "expense")).toBe("cash");
    expect(guessMethod("TED RECEBIDA", "sale")).toBe("pix");
  });
});

describe("suggestions", () => {
  const statement = parseOfx(SGML);
  const history: HistoryDay[] = [{
    day: "2026-12-02", no_activity: false, quiet_reason: null,
    entries: [{ id: "e1", kind: "sale", amount_cents: 15000, payment_method: "pix", due_on: null, installments: 1, category: null, voided: false }],
  }];

  it("sets aside a movement she already wrote, and pre-sets the rest", () => {
    const list = suggest(statement, history, "2026-11-01", "2026-12-14");
    expect(list[0]).toMatchObject({ kind: "sale", duplicate: true, business: false });
    expect(list[1]).toMatchObject({ kind: "expense", amount_cents: 4290, category: "stock", payment_method: "debit_card", business: true });
  });

  it("does not count a voided line as written", () => {
    const voided = [{ ...history[0], entries: [{ ...history[0].entries[0], voided: true }] }];
    expect(suggest(statement, voided, "2026-11-01", "2026-12-14")[0].duplicate).toBe(false);
  });

  it("matches one line to one movement", () => {
    const twice = { ...statement, movements: [statement.movements[0], { ...statement.movements[0], id: "again" }] };
    expect(suggest(twice, history, "2026-11-01", "2026-12-14").map((s) => s.duplicate)).toEqual([true, false]);
  });

  it("cannot record a day before her business joined", () => {
    const list = suggest(statement, [], "2026-12-03", "2026-12-14");
    expect(list.map((s) => [s.outOfRange, s.business])).toEqual([[true, false], [false, true]]);
  });

  it("sends only what she confirmed, grouped by day, with no description", () => {
    const list = suggest(statement, [], "2026-11-01", "2026-12-14");
    list[0].business = false;
    const days = confirmedDays(list);
    expect(days).toEqual([{ day: "2026-12-03", lines: [{ kind: "expense", amount_cents: 4290, payment_method: "debit_card", category: "stock" }] }]);
    expect(JSON.stringify(days)).not.toMatch(/ATACADAO|MARIA/);
  });
});
