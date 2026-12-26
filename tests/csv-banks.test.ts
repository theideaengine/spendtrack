import { describe, expect, it } from "vitest";
import { decodeCsv, detectDateOrder, parseAmount, parseCsv, parseDateFlexible, splitRecords } from "@/lib/csv";

// Every file here is made up. The layouts follow what banks in these countries export.
const brief = (text: string, opt = {}) =>
  parseCsv(text, opt).rows.map((r) => `${r.date} ${r.type === "INCOME" ? "+" : "-"}${r.amount} ${r.currency ?? "?"} ${r.merchant}`);

describe("bank exports by country", () => {
  it("Germany: lines above the header, semicolons, comma decimals, payee before purpose", () => {
    const t = [
      '"Kontonummer:";"DE00 0000 0000 0000 0000 00"', '"Zeitraum:";"01.06.2026 - 30.06.2026"', '"Kontostand vom 30.06.2026:";"1.234,56 EUR"', "",
      '"Buchungstag";"Wertstellung";"Buchungstext";"Auftraggeber / Begünstigter";"Verwendungszweck";"Betrag (EUR)";"Saldo"',
      '"05.06.2026";"05.06.2026";"Lastschrift";"Stadtwerke Beispiel";"Abschlag Juni";"-1.085,00";"2.000,00"',
      '"06.06.2026";"07.06.2026";"Gehalt";"Muster GmbH";"Lohn";"2.500,00";"4.500,00"',
      '"30.06.2026";"30.06.2026";"Abschluss";"";"Kontoführung";"-4,90";"4.495,10"',
    ].join("\r\n");
    expect(brief(t)).toEqual(["2026-06-05 -1085 EUR Stadtwerke Beispiel", "2026-06-06 +2500 EUR Muster GmbH", "2026-06-30 -4.9 EUR Abschluss"]);
  });
  it("USA: month-first for the whole file, also where the day is 12 or less", () => {
    const t = "Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n06/05/2026,06/06/2026,GROCERY MART,Groceries,Sale,-45.10,\n06/25/2026,06/26/2026,PAYROLL,,ACH,1500.00,\n";
    expect(brief(t)).toEqual(["2026-06-05 -45.1 ? GROCERY MART", "2026-06-25 +1500 ? PAYROLL"]);
    expect(parseCsv(t)).toMatchObject({ dateOrder: "mdy", dateUnsure: false });
  });
  it("USA: a file without any header", () => {
    const t = '"06/25/2026","-12.50","*","","COFFEE SHOP"\n"06/26/2026","-8.00","*","","BOOK STORE"\n';
    expect(brief(t)).toEqual(["2026-06-25 -12.5 ? COFFEE SHOP", "2026-06-26 -8 ? BOOK STORE"]);
  });
  it("Spain: Fecha valor is not the booking date, balance is not the amount", () => {
    const t = "Fecha;Fecha valor;Concepto;Importe;Saldo\n05/06/2026;04/06/2026;SUPERMERCADO;-23,40;1.000,00\n25/06/2026;25/06/2026;NÓMINA;1.800,00;2.800,00\n";
    expect(brief(t)).toEqual(["2026-06-05 -23.4 ? SUPERMERCADO", "2026-06-25 +1800 ? NÓMINA"]);
  });
  it("France: Débit and Crédit columns, space as thousands separator", () => {
    const t = "Date;Libellé;Débit euros;Crédit euros\n13/06/2026;CARTE BOULANGERIE;4,20;\n14/06/2026;VIREMENT SALAIRE;;2 100,00\n";
    expect(brief(t)).toEqual(["2026-06-13 -4.2 ? CARTE BOULANGERIE", "2026-06-14 +2100 ? VIREMENT SALAIRE"]);
  });
  it("Italy: Dare / Avere", () => {
    const t = "Data contabile;Data valuta;Descrizione;Dare;Avere;Divisa\n13/06/2026;14/06/2026;FARMACIA;12,00;;EUR\n15/06/2026;15/06/2026;STIPENDIO;;1.700,50;EUR\n";
    expect(brief(t)).toEqual(["2026-06-13 -12 EUR FARMACIA", "2026-06-15 +1700.5 EUR STIPENDIO"]);
  });
  it("Brazil: Valor is the amount, R$ is the currency", () => {
    const t = "Data,Descrição,Valor\n13/06/2026,Padaria,\"-R$ 18,90\"\n14/06/2026,Pix recebido,\"R$ 1.250,00\"\n";
    expect(brief(t)).toEqual(["2026-06-13 -18.9 BRL Padaria", "2026-06-14 +1250 BRL Pix recebido"]);
  });
  it("Russia: Cyrillic names, space thousands, comma decimals", () => {
    const t = "Дата операции;Описание;Сумма;Валюта;Остаток\n13.06.2026;Продукты;-1 250,50;RUB;10 000,00\n14.06.2026;Зарплата;90 000,00;RUB;100 000,00\n";
    expect(brief(t)).toEqual(["2026-06-13 -1250.5 RUB Продукты", "2026-06-14 +90000 RUB Зарплата"]);
  });
  it("Japan: paid out / paid in columns, yen without decimals", () => {
    const t = "日付,摘要,お支払金額,お預り金額,残高\n2026年6月5日,コンビニ,\"1,280\",,\"98,720\"\n2026/6/25,給与,,\"280,000\",\"378,720\"\n";
    expect(brief(t)).toEqual(["2026-06-05 -1280 ? コンビニ", "2026-06-25 +280000 ? 給与"]);
  });
  it("China: one amount and a 收/支 column", () => {
    const t = "支付账单\n账号:[demo]\n\n交易时间,交易对方,商品说明,收/支,金额(元)\n2026-06-05 12:30:00,小卖部,饮料,支出,12.50\n2026-06-06 09:00:00,某公司,工资,收入,8000.00\n";
    expect(brief(t)).toEqual(["2026-06-05 -12.5 CNY 小卖部", "2026-06-06 +8000 CNY 某公司"]);
  });
  it("India: lakh grouping, short month names, withdrawal and deposit columns", () => {
    const t = "Txn Date,Value Date,Narration,Ref No.,Withdrawal Amt (INR),Deposit Amt (INR),Balance\n05-Jun-26,05-Jun-26,UPI/TEA STALL,1234,40.00,,\"1,00,000.00\"\n30-Jun-26,30-Jun-26,SALARY,1235,,\"1,23,456.78\",\"2,23,416.78\"\n";
    expect(brief(t)).toEqual(["2026-06-05 -40 INR UPI/TEA STALL", "2026-06-30 +123456.78 INR SALARY"]);
  });
  it("India: CR / DR behind the amount, and a Dr/Cr column", () => {
    expect(brief("Date,Details,Amount\n13/06/2026,FUEL,500.00 DR\n14/06/2026,REFUND,200.00 CR\n")).toEqual(["2026-06-13 -500 ? FUEL", "2026-06-14 +200 ? REFUND"]);
    expect(brief("Date,Particulars,Dr/Cr,Amount\n13/06/2026,FUEL,DR,500.00\n14/06/2026,REFUND,CR,200.00\n")).toEqual(["2026-06-13 -500 ? FUEL", "2026-06-14 +200 ? REFUND"]);
  });
});

