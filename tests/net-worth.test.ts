/** Net worth maths: latest balance up to the month end, a negative balance is a debt, investment accounts apart, items by date, CSV. */
import { describe, expect, it } from "vitest";
import {
  balancesAsOf,
  computeNetWorth,
  lastCompleteMonth,
  monthEndOf,
  netWorthCsvRows,
} from "@/lib/net-worth";
import { csvCell, toCsv } from "@/lib/csv";

const ACCOUNTS = [
  { id: "rev", name: "Revolut", type: "BANK" },
  { id: "amex", name: "Credit card DE", type: "CARD" },
  { id: "t212", name: "Broker", type: "INVESTMENT" },
  { id: "biz", name: "Business account", type: "BANK" },
];
const BALANCES = [
  { accountId: "rev", asOf: "2031-08-31", eur: 1000 },
  { accountId: "rev", asOf: "2031-09-30", eur: 1500 },
  { accountId: "rev", asOf: "2031-10-10", eur: 9999 }, // after the September month end
  { accountId: "amex", asOf: "2031-09-20", eur: -1234.56 },
  { accountId: "t212", asOf: "2031-09-30", eur: 50000 },
  { accountId: "biz", asOf: "2031-09-30", eur: 8500.25 },
];

describe("helpers", () => {
  it("month end, last complete month", () => {
    expect(monthEndOf("2031-02-10")).toBe("2031-02-28");
    expect(monthEndOf("2028-02-01")).toBe("2028-02-29");
    expect(lastCompleteMonth("2031-10-19")).toBe("2031-09-01");
    expect(lastCompleteMonth("2031-01-03")).toBe("2030-12-01");
  });
  it("balancesAsOf takes the latest on or before the cut-off", () => {
    const m = balancesAsOf(BALANCES, "2031-09-30");
    expect(m.get("rev")?.eur).toBe(1500);
    expect(balancesAsOf(BALANCES, "2031-09-15").get("rev")?.eur).toBe(1000);
    expect(balancesAsOf(BALANCES, "2031-08-01").has("rev")).toBe(false);
  });
});

describe("computeNetWorth", () => {
  const base = { month: "2031-09-01", accounts: ACCOUNTS, balances: BALANCES, items: [] };

  it("cash, card sign, investments and net", () => {
    const r = computeNetWorth(base);
    expect(r).toMatchObject({ month: "2031-09-01", cash: 10000.25, cards: 1234.56, liabilities: 1234.56, investments: 50000, net: 58765.69, estimated: false });
    expect(r.detail.lines.map((l) => l.accountId)).toEqual(["rev", "amex", "t212", "biz"]);
  });

  it("a missing or stale balance is listed and marks the figure estimated, never guessed", () => {
    const r = computeNetWorth({ ...base, month: "2031-11-01" });
    // rev's latest is 2031-10-10 (51 days before 30.11 → stale); amex 20.09 stale too
    expect(r.detail.lines.find((l) => l.accountId === "rev")).toMatchObject({ eur: 9999, state: "stale" });
    expect(r.estimated).toBe(true);
    const early = computeNetWorth({ ...base, month: "2031-07-01" });
    expect(early.detail.lines.every((l) => l.state === "missing")).toBe(true);
    expect(early.cash).toBe(0);
  });

  it("items count from their as-of: assets add, a liability subtracts", () => {
    const items = [
      { id: "car", kind: "CAR" as const, name: "Example", eur: 20000, asOf: "2031-09-01" },
      { id: "loan", kind: "LIABILITY" as const, name: "Loan", eur: 5000, asOf: "2031-09-15" },
      { id: "later", kind: "ASSET" as const, name: "Later", eur: 999, asOf: "2031-10-05" },
    ];
    const r = computeNetWorth({ ...base, items });
    expect(r.assets).toBe(20000);
    expect(r.liabilities).toBe(Math.round((1234.56 + 5000) * 100) / 100);
    expect(r.detail.items.map((i) => i.id)).toEqual(["car", "loan"]);
  });
});

describe("CSV", () => {
  it("writes one line per month under a header", () => {
    const rows = netWorthCsvRows([
      { month: "2031-09-01", cash: 100, cards: 10, investments: 0, assets: 0, liabilities: 10, net: 90, estimated: true },
    ]);
    const csv = toCsv(rows);
    const line = csv.split("\r\n")[1];
    expect(line).toBe("2031-09,100,10,0,0,10,90,yes");
    expect(csv.split("\r\n")[0]).toMatch(/^Month,Cash/);
  });
  it("quotes delimiters and defuses formula-looking text", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
  });
});
