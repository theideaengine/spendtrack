/**
 * Accrual bucketing, end to end.
 *
 * The worked case: flights for September, charged in August with an `accrualDate` in September. It is September's
 * cost. Every aggregate filters by `periodWhere` (accrual first) — and until
 * 2031-09-03 then bucketed by the CHARGE date, so the row sat in August's bar and
 * fell off the chart when August left the window. One fixture, every aggregate.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn(), count: vi.fn() },
  category: { findMany: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  account: { findMany: vi.fn(), findFirst: vi.fn() },
  $queryRaw: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import {
  getDashboard,
  getIncomeOverview,
  getMonthlyTrend,
  getYearSummary,
  nextUnsettledOccurrence,
  periodDate,
  periodWhere,
  recurringHasStarted,
} from "@/lib/finance";

const USER = "user-1";
const AUG = new Date(Date.UTC(2031, 7, 15));
const SEP = new Date(Date.UTC(2031, 8, 15));

const CATS = [
  { id: "c-travel", name: "Business travel", color: "#5e7d2e", group: "NEEDS", monthlyBudget: null, excludeFromTotals: false, isArchived: false, sortOrder: 0 },
  { id: "c-salary", name: "Salary", color: "#5e6b4f", group: "INCOME", monthlyBudget: null, excludeFromTotals: false, isArchived: false, sortOrder: 1 },
];

const row = (o: Record<string, unknown>) => ({
  id: "t-" + Math.random().toString(36).slice(2, 8),
  currency: "EUR",
  type: "EXPENSE",
  categoryId: "c-travel",
  accountId: "a-amex",
  merchant: "eDreams",
  note: null,
  reviewed: true,
  createdAt: new Date(Date.UTC(2031, 7, 26)),
  category: null,
  account: { name: "Credit card DE", color: "#111111" },
  ...o,
});

// Charged 25 Aug, counts on 7 Sep.
const ACCRUED = row({ amount: 438.65, date: new Date(Date.UTC(2031, 7, 25)), accrualDate: new Date(Date.UTC(2031, 8, 7)) });
// Invoice paid 28 Aug for work accrued to September — the income mirror of the same rule.
const ACCRUED_INCOME = row({
  amount: 3000, type: "INCOME", categoryId: "c-salary", merchant: "Agency",
  date: new Date(Date.UTC(2031, 7, 28)), accrualDate: new Date(Date.UTC(2031, 8, 1)),
});

beforeEach(() => {
  vi.clearAllMocks();
  db.transaction.findMany.mockResolvedValue([ACCRUED, ACCRUED_INCOME]);
  db.transaction.count.mockResolvedValue(0);
  db.category.findMany.mockImplementation((args: { where?: Record<string, unknown> }) =>
    Promise.resolve(args?.where?.excludeFromTotals === true ? [] : CATS),
  );
  db.account.findMany.mockResolvedValue([]);
  db.recurringRule.findMany.mockResolvedValue([]);
  db.$queryRaw.mockResolvedValue([]);
});

describe("a row charged 25.08 and accrued 07.09", () => {
  it("counts on its accrual date", () => {
    expect(periodDate(ACCRUED as never).toISOString().slice(0, 10)).toBe("2031-09-07");
    expect(periodDate({ date: new Date(Date.UTC(2031, 7, 25)), accrualDate: null }).toISOString().slice(0, 10)).toBe("2031-08-25");
  });

  it("is asked for by accrual, in every aggregate's query", async () => {
    await getMonthlyTrend(USER, 3, "all", SEP);
    const where = db.transaction.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual(periodWhere(new Date(Date.UTC(2031, 6, 1)), new Date(Date.UTC(2031, 9, 1))).AND);
  });

  it("lands in September's trend bar, not August's", async () => {
    const trend = await getMonthlyTrend(USER, 3, "all", SEP);
    const by = Object.fromEntries(trend.map((t) => [t.monthRef, t]));
    expect(by["2031-09"].expense).toBe(439);
    expect(by["2031-09"].income).toBe(3000);
    expect(by["2031-08"]).toMatchObject({ expense: 0, income: 0 });
  });

  it("does not leak into a chart window that ends in August", async () => {
    const trend = await getMonthlyTrend(USER, 3, "all", AUG);
    expect(trend.map((t) => t.monthRef)).toEqual(["2031-06", "2031-07", "2031-08"]);
    expect(trend.every((t) => t.expense === 0 && t.income === 0)).toBe(true);
  });

  it("starts September's pace line on the 7th, not the 25th", async () => {
    const dash = await getDashboard(USER, SEP);
    expect(dash.spent).toBeCloseTo(438.65, 2);
    expect(dash.pace.find((p) => p.day === 6)!.actual).toBe(0);
    expect(dash.pace.find((p) => p.day === 7)!.actual).toBe(439);
  });

  it("is a September month in the year summary", async () => {
    const y = await getYearSummary(USER, SEP);
    expect(y.total).toBeCloseTo(438.65, 2);
    expect(y.months).toBe(1);
    // Nine months elapsed to September, one of them with spend.
    expect(y.avgPerMonth).toBeCloseTo(438.65 / 9, 6);
  });

  it("is September income in the income overview", async () => {
    const ov = await getIncomeOverview(USER, SEP);
    expect(ov.byMonth[8].actual).toBe(3000);
    expect(ov.byMonth[7].actual).toBe(0);
    expect(ov.totalYtd).toBe(3000);
  });
});

describe("nextUnsettledOccurrence — the Upcoming widget", () => {
  const TODAY = Date.UTC(2031, 8, 18);
  const rent = {
    nextDate: new Date(Date.UTC(2031, 7, 15)), cadence: "MONTHLY", amount: 1400,
    currency: "EUR", type: "EXPENSE", accountId: "a-wise",
  };
  const paid = (m: number, day: number, o: Record<string, unknown> = {}) => ({
    amount: 1400, currency: "EUR", type: "EXPENSE", date: new Date(Date.UTC(2031, m, day)), accountId: "a-wise", ...o,
  });

  it("skips every occurrence a bank row has settled and shows the next one", () => {
    const next = nextUnsettledOccurrence(rent, [paid(7, 15), paid(8, 14)], TODAY);
    expect(next.toISOString().slice(0, 10)).toBe("2031-10-15");
  });

  it("leaves a genuinely unpaid bill overdue", () => {
    const next = nextUnsettledOccurrence(rent, [paid(7, 15)], TODAY);
    expect(next.toISOString().slice(0, 10)).toBe("2031-09-15");
  });

  it("does not let one payment settle two occurrences", () => {
    // A single row 7 days after August and well short of September.
    const next = nextUnsettledOccurrence(rent, [paid(7, 22)], TODAY);
    expect(next.toISOString().slice(0, 10)).toBe("2031-09-15");
  });

  it("ignores another account, the wrong type, and an amount more than 10% off", () => {
    const rows = [
      paid(7, 15, { accountId: "a-other" }),
      paid(7, 15, { type: "INCOME" }),
      paid(7, 15, { amount: 1150 }),
    ];
    expect(nextUnsettledOccurrence(rent, rows, TODAY).toISOString().slice(0, 10)).toBe("2031-08-15");
  });

  it("lets an unlinked rule match a row on any account", () => {
    const next = nextUnsettledOccurrence({ ...rent, accountId: null }, [paid(7, 15, { accountId: "a-other" })], TODAY);
    expect(next.toISOString().slice(0, 10)).toBe("2031-09-15");
  });

  it("clamps the 31st to month length instead of skipping February", () => {
    const rule = { ...rent, nextDate: new Date(Date.UTC(2031, 0, 31)) };
    const rows = [paid(0, 31), paid(1, 28)];
    expect(nextUnsettledOccurrence(rule, rows, TODAY).toISOString().slice(0, 10)).toBe("2031-03-31");
  });

  it("never touches an occurrence that is still ahead", () => {
    const rule = { ...rent, nextDate: new Date(Date.UTC(2031, 9, 15)) };
    expect(nextUnsettledOccurrence(rule, [paid(9, 15)], TODAY).toISOString().slice(0, 10)).toBe("2031-10-15");
  });
});

describe("recurringHasStarted", () => {
  const today = new Date(Date.UTC(2031, 8, 18));
  it("counts a rule whose date has passed, and one due within its own cadence", () => {
    expect(recurringHasStarted(new Date(Date.UTC(2031, 8, 15)), "MONTHLY", today)).toBe(true);
    expect(recurringHasStarted(new Date(Date.UTC(2031, 9, 7)), "MONTHLY", today)).toBe(true);
    expect(recurringHasStarted(new Date(Date.UTC(2032, 2, 27)), "YEARLY", today)).toBe(true);
  });
  it("leaves out a replacement bill that has not begun", () => {
    expect(recurringHasStarted(new Date(Date.UTC(2032, 2, 1)), "MONTHLY", today)).toBe(false);
    expect(recurringHasStarted(new Date(Date.UTC(2032, 0, 5)), "QUARTERLY", today)).toBe(false);
  });
});