describe("what the file does not settle", () => {
  it("says when the dates fit both orders, and takes the hint and then the choice", () => {
    const t = "Date,Description,Amount\n06/05/2026,A,-1.00\n07/05/2026,B,-2.00\n";
    expect(parseCsv(t)).toMatchObject({ dateOrder: "dmy", dateUnsure: true });
    expect(parseCsv(t, { dateOrderHint: "mdy" }).rows[0].date).toBe("2026-06-05");
    expect(parseCsv(t, { dateOrder: "mdy" })).toMatchObject({ dateUnsure: false });
  });
  it("dots and year-first dates are never in doubt", () => {
    expect(detectDateOrder(["05.06.2026", "06.06.2026"], "mdy")).toEqual({ order: "dmy", sure: true });
    expect(detectDateOrder(["2026-06-05"]).sure).toBe(true);
    expect(detectDateOrder(["25/06/2026", "06/25/2026"]).sure).toBe(false); // contradicts itself
  });
  it("the user's columns and signs win over the detection", () => {
    const t = "Date,A,B,C\n2026-06-13,Shop,ref 9,10.00\n2026-06-14,Work,ref 8,20.00\n";
    const r = parseCsv(t, { mapping: { merchant: 2, amount: 3 }, spending: "negative" });
    expect(r.rows.map((x) => [x.merchant, x.type])).toEqual([["ref 9", "INCOME"], ["ref 8", "INCOME"]]);
    expect(parseCsv("Date,Text,Amount\n2026-06-13,Shop,10.00\n2026-06-14,Refund,-20.00\n", { spending: "positive" }).rows.map((x) => x.type)).toEqual(["EXPENSE", "INCOME"]);
    expect(parseCsv(t, { mapping: { debit: 3 } }).rows.map((x) => x.type)).toEqual(["EXPENSE", "EXPENSE"]);
  });
  it("rows that are left out are shown with the reason", () => {
    const r = parseCsv("Date,Description,Amount\n2026-06-13,Shop,-10.00\n,Total,-10.00\n2026-06-14,Pending,\n2026-06-15,Free,0.00\n");
    expect(r.rows).toHaveLength(1);
    expect(r.skippedRows.map((s) => [s.line, s.reason])).toEqual([[3, "date"], [4, "amount"], [5, "zero"]]);
  });
});

