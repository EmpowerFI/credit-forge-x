import { describe, expect, it } from "vitest";
import type { HistoryDay } from "./diary";
import {
  confirmedDays, csvCents, decodeOfx, guessCategory, guessMethod, isPdf, ofxCents, parseCsv, parseOfx, parseStatement, StatementError,
  linesFromPieces, maskStatement, statementFromPdf, suggest,
} from "./statement";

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
    expect(list[0]).toMatchObject({ kind: "sale", duplicate: true, use: "skip" });
    expect(list[1]).toMatchObject({ kind: "expense", amount_cents: 4290, category: "stock", payment_method: "debit_card", use: "business" });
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
    expect(list.map((s) => [s.outOfRange, s.use])).toEqual([[true, "skip"], [false, "business"]]);
  });

  it("sends only what she confirmed, grouped by day, with no description", () => {
    const list = suggest(statement, [], "2026-11-01", "2026-12-14");
    list[0].use = "skip";
    const days = confirmedDays(list);
    expect(days).toEqual([{ day: "2026-12-03", lines: [{ kind: "expense", amount_cents: 4290, payment_method: "debit_card", category: "stock" }] }]);
    expect(JSON.stringify(days)).not.toMatch(/ATACADAO|MARIA/);
  });

  it("records a personal expense as Gasto pessoal, and a personal income not at all", () => {
    const list = suggest(statement, [], "2026-11-01", "2026-12-14");
    list[0].use = "personal"; // the Pix she received
    list[1].use = "personal"; // the purchase
    expect(confirmedDays(list)).toEqual([
      { day: "2026-12-03", lines: [{ kind: "expense", amount_cents: 4290, payment_method: "debit_card", category: "withdrawal" }] },
    ]);
  });

  it("leaves out what she chose not to record", () => {
    const list = suggest(statement, [], "2026-11-01", "2026-12-14");
    list.forEach((s) => { s.use = "skip"; });
    expect(confirmedDays(list)).toEqual([]);
  });
});

// ------------------------------------------------------------------ CSV
// Shaped after each bank's export; the names and amounts are made up.

const NUBANK = `Data,Valor,Identificador,Descrição
01/12/2026,-42.90,6a1f-1,Compra no débito - ATACADAO SA
02/12/2026,150.00,6a1f-2,"Transferência recebida pelo Pix - MARIA DA SILVA - •••.123.456-•• - BCO DO BRASIL"
03/12/2026,-1234.56,6a1f-3,Pagamento de boleto efetuado - ALUGUEL
`;

const NUBANK_CARD = `date,title,amount
2026-12-04,Shopee *Embalagens,35.00
2026-12-05,Pagamento recebido,-500.00
2026-12-06,Posto Ipiranga,120.50
`;

const INTER = `Extrato Conta Corrente
Conta ;1234567-8
Período ;01/12/2026 a 07/12/2026

Data Lançamento;Histórico;Descrição;Valor;Saldo
01/12/2026;Pix recebido;"Cp :12345678-JOANA";1.250,00;1.250,00
02/12/2026;Pagamento efetuado;ENEL DISTRIBUICAO;-210,35;1.039,65
02/12/2026;Saldo do dia;;0,00;1.039,65
`;

const MERCADO_PAGO = `INITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE
0,00;300,00;-80,00;220,00

RELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE
05-12-2026;Rendimentos;111;0,00;0,00
05-12-2026;Liberação de dinheiro Venda;112;300,00;300,00
06-12-2026;Pagamento com QR Pix FORNECEDOR LTDA;113;-80,00;220,00
`;

const DEBIT_CREDIT = `Data;Lançamento;Crédito (R$);Débito (R$)
08/12/26;TED RECEBIDA;500,00;
09/12/26;TARIFA PACOTE;;19,90
`;

