/** The business view, the usual month, rows against the headline, months that are over and where budgets apply. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn() },
  category: { findMany: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  account: { findMany: vi.fn() },
  user: { findFirst: vi.fn() },
  fxRate: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { getBusinessOverview } from "@/lib/finance";
import { inEveryLanguage } from "@/lib/language";
import { overUsual, compareWithUsual } from "@/lib/overview";
import { budgetsApply } from "@/lib/scope";
import { fullMonths, roundToTotal } from "@/lib/utils";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [db.transaction, db.category, db.recurringRule, db.account, db.fxRate]) m.findMany.mockResolvedValue([]);
  db.user.findFirst.mockResolvedValue(null);
});

describe("business view: transfers", () => {
  const move = (type: string, amount: number) => ({ type, amount, currency: "EUR", date: day("2031-03-05"), accrualDate: null, categoryId: "c-t", accountId: "a", merchant: "move", splits: [] });
  it.each(inEveryLanguage("Transfers"))("knows the category called %s, and shows the net", async (name) => {
    db.category.findMany.mockResolvedValue([{ id: "c-t", name, color: "#000", group: "SAVINGS", excludeFromTotals: true }]);
    db.account.findMany.mockResolvedValue([{ id: "a", name: "Biz", company: "X", currency: "EUR", color: "#000" }]);
    db.transaction.findMany.mockResolvedValue([move("INCOME", 1000), move("EXPENSE", 1500)]);
    const o = await getBusinessOverview("u", "X", day("2031-12-01"));
    expect(o.transfersYtd).toBe(-500);
    expect(o.setAside).toEqual([]);
  });
});

describe("usual month", () => {
  it("compares both sides up to the same day, so a row dated later does not count", () => {
    const rows = [...["2031-09", "2031-10", "2031-11", "2031-12"].map((month) => ({ month, day: 5, eur: 100 })), { month: "2031-12", day: 28, eur: 500 }];
    expect(overUsual(compareWithUsual({ rows, month: "2031-12", day: 10 }))).toBe(0);
    expect(overUsual({ spent: 5, usual: null })).toBeNull();
  });
});

describe("rows that add up to the headline", () => {
  it("rounds so that the sum is the rounded total", () => {
    const rows = [980, 220.48, 191.11, 147.35, 130.51, 62.13, 50.33, 70.73];
    const out = roundToTotal(rows, 1853);
    expect(out.reduce((s, v) => s + v, 0)).toBe(1853);
    out.forEach((v, i) => expect(Math.abs(v - rows[i])).toBeLessThan(1));
    expect(roundToTotal([10.4, -2.6], 8)).toEqual([11, -3]);
  });
});

describe("months that are over", () => {
  it("leaves the running month out", () => {
    const now = day("2026-12-29");
    expect(fullMonths(day("2025-12-01"), 13, now)).toBe(12);
    expect(fullMonths(day("2025-01-01"), 12, now)).toBe(12);
    expect(fullMonths(day("2026-12-01"), 1, now)).toBe(0);
  });
});

describe("where budgets apply", () => {
  it("is the private tab, or everything when there is no business", () => {
    expect(budgetsApply("personal", ["X"])).toBe(true);
    expect(budgetsApply("all", [])).toBe(true);
    expect(budgetsApply("all", ["X"])).toBe(false);
    expect(budgetsApply("company:X", ["X"])).toBe(false);
  });
});