describe("text and numbers", () => {
  it("quotes: line breaks inside, inches, a quote that never closes", () => {
    expect(splitRecords('a,"b\nc",d\n', ",")).toEqual([["a", "b c", "d"]]);
    expect(splitRecords('x,12" pipe,y\n', ",")).toEqual([["x", '12" pipe', "y"]]);
    expect(splitRecords('a,"open\nb,c\n', ",")).toHaveLength(2);
  });
  it("minus signs of every kind, and several thousands groups", () => {
    expect(parseAmount("−12.50")).toBe(-12.5);
    expect(parseAmount("12,50-")).toBe(-12.5);
    expect(parseAmount("1.234.567")).toBe(1234567);
    expect(parseAmount("1,23,456.78")).toBe(123456.78);
    expect(parseAmount("Rs. 500")).toBe(500);
    expect(parseAmount("１２３")).toBe(123);
    expect(parseAmount("1'234.50")).toBe(1234.5);
  });
  it("dates with month names in seven languages", () => {
    for (const s of ["5 Jun 2026", "5. Juni 2026", "5 jun. 2026", "5 juin 2026", "5 giugno 2026", "5 de junho de 2026", "5 июня 2026", "05-Jun-26", "20260605", "2026年6月5日"]) {
      expect(parseDateFlexible(s), s).toBe("2026-06-05");
    }
    expect(parseDateFlexible("5 juillet 2026")).toBe("2026-07-05");
    expect(parseDateFlexible("5 mai 2026")).toBe("2026-05-05");
  });
  it("old encodings are recognised", () => {
    const latin = Uint8Array.from(Buffer.from("Datum;Empfänger;Betrag\n13.06.2026;Bäckerei;-3,20\n", "latin1"));
    expect(brief(decodeCsv(latin))).toEqual(["2026-06-13 -3.2 ? Bäckerei"]);
    const cyr = (s: string) => Uint8Array.from([...s].map((c) => { const n = c.charCodeAt(0); return n >= 0x410 && n <= 0x44f ? n - 0x350 : n; })); // windows-1251
    expect(brief(decodeCsv(cyr("Дата;Описание;Сумма\n13.06.2026;Кафе;-320,00\n")))).toEqual(["2026-06-13 -320 ? Кафе"]);
    const sjis = Uint8Array.from([0x93, 0xfa, 0x95, 0x74, 0x2c, 0x93, 0x45, 0x97, 0x76, 0x2c, 0x8b, 0xe0, 0x8a, 0x7a, ...Buffer.from("\n2026/06/13,ABC,-500\n")]); // 日付,摘要,金額
    expect(brief(decodeCsv(sjis))).toEqual(["2026-06-13 -500 ? ABC"]);
    expect(decodeCsv(Uint8Array.from([0xff, 0xfe, 0x41, 0x00]))).toContain("A");
  });
});
