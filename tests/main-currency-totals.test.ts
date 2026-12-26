/**
 * Totals, stored plan amounts and write paths with a main currency other than EUR. Prisma is faked; rates come from the
 * static table; all figures are made up.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => {
  const model = () => ({
    create: vi.fn(), count: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(),
  });
  return { user: model(), category: model(), transaction: model(), goal: model(), netWorthSnapshot: model(), fxRate: model() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ requireUserId: vi.fn(async () => "u1"), getSession: vi.fn() }));

import * as categories from "@/app/api/categories/[id]/route";
import * as goalId from "@/app/api/goals/[id]/route";
import { RATES_TO_EUR, setMainCurrency, storedInMain } from "@/lib/currency";
import { getBudgetStatus } from "@/lib/finance";
import { ensureFxRates } from "@/lib/fx";
import { listSnapshots } from "@/lib/net-worth-data";
import { monthTotals } from "@/lib/txn-totals";
import { findUnusual, type UnusualRow } from "@/lib/unusual";

const inGbp = (eur: number) => eur / RATES_TO_EUR.GBP;
const patch = (body: unknown) =>
  new NextRequest("http://x/api", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const p = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  db.user.findFirst.mockResolvedValue({ mainCurrency: "GBP" });
  db.fxRate.findMany.mockResolvedValue([]);
  db.category.updateMany.mockResolvedValue({ count: 1 });
  db.goal.updateMany.mockResolvedValue({ count: 1 });
  setMainCurrency("GBP");
});
afterAll(() => setMainCurrency("EUR"));

describe("loading the setting", () => {
  it("is read again on every call, so a change shows at once", async () => {
    await ensureFxRates();
    expect(storedInMain(10, "GBP")).toBe(10);
    db.user.findFirst.mockResolvedValue({ mainCurrency: "EUR" });
    await ensureFxRates();
    expect(storedInMain(10, "EUR")).toBe(10);
  });
});

describe("totals in a main currency other than EUR", () => {
  it("converts every row and budget before adding, never 1:1", async () => {
    db.category.findMany.mockResolvedValue([
      { id: "c1", name: "Food", color: "#000", group: "NEEDS", monthlyBudget: "100", budgetCurrency: "EUR", isArchived: false, excludeFromTotals: false },
    ]);
    db.transaction.findMany.mockResolvedValue([
      { amount: "10", currency: "GBP", categoryId: "c1", type: "EXPENSE", splits: [] },
      { amount: "10", currency: "EUR", categoryId: "c1", type: "EXPENSE", splits: [] },
      { amount: "10", currency: "USD", categoryId: "c1", type: "EXPENSE", splits: [] },
    ]);
    const [food] = await getBudgetStatus("u1", new Date("2031-03-15T00:00:00Z"));
    expect(food.spent).toBeCloseTo(10 + inGbp(10) + inGbp(10 * RATES_TO_EUR.USD), 8);
    expect(food.budget).toBe(Math.round(inGbp(100) * 100) / 100);
  });

  it("marks a month as converted when a row is not in the main currency", () => {
    const row = { inMonth: true, type: "EXPENSE" as const, parts: [{ eur: 5, categoryGroup: "NEEDS", excluded: false }] };
    expect(monthTotals([{ ...row, currency: "GBP" }]).mixed).toBe(false);
    expect(monthTotals([{ ...row, currency: "EUR" }]).mixed).toBe(true);
  });

  it("scales the fixed EUR limits of the unusual-spending check", () => {
    const rows: UnusualRow[] = [{ id: "t1", month: "2031-03", date: "2031-03-02", categoryId: null, eur: 1000, merchant: "Example", merchantKey: "example" }];
    expect(findUnusual(rows, "2031-03").length).toBeGreaterThan(0);
    expect(findUnusual(rows, "2031-03", 12, 100)).toEqual([]);
  });

  it("shows a stored net worth month in the main currency", async () => {
    db.netWorthSnapshot.findMany.mockResolvedValue([
      { month: new Date("2031-02-01T00:00:00Z"), cash: "100", cards: "0", investments: "0", assets: "0", liabilities: "0", net: "100", estimated: false, updatedAt: new Date(), currency: "EUR" },
    ]);
    const [feb] = await listSnapshots("u1");
    expect(feb.net).toBe(Math.round(inGbp(100) * 100) / 100);
  });
});

describe("stored amounts keep the currency they were typed in", () => {
  const category = { id: "c1", name: "Food", monthlyBudget: "100", budgetCurrency: "EUR" };
  const goal = {
    id: "g1", name: "Trip", source: "MANUAL", target: "100", manualAmount: "40", currency: "EUR",
    targetDate: null, accountId: null, note: null, archived: false, sortOrder: 0,
  };

  it("a budget saved unchanged is not rewritten; a new one is stored in the main currency", async () => {
    db.category.findFirst.mockResolvedValue(category);
    await categories.PATCH(patch({ monthlyBudget: storedInMain(100, "EUR"), color: "#111111" }), p("c1"));
    expect(db.category.updateMany.mock.calls[0][0].data).toEqual({ color: "#111111" });
    await categories.PATCH(patch({ monthlyBudget: 90 }), p("c1"));
    expect(db.category.updateMany.mock.calls[1][0].data).toEqual({ monthlyBudget: 90, budgetCurrency: "GBP" });
  });

  it("renaming a goal leaves its amounts alone; editing one stores both in the main currency", async () => {
    db.goal.findFirst.mockResolvedValue(goal);
    await goalId.PATCH(patch({ name: "Holiday" }), p("g1"));
    const renamed = db.goal.updateMany.mock.calls[0][0].data;
    expect(renamed.target).toBeUndefined();
    expect(renamed.currency).toBeUndefined();
    await goalId.PATCH(patch({ manualAmount: 50 }), p("g1"));
    expect(db.goal.updateMany.mock.calls[1][0].data).toMatchObject({ target: storedInMain(100, "EUR"), manualAmount: 50, currency: "GBP" });
  });
});