describe("parseCsv", () => {
  it("reads Nubank's account CSV: commas, a decimal point, and no ID in the memo", () => {
    const s = parseCsv(NUBANK);
    expect(s.bank).toBe("Nubank");
    expect(s.movements.map((m) => [m.day, m.amount_cents])).toEqual([["2026-12-01", -4290], ["2026-12-02", 15000], ["2026-12-03", -123456]]);
    expect(s.movements[1].memo).toContain("MARIA");
    expect(s.movements[0].memo).not.toContain("6a1f");
    expect([s.from, s.to]).toEqual(["2026-12-01", "2026-12-03"]);
  });

  it("reads Nubank's card bill as credit card expenses, leaving out the bill's payment", () => {
    const s = parseCsv(NUBANK_CARD);
    expect(s.movements.map((m) => [m.amount_cents, m.method])).toEqual([[-3500, "credit_card"], [-12050, "credit_card"]]);
    const list = suggest(s, [], "2026-11-01", "2026-12-31");
    expect(list.map((x) => [x.kind, x.payment_method, x.category])).toEqual([
      ["expense", "credit_card", "app_fees"], ["expense", "credit_card", "transport"],
    ]);
  });

  it("finds Inter's header below its preamble and skips the day's balance", () => {
    const s = parseCsv(INTER);
    expect(s.bank).toBe("Inter");
    expect(s.movements.map((m) => [m.day, m.amount_cents])).toEqual([["2026-12-01", 125000], ["2026-12-02", -21035]]);
    expect(s.movements[0].memo).toBe("Pix recebido · Cp :12345678-JOANA");
  });

  it("reads Mercado Pago's report past its balance block, dropping zero lines", () => {
    const s = parseCsv(MERCADO_PAGO);
    expect(s.bank).toBe("Mercado Pago");
    expect(s.movements.map((m) => [m.day, m.amount_cents])).toEqual([["2026-12-05", 30000], ["2026-12-06", -8000]]);
  });

  it("reads separate credit and debit columns and two-digit years", () => {
    const s = parseCsv(DEBIT_CREDIT);
    expect(s.bank).toBeNull();
    expect(s.movements.map((m) => [m.day, m.amount_cents])).toEqual([["2026-12-08", 50000], ["2026-12-09", -1990]]);
  });

  it("refuses a file with no date and amount columns", () => {
    expect(() => parseCsv("nome;telefone\nAna;1199")).toThrow("csv_columns");
  });

  it("reads the amounts banks write", () => {
    expect(csvCents("-1.234,56")).toBe(-123456);
    expect(csvCents("R$ -50,00")).toBe(-5000);
    expect(csvCents("-R$ 50,00")).toBe(-5000);
    expect(csvCents("1,234.56")).toBe(123456);
    expect(csvCents("-50.00")).toBe(-5000);
    expect(csvCents("(50,00)")).toBe(-5000);
    expect(csvCents("50,00 D")).toBe(-5000);
    expect(csvCents("50,00 C")).toBe(5000);
    expect(csvCents("50,00-")).toBe(-5000);
    expect(csvCents("1.234")).toBe(123400);
    expect(csvCents("")).toBeNull();
    expect(csvCents("abc")).toBeNull();
  });
});

describe("parseStatement", () => {
  const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  it("tells an OFX from a CSV by its content, and says a PDF is not read yet", () => {
    expect(parseStatement(bytes(SGML)).format).toBe("ofx");
    expect(parseStatement(bytes(NUBANK)).format).toBe("csv");
    expect(() => parseStatement(bytes("%PDF-1.7\n..."))).toThrow("pdf_not_yet");
  });
});

describe("PDF", () => {
  it("knows a PDF, and turns the function's answer into a statement", () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\n...").buffer as ArrayBuffer;
    expect(isPdf(bytes)).toBe(true);
    expect(isPdf(new TextEncoder().encode(NUBANK).buffer as ArrayBuffer)).toBe(false);
    const s = statementFromPdf({
      bank: "Itaú", from: "2026-12-01", to: "2026-12-02", card_bill: true,
      movements: [
        { id: "pdf:0", day: "2026-12-01", amount_cents: -5000, memo: "POSTO" },
        { id: "pdf:1", day: "2026-12-02", amount_cents: 2000, memo: "ESTORNO" },
      ],
    });
    expect(s.movements.map((m) => m.method)).toEqual(["credit_card", undefined]);
  });
});

