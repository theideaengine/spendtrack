/** The server loaders with Prisma mocked: what /balances lists and which costs need a receipt. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  account: { findMany: vi.fn() },
  accountBalance: { findMany: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  transaction: { findMany: vi.fn() },
  tripCost: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/fx", () => ({ ensureFxRates: vi.fn(async () => {}) }));

import { getBalanceRows, getReceiptRows } from "../src/lib/money-data";

const d = (iso: string) => new Date(iso + "T00:00:00Z");
const ACCOUNTS = [
  { id: "acc-a", name: "Business account 2", institution: "Revolut", type: "BANK", company: "Studio One", currency: "EUR", earmark: null },
  { id: "acc-c", name: "Credit card DE", institution: "Amex", type: "CARD", company: null, currency: "EUR", earmark: null },
  { id: "acc-v", name: "Business account", institution: "Example Bank", type: "BANK", company: "Studio Two", currency: "EUR", earmark: "VAT reserve" },
];

beforeEach(() => {
  vi.clearAllMocks();
  db.account.findMany.mockResolvedValue(ACCOUNTS);
  db.recurringRule.findMany.mockResolvedValue([]);
  db.transaction.findMany.mockResolvedValue([]);
});

describe("getBalanceRows — what /balances lists", () => {
  it("only cash accounts: the query excludes archived and INVESTMENT", async () => {
    db.accountBalance.findMany.mockResolvedValue([]);
    await getBalanceRows("u1");
    expect(db.account.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", isArchived: false, type: { not: "INVESTMENT" } });
  });

  it("the newest balance per account, with its source, origin and how many are stored; none = all null", async () => {
    db.accountBalance.findMany.mockResolvedValue([
      // ordered newest first, as the query asks
      { id: "b2", accountId: "acc-a", asOf: d("2031-09-30"), balance: "60", currency: "EUR", source: "sep.md", origin: "STATEMENT" },
      { id: "b3", accountId: "acc-c", asOf: d("2031-09-20"), balance: "-2400", currency: "EUR", source: "manual", origin: "MANUAL" },
      { id: "b1", accountId: "acc-a", asOf: d("2031-08-31"), balance: "440", currency: "EUR", source: "aug.md", origin: "STATEMENT" },
    ]);
    const rows = await getBalanceRows("u1");
    expect(rows.map((r) => r.name)).toEqual(["Business account 2", "Credit card DE", "Business account"]);
    expect(rows[0]).toMatchObject({ balanceId: "b2", balance: 60, asOf: "2031-09-30", source: "sep.md", origin: "STATEMENT", eur: 60, stored: 2 });
    expect(rows[1]).toMatchObject({ balance: -2400, origin: "MANUAL", stored: 1 });
    expect(rows[2]).toMatchObject({ earmark: "VAT reserve", balanceId: null, balance: null, asOf: null, source: null, origin: null, eur: null, stored: 0 });
  });
});

describe("getReceiptRows — scope", () => {
  it("asks for expenses on business accounts outside excluded categories, and committed work trip lines", async () => {
    db.transaction.findMany.mockResolvedValue([]);
    db.tripCost.findMany.mockResolvedValue([]);
    await getReceiptRows("u1", d("2031-01-01"));
    const w = db.transaction.findMany.mock.calls[0][0].where;
    expect(w).toMatchObject({ userId: "u1", type: "EXPENSE", date: { gte: d("2031-01-01") } });
    expect(w).toMatchObject({ account: { company: { not: null } }, NOT: { category: { excludeFromTotals: true } } });
    const lw = db.tripCost.findMany.mock.calls[0][0].where;
    expect(lw).toMatchObject({ userId: "u1", status: { not: "PLANNED" }, amount: { gt: 0 }, trip: { kind: "WORK" } });
  });

  it("an attachment covers a row; a receipt reference wins over it; the reason follows the account", async () => {
    db.transaction.findMany.mockResolvedValue([
      { id: "t1", date: d("2031-09-10"), merchant: "Aegean", amount: "214.50", currency: "EUR", accountId: "acc-a", receiptRef: null,
        account: { name: "Business account 2", company: "Studio One" }, category: { name: "Business travel" }, _count: { attachments: 1 } },
      { id: "t2", date: d("2031-09-12"), merchant: "Udemy", amount: "19.99", currency: "EUR", accountId: "acc-v", receiptRef: null,
        account: { name: "Business account", company: "Studio Two" }, category: null, _count: { attachments: 0 } },
      { id: "t3", date: d("2031-09-13"), merchant: "Hotel", amount: "300", currency: "EUR", accountId: "acc-a", receiptRef: "2Expenses/9/hotel.pdf",
        account: { name: "Business account 2", company: "Studio One" }, category: null, _count: { attachments: 2 } },
    ]);
    db.tripCost.findMany.mockResolvedValue([]);
    const r = await getReceiptRows("u1");
    const by = Object.fromEntries(r.rows.map((x) => [x.id, x]));
    expect(by.t1).toMatchObject({ receipt: "1 attachment", attachments: 1, reason: "Studio One" });
    expect(by.t2).toMatchObject({ receipt: null, reason: "Studio Two" });
    expect(by.t3).toMatchObject({ receipt: "2Expenses/9/hotel.pdf", receiptRef: "2Expenses/9/hotel.pdf" });
    expect(r.totals).toMatchObject({ missing: 1, covered: 2 });
  });
});
