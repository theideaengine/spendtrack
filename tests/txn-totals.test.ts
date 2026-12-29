/**
 * The Transactions page total must equal the dashboard for the same month.
 * The page used to convert in the browser with the static rate table while the dashboard uses the
 * loaded ECB fixing; a GBP row was worth two different euro amounts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn(), count: vi.fn() },
  category: { findMany: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  account: { findMany: vi.fn(), findFirst: vi.fn() },
  fxRate: { findMany: vi.fn() },
  $queryRaw: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { getDashboard } from "@/lib/finance";
import { RATES_TO_EUR, setDailyRates, toEur } from "@/lib/currency";
import { ensureFxRates } from "@/lib/fx";
import { monthTotals, type TxnPart, type TotalsRow } from "@/lib/txn-totals";

const CATS = [
  { id: "c-groc", name: "Groceries", color: "#111", group: "NEEDS", monthlyBudget: null, excludeFromTotals: false, isArchived: false, sortOrder: 0 },
  { id: "c-dine", name: "Dining", color: "#222", group: "WANTS", monthlyBudget: null, excludeFromTotals: false, isArchived: false, sortOrder: 1 },
  { id: "c-sal", name: "Salary", color: "#333", group: "INCOME", monthlyBudget: null, excludeFromTotals: false, isArchived: false, sortOrder: 2 },
  { id: "c-xfer", name: "Transfers", color: "#444", group: "SAVINGS", monthlyBudget: null, excludeFromTotals: true, isArchived: false, sortOrder: 3 },
];
const catById = new Map(CATS.map((c) => [c.id, c]));

const REF = new Date(Date.UTC(2031, 6, 15));
const raw = (o: Record<string, unknown>) => ({
  id: "t" + Math.random().toString(36).slice(2, 8),
  amount: 0, currency: "EUR", type: "EXPENSE", date: new Date(Date.UTC(2031, 6, 10)), accrualDate: null,
  categoryId: null, accountId: null, splits: [], ...o,
});

/** What the Transactions page does per row: split → parts, each converted with the server's toEur. */
function pageRow(t: ReturnType<typeof raw>): TotalsRow {
  const splits = t.splits as { amount: number; categoryId: string | null }[];
  const src = splits.length > 0 ? splits : [{ amount: t.amount as number, categoryId: t.categoryId as string | null }];
  const parts: TxnPart[] = src.map((p) => {
    const c = p.categoryId ? catById.get(p.categoryId) : undefined;
    return { eur: toEur(p.amount, t.currency as string), categoryGroup: c?.group ?? null, excluded: c?.excludeFromTotals ?? false };
  });
  return { inMonth: true, type: t.type as "EXPENSE" | "INCOME", currency: t.currency as string, parts };
}

// ECB GBP fixing: 0.8345 pounds per euro. The static table says 0.8583, a 2.9 % difference.
const ECB_GBP = [{ currency: "GBP", date: new Date("2031-07-09T00:00:00Z"), perEur: "0.8345" }];

beforeEach(() => {
  vi.clearAllMocks();
  db.fxRate.findMany.mockResolvedValue(ECB_GBP);
  db.category.findMany.mockImplementation((args: { where?: Record<string, unknown> }) => {
    const w = args?.where ?? {};
    if (w.excludeFromTotals === true) return Promise.resolve(CATS.filter((c) => c.excludeFromTotals));
    if (w.excludeFromTotals === false) return Promise.resolve(CATS.filter((c) => !c.excludeFromTotals));
    return Promise.resolve(CATS);
  });
  db.account.findMany.mockResolvedValue([]);
  db.account.findFirst.mockResolvedValue(null);
  db.recurringRule.findMany.mockResolvedValue([]);
  db.transaction.count.mockResolvedValue(0);
  db.$queryRaw.mockResolvedValue([]);
});
afterEach(() => setDailyRates([]));

describe("Transactions page totals = dashboard for the same month", () => {
  it("pins a GBP row to the same EUR value on both paths: £1,000 on both paths (ECB rate vs static)", async () => {
    const rows = [raw({ amount: 1000, currency: "GBP", categoryId: "c-dine" })];
    db.transaction.findMany.mockResolvedValue(rows);
    await ensureFxRates(true);

    const dash = await getDashboard("u1", REF, "all");
    const page = monthTotals(rows.map(pageRow));

    expect(dash.spent).toBeCloseTo(1198.32, 2);
    expect(page.expense).toBeCloseTo(1198.32, 2);
    expect(page.expense).toBeCloseTo(dash.spent, 9);
    // the browser's old figure (static table) was different
    expect(1000 * RATES_TO_EUR.GBP).toBeCloseTo(1197.06, 2);
    expect(page.mixed).toBe(true);
  });

  it("refund, pay clawback, transfer, uncategorised, split and foreign rows all agree with the dashboard", async () => {
    const rows = [
      raw({ amount: 300, categoryId: "c-groc" }),
      raw({ amount: 120.5, currency: "GBP", categoryId: "c-dine" }),
      raw({ amount: 40, currency: "GBP", type: "INCOME", categoryId: "c-groc" }), // refund nets spend
      raw({ amount: 5000, type: "INCOME", categoryId: "c-sal" }),
      raw({ amount: 700, categoryId: "c-sal" }), // pay handed back: less income
      raw({ amount: 33000, categoryId: "c-xfer" }), // transfer: excluded
      raw({ amount: 75 }), // uncategorised spend
      raw({ amount: 900, type: "INCOME" }), // uncategorised income
      raw({ amount: 200, currency: "GBP", categoryId: "c-groc", splits: [{ amount: 150, categoryId: "c-groc" }, { amount: 50, categoryId: "c-xfer" }] }),
    ];
    db.transaction.findMany.mockResolvedValue(rows);
    await ensureFxRates(true);

    const dash = await getDashboard("u1", REF, "all");
    const page = monthTotals(rows.map(pageRow));

    expect(page.expense).toBeCloseTo(dash.spent, 6);
    expect(page.income).toBeCloseTo(dash.income, 6);
    // hand check: spend = 300 + 120.5/0.8345 - 40/0.8345 + 75 + 150/0.8345 ; income = 5000 - 700 + 900
    const hand = 300 + (120.5 - 40 + 150) / 0.8345 + 75;
    expect(page.expense).toBeCloseTo(hand, 6);
    expect(page.income).toBeCloseTo(5200, 6);
    expect(page.excludedCount).toBe(1);
  });

  it("rows outside the viewed month stay out and are counted", () => {
    const r = pageRow(raw({ amount: 10, categoryId: "c-groc" }));
    const t = monthTotals([r, { ...r, inMonth: false }]);
    expect(t.expense).toBe(10);
    expect(t.outsideMonth).toBe(1);
    expect(t.count).toBe(2);
  });
});