describe("a PDF's text, on her phone", () => {
  it("puts the pieces back into lines, top to bottom and left to right", () => {
    const at = (str: string, x: number, y: number, page = 1) => ({ str, x, y, page });
    expect(linesFromPieces([
      at("180,00", 524, 712), at("01/12/2026", 31, 712.4), at("PIX RECEBIDO", 123, 711),
      at("Cliente: ANA", 30, 778), at(" ", 192, 778),
      at("Saldo", 30, 790, 2),
    ])).toEqual(["Cliente: ANA", "01/12/2026 PIX RECEBIDO 180,00", "Saldo"]);
  });

  // As a bank prints it: her name, documents, account and address in the
  // header, and some of them again inside the movements.
  const LINES = [
    "Banco Exemplo S.A. — Extrato de conta corrente",
    "Cliente: MARIA APARECIDA DOS SANTOS CPF 123.456.789-01",
    "Rua das Flores, 120, apto 34 — Vila Nova",
    "São Paulo SP CEP 01310-100",
    "Agência 0001 Conta 12345-6",
    "Período: 01/12/2026 a 10/12/2026 Emitido por maria.santos@email.com",
    "01/12/2026 SALDO ANTERIOR 1.000,00",
    "01/12/2026 PIX RECEBIDO - CLIENTE ANA PEREIRA 180,00",
    "02/12/2026 PIX ENVIADO - Maria Aparecida Santos ***.456.789-** -50,00",
    "03/12/2026 TED 0341 AG 1234 CC 98765-4 -200,00",
    "04/12/2026 COMPRA CARTAO 5234 **** **** 1234 ATACADAO -312,45",
    "05/12/2026 BOLETO 34191790010104351004791020150008 -89,90",
    "SAC 0800 123 4567 Ouvidoria (11) 3003-4000",
  ];

  it("sends only lines with a date, an amount or the kind of document, with her details hidden", () => {
    const text = maskStatement(LINES, "Maria Aparecida dos Santos");
    expect(text.split("\n")).toEqual([
      "Banco Exemplo S.A. — Extrato de conta corrente",
      "Período: 01/12/2026 a 10/12/2026 Emitido por [oculto]",
      "01/12/2026 SALDO ANTERIOR 1.000,00",
      "01/12/2026 PIX RECEBIDO - CLIENTE ANA PEREIRA 180,00",
      "02/12/2026 PIX ENVIADO - [oculto] [oculto] [oculto] [oculto] -50,00",
      "03/12/2026 TED 0341 AG [oculto] CC [oculto] -200,00",
      "04/12/2026 COMPRA CARTAO 5234 **** **** 1234 ATACADAO -312,45",
      "05/12/2026 BOLETO [oculto] -89,90",
    ]);
    for (const secret of ["MARIA", "Aparecida", "SANTOS", "123.456", "01310", "Flores", "12345-6", "@", "3003"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("hides her name with or without accents, and only as a whole word", () => {
    const text = maskStatement(["01/12/2026 PIX JOSÉ CONCEIÇÃO 10,00", "02/12/2026 CONCEICAOZINHA LANCHES 5,00"], "José da Conceição");
    expect(text).toBe("01/12/2026 PIX [oculto] [oculto] 10,00\n02/12/2026 CONCEICAOZINHA LANCHES 5,00");
  });

  it("keeps amounts written with a dot, and dates in any of the banks' forms", () => {
    expect(maskStatement(["2026-12-01 Payment 1180.00", "15 DEZ Uber 23,90"], null)).toBe("2026-12-01 Payment 1180.00\n15 DEZ Uber 23,90");
  });

  it("refuses a PDF with no amount in its text: a scan, or not a statement", () => {
    expect(() => maskStatement([], "Ana")).toThrow("pdf_no_text");
    expect(() => maskStatement(["Contrato de prestação de serviços", "Assinado em 01/12/2026"], "Ana")).toThrow("pdf_no_text");
  });
});
