/**
 * The aggregation engine, driven over a mocked Prisma.
 *
 * The fixture is small but deliberately contains the three shapes that have
 * each cost real money in this app's history:
 *
 *   - a REFUND (INCOME sitting in a spend category), which must subtract from
 *     that category rather than count as income,
 *   - a TRANSFER (a category flagged excludeFromTotals), which must not appear
 *     in spend, income or budgets at all — untagged, one month of Trading 212
 *     read as ~an amount of spending,
 *   - a BUSINESS account row, which must drop out under the Private scope while
 *     account-less manual rows stay in.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn(), count: vi.fn() },
  category: { findMany: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  account: { findMany: vi.fn(), findFirst: vi.fn() },
  fxRate: { findMany: vi.fn() },
  $queryRaw: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import {
  businessAccountIds,
  defaultDashboardMonth,
  getBudgetStatus,
  getBusinessOverview,
  getDashboard,
  getIncomeOverview,
  getMonthCoverage,
  getMonthlyTrend,
  getTopMerchants,
  getYearSummary,
  latestTxnMonth,
  periodWhere,
  scopeAccountFilter,
} from "@/lib/finance";

const USER = "user-1";
const REF = new Date(Date.UTC(2026, 6, 15)); // July 2026

const CATEGORIES = [
  { id: "c-groceries", name: "Groceries", color: "#5E6B4F", group: "NEEDS", monthlyBudget: 400, excludeFromTotals: false, isArchived: false, sortOrder: 0 },
  { id: "c-dining", name: "Dining", color: "#BF5A36", group: "WANTS", monthlyBudget: 200, excludeFromTotals: false, isArchived: false, sortOrder: 1 },
  { id: "c-salary", name: "Salary", color: "#2F6E8F", group: "INCOME", monthlyBudget: null, excludeFromTotals: false, isArchived: false, sortOrder: 2 },
  { id: "c-transfers", name: "Transfers", color: "#B8AD99", group: "SAVINGS", monthlyBudget: null, excludeFromTotals: true, isArchived: false, sortOrder: 3 },
];

const ACCOUNTS = [
  { id: "a-private", name: "Everyday account", company: null, currency: "EUR", type: "BANK", color: "#111111" },
  { id: "a-studio", name: "Business account 2", company: "Studio One", currency: "EUR", type: "BANK", color: "#222222" },
  { id: "a-shop", name: "Business account", company: "Studio Two", currency: "EUR", type: "BANK", color: "#333333" },
];

const txn = (o: Partial<Record<string, unknown>>) => ({
  id: "t" + Math.random().toString(36).slice(2, 8),
  amount: 0,
  currency: "EUR",
  type: "EXPENSE",
  date: new Date(Date.UTC(2026, 6, 10)),
  accrualDate: null,
  categoryId: null,
  accountId: "a-private",
  merchant: "Corner Store",
  note: null,
  reviewed: true,
  createdAt: new Date(Date.UTC(2026, 6, 10)),
  category: null,
  account: { name: "Everyday account" },
  ...o,
});

const TXNS = [
  txn({ amount: 300, categoryId: "c-groceries", merchant: "Corner Store" }),
  txn({ amount: 150, categoryId: "c-dining", merchant: "Pizza Place" }),
  // A refund: money IN, but sitting in a spend category.
  txn({ amount: 50, type: "INCOME", categoryId: "c-groceries", merchant: "Corner Store refund" }),
  // Real income.
  txn({ amount: 8000, type: "INCOME", categoryId: "c-salary", merchant: "Client" }),
  // A transfer — excluded from every total.
  txn({ amount: 33000, categoryId: "c-transfers", merchant: "Trading 212 deposit" }),
  // Business spend, and a manual row with no account at all.
  txn({ amount: 500, categoryId: "c-dining", accountId: "a-studio", merchant: "Client dinner" }),
  txn({ amount: 20, categoryId: "c-groceries", accountId: null, merchant: "Cash top-up" }),
];

beforeEach(() => {
  vi.clearAllMocks();
  db.fxRate.findMany.mockResolvedValue([]);
  db.transaction.findMany.mockResolvedValue(TXNS);
  db.transaction.count.mockResolvedValue(2);
  db.category.findMany.mockImplementation((args: { where?: Record<string, unknown> }) => {
    const w = args?.where ?? {};
    if (w.excludeFromTotals === true) {
      return Promise.resolve(CATEGORIES.filter((c) => c.excludeFromTotals));
    }
    if (w.excludeFromTotals === false) {
      return Promise.resolve(CATEGORIES.filter((c) => !c.excludeFromTotals));
    }
    return Promise.resolve(CATEGORIES);
  });
  db.account.findMany.mockImplementation((args: { where?: Record<string, unknown> }) => {
    if (args?.where?.company) return Promise.resolve(ACCOUNTS.filter((a) => a.company));
    return Promise.resolve(ACCOUNTS);
  });
  db.account.findFirst.mockResolvedValue(ACCOUNTS[0]);
  db.recurringRule.findMany.mockResolvedValue([
    {
      id: "r-rent", merchant: "Rent", amount: 1400, currency: "EUR", type: "EXPENSE",
      cadence: "MONTHLY", nextDate: new Date(Date.UTC(2026, 7, 1)), endDate: null,
      active: true, categoryId: "c-groceries", accountId: "a-private",
      category: CATEGORIES[0], account: ACCOUNTS[0],
    },
    {
      id: "r-client", merchant: "Client", amount: 3200, currency: "EUR", type: "INCOME",
      cadence: "MONTHLY", nextDate: new Date(Date.UTC(2026, 7, 28)),
      endDate: new Date(Date.UTC(2026, 11, 31)),
      active: true, categoryId: "c-salary", accountId: "a-studio",
      category: CATEGORIES[2], account: ACCOUNTS[1],
    },
  ]);
  db.$queryRaw.mockResolvedValue([
    { m: new Date(Date.UTC(2026, 6, 1)), n: BigInt(40) },
    { m: new Date(Date.UTC(2026, 5, 1)), n: BigInt(35) },
  ]);
});

describe("periodWhere", () => {
  it("matches on the accrual date when there is one, else the charge date", () => {
    const start = new Date(Date.UTC(2026, 9, 1));
    const end = new Date(Date.UTC(2026, 10, 1));
    expect(periodWhere(start, end)).toEqual({
      AND: [
        {
          OR: [
            { accrualDate: null, date: { gte: start, lt: end } },
            { accrualDate: { gte: start, lt: end } },
          ],
        },
      ],
    });
  });

  it("wraps in AND, never a bare OR — a bare OR collides with the scope filter", () => {
    const w = periodWhere(new Date(), new Date());
    expect(Object.keys(w)).toEqual(["AND"]);
  });
});

describe("scopeAccountFilter", () => {
  it("is unfiltered for the combined view", async () => {
    expect(await scopeAccountFilter(USER, "all")).toEqual({});
  });

  it("keeps account-less manual rows in the Private scope", async () => {
    const w = await scopeAccountFilter(USER, "personal");
    // NOT IN drops NULLs in SQL, so the null branch must be explicit.
    expect(w).toEqual({
      OR: [{ accountId: null }, { accountId: { notIn: ["a-studio", "a-shop"] } }],
    });
  });

  it("selects each business entity separately", async () => {
    expect(await scopeAccountFilter(USER, "business")).toEqual({
      accountId: { in: ["a-studio", "a-shop"] },
    });
    expect(await scopeAccountFilter(USER, "company:Studio One")).toEqual({
      accountId: { in: ["a-studio"] },
    });
    expect(await scopeAccountFilter(USER, "company:Studio Two")).toEqual({
      accountId: { in: ["a-shop"] },
    });
  });

  it("lists the business account ids", async () => {
    expect(await businessAccountIds(USER)).toEqual(["a-studio", "a-shop"]);
  });
});

describe("getBudgetStatus", () => {
  it("nets a refund against its own category instead of counting it as income", async () => {
    const rows = await getBudgetStatus(USER, REF);
    const groceries = rows.find((r) => r.id === "c-groceries")!;
    // 300 + 20 spent, 50 refunded.
    expect(groceries.spent).toBe(270);
  });

  it("never returns a category flagged out of totals", async () => {
    db.category.findMany.mockResolvedValue(CATEGORIES.filter((c) => !c.excludeFromTotals));
    const rows = await getBudgetStatus(USER, REF);
    expect(rows.map((r) => r.id)).not.toContain("c-transfers");
  });

  it("computes the budget ratio, and leaves it null with no budget", async () => {
    const rows = await getBudgetStatus(USER, REF);
    expect(rows.find((r) => r.id === "c-groceries")!.pct).toBeCloseTo(270 / 400, 6);
    expect(rows.find((r) => r.id === "c-salary")!.pct).toBeNull();
  });

  it("keeps uncategorised spend out of every budget row but in its own un-capped slice", async () => {
    db.transaction.findMany.mockResolvedValue([txn({ amount: 99, categoryId: null })]);
    const rows = await getBudgetStatus(USER, REF);
    // No real category absorbs it …
    expect(rows.filter((r) => r.id !== "__uncat__").every((r) => r.spent === 0)).toBe(true);
    // … but it is spend, so "Spent this month" must still see it (it used to vanish).
    const uncat = rows.find((r) => r.id === "__uncat__")!;
    expect(uncat.spent).toBe(99);
    expect(uncat.budget).toBeNull();
    expect(["NEEDS", "WANTS", "SAVINGS", "INCOME"]).not.toContain(uncat.group); // never an editable row
  });
});

describe("getDashboard", () => {
  it("excludes transfers from both spend and income", async () => {
    const d = await getDashboard(USER, REF);
    expect(d.spent).toBeLessThan(33000);
    expect(d.income).toBe(8000);
  });

  it("nets the refund out of spend", async () => {
    const d = await getDashboard(USER, REF);
    // 300 + 150 + 500 + 20 − 50
    expect(d.spent).toBe(920);
  });

  it("carries the to-review count through", async () => {
    expect((await getDashboard(USER, REF)).toReviewCount).toBe(2);
  });

  it("returns the pace series and recent rows", async () => {
    const d = await getDashboard(USER, REF);
    expect(Array.isArray(d.pace)).toBe(true);
    expect(d.recent.length).toBeGreaterThan(0);
    expect(d.upcoming.length).toBeGreaterThan(0);
  });

  it("scopes to business accounts when asked", async () => {
    await getDashboard(USER, REF, "company:Studio One");
    const where = db.transaction.findMany.mock.calls[0][0].where;
    expect(where.accountId).toEqual({ in: ["a-studio"] });
  });
});

describe("getYearSummary", () => {
  it("summarises the year with mean and median per month", async () => {
    const y = await getYearSummary(USER, REF);
    expect(y.year).toBe(2026);
    expect(y.total).toBeGreaterThan(0);
    expect(y.income).toBe(8000);
    expect(y.net).toBe(y.income - y.total);
    expect(y.avgPerMonth).toBeGreaterThan(0);
    expect(y.typicalPerMonth).toBeGreaterThan(0);
  });

  it("ranks categories by spend, transfers excluded", async () => {
    const y = await getYearSummary(USER, REF);
    expect(y.categories.map((c) => c.name)).not.toContain("Transfers");
  });

  it("names the tax and business-travel money inside the total, and the months the mean divides by", async () => {
    const y = await getYearSummary(USER, REF);
    const tax = y.categories.find((c) => c.name === "Tax")?.total ?? 0;
    const travel = y.categories.find((c) => c.name === "Business travel")?.total ?? 0;
    expect(y.taxTotal).toBeCloseTo(tax, 2);
    expect(y.businessTravelTotal).toBeCloseTo(travel, 2);
    expect(y.taxTotal + y.businessTravelTotal).toBeLessThanOrEqual(y.total + 1e-6);
    expect(y.elapsedMonths).toBeGreaterThanOrEqual(1);
  });

  it("lists the excluded money separately — out, in and net — without touching the total", async () => {
    const y = await getYearSummary(USER, REF);
    const transfers = y.excluded.find((c) => c.name === "Transfers");
    expect(transfers).toBeDefined();
    expect(transfers!.out).toBe(33000);
    expect(transfers!.inflow).toBe(0);
    expect(transfers!.net).toBe(33000);
    // The excluded block is a separate list: nothing in it leaks into the spend total.
    const counted = y.categories.reduce((s, c) => s + c.total, 0);
    expect(y.total).toBeCloseTo(counted, 6);
  });
});

describe("getYearSummary — an incomplete viewed month", () => {
  // June complete (groceries 300, dining 100), July = the viewed month (groceries 700).
  const rows = () => [
    txn({ amount: 300, categoryId: "c-groceries", date: new Date(Date.UTC(2026, 5, 10)) }),
    txn({ amount: 100, categoryId: "c-dining", date: new Date(Date.UTC(2026, 5, 12)) }),
    txn({ amount: 700, categoryId: "c-groceries", date: new Date(Date.UTC(2026, 6, 5)) }),
  ];
  const incompleteCoverage = [
    // A whole statement missing in July: live in the two months before, nothing in July.
    { name: "Everyday account", total: BigInt(60), in_month: BigInt(0), in_prev1: BigInt(5), in_prev2: BigInt(5), last_date: new Date(Date.UTC(2026, 5, 28)), last_in_month: null, balance_in_month: null },
    { name: "Main bank", total: BigInt(300), in_month: BigInt(20), in_prev1: BigInt(20), in_prev2: BigInt(20), last_date: new Date(Date.UTC(2026, 6, 31)), last_in_month: new Date(Date.UTC(2026, 6, 31)), balance_in_month: null },
  ];

  it("keeps the month in the total but out of the figures divided by the months elapsed", async () => {
    db.transaction.findMany.mockResolvedValue(rows());
    db.$queryRaw.mockResolvedValue(incompleteCoverage);
    const y = await getYearSummary(USER, REF);
    expect(y.total).toBe(1100); // the July money was spent
    expect(y.countedTotal).toBe(400); // June only — the basis avgPerMonth uses
    expect(y.elapsedMonths).toBe(6); // Jan–Jun
    expect(y.avgPerMonth).toBeCloseTo(400 / 6, 6);
    const groceries = y.categories.find((c) => c.name === "Groceries")!;
    expect(groceries.total).toBe(1000);
    expect(groceries.counted).toBe(300);
    // The per-month figure the dashboard prints is counted / elapsed, never total / elapsed.
    expect(groceries.counted / y.elapsedMonths).toBeCloseTo(50, 6);
  });

  it("counts everything when the viewed month is complete", async () => {
    db.transaction.findMany.mockResolvedValue(rows());
    db.$queryRaw.mockResolvedValue([]);
    const y = await getYearSummary(USER, REF);
    expect(y.countedTotal).toBe(y.total);
    expect(y.elapsedMonths).toBe(7);
    expect(y.categories.every((c) => c.counted === c.total)).toBe(true);
  });
});

describe("FX table is loaded by the aggregates themselves", () => {
  // Until 2026-11-20 only money-data / tax pages awaited ensureFxRates(). The dashboard totals
  // converted GBP at the static 2026-09-17 rate or at the newest ECB fixing depending on which
  // request had loaded the table first — 0.8583 vs 0.8345 per EUR today, ~3 % on every GBP row.
  it("getDashboard loads the ECB table and converts a GBP row with it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 60 * 60_000); // past the 10-minute TTL of any earlier load
    try {
      db.fxRate.findMany.mockResolvedValue([
        { currency: "GBP", date: new Date(Date.UTC(2026, 6, 10)), perEur: "0.8345" }, // the day of the purchase
        { currency: "GBP", date: new Date(Date.UTC(2026, 10, 16)), perEur: "0.9" }, // the newest rate must not be used
      ]);
      db.transaction.findMany.mockResolvedValue([
        txn({ amount: 100, currency: "GBP", categoryId: "c-groceries" }),
      ]);
      const d = await getDashboard(USER, REF);
      expect(db.fxRate.findMany).toHaveBeenCalled();
      expect(d.spent).toBeCloseTo(100 / 0.8345, 4); // not 100 / 0.8583 and not 100 / 0.9
    } finally {
      vi.useRealTimers();
      const { setDailyRates } = await import("@/lib/currency");
      setDailyRates([]);
    }
  });
});

describe("month selection", () => {
  it("picks the newest month that has real activity", async () => {
    const m = await latestTxnMonth(USER);
    expect(m.toISOString().slice(0, 7)).toBe("2026-07");
  });

  it("skips a near-empty newest month with fewer than five rows", async () => {
    db.$queryRaw.mockResolvedValue([
      { m: new Date(Date.UTC(2026, 7, 1)), n: BigInt(1) },
      { m: new Date(Date.UTC(2026, 6, 1)), n: BigInt(40) },
    ]);
    expect((await latestTxnMonth(USER)).toISOString().slice(0, 7)).toBe("2026-07");
  });

  it("falls back to the newest month when nothing is meaningful", async () => {
    db.$queryRaw.mockResolvedValue([{ m: new Date(Date.UTC(2026, 7, 1)), n: BigInt(1) }]);
    expect((await latestTxnMonth(USER)).toISOString().slice(0, 7)).toBe("2026-08");
  });

  it("falls back to the current month with no data at all", async () => {
    db.$queryRaw.mockResolvedValue([]);
    await expect(latestTxnMonth(USER)).resolves.toBeInstanceOf(Date);
  });

  it("returns a usable default dashboard month and a coverage verdict", async () => {
    await expect(defaultDashboardMonth(USER)).resolves.toBeInstanceOf(Date);
    const cov = await getMonthCoverage(USER, REF);
    expect(typeof cov.complete).toBe("boolean");
  });
});

describe("trends and merchants", () => {
  it("returns a point per month in the window", async () => {
    const t = await getMonthlyTrend(USER, 6, "all", REF);
    expect(t).toHaveLength(6);
    expect(t[0]).toHaveProperty("label");
    expect(t[0]).toHaveProperty("income");
    expect(t[0]).toHaveProperty("expense");
  });

  it("ranks merchants by spend and leaves transfers out", async () => {
    const m = await getTopMerchants(USER, REF);
    expect(m.map((x) => x.name)).not.toContain("Trading 212 deposit");
    for (let i = 1; i < m.length; i++) {
      expect(m[i - 1].total).toBeGreaterThanOrEqual(m[i].total);
    }
  });
});

describe("getIncomeOverview", () => {
  it("projects the active income rules and honours their end dates", async () => {
    const o = await getIncomeOverview(USER, REF, "all");
    expect(o.streams.length).toBeGreaterThan(0);
    expect(o.byMonth.length).toBe(12);
    expect(o.projection).toBeDefined();
  });

  it("lists the recurring bills as fixed outgoings", async () => {
    const o = await getIncomeOverview(USER, REF, "all");
    expect(o.fixedOutgoings.some((f) => f.merchant === "Rent")).toBe(true);
    expect(o.fixedOutgoingsTotal).toBeGreaterThan(0);
  });

  it("does not forecast a rule that has already ended", async () => {
    db.recurringRule.findMany.mockResolvedValue([
      {
        id: "r-employer", merchant: "Employer", amount: 8000, currency: "EUR", type: "INCOME",
        cadence: "MONTHLY", nextDate: new Date(Date.UTC(2026, 6, 31)),
        endDate: new Date(Date.UTC(2026, 6, 31)),
        active: true, categoryId: "c-salary", accountId: "a-private",
        category: CATEGORIES[2], account: ACCOUNTS[0],
      },
    ]);
    const o = await getIncomeOverview(USER, new Date(Date.UTC(2026, 10, 15)), "all");
    const future = o.byMonth.filter((m) => m.projected > 0);
    expect(future).toHaveLength(0);
  });
});

describe("entity views", () => {
  it("builds the overview of one business", async () => {
    const b = await getBusinessOverview(USER, "Studio One", REF);
    expect(b.company).toBe("Studio One");
    expect(b).toHaveProperty("incomeYtd");
    expect(b).toHaveProperty("expenseYtd");
    expect(b).toHaveProperty("netYtd");
    expect(b.netYtd).toBe(b.incomeYtd - b.expenseYtd);
  });

  it("builds the overview of the second business", async () => {
    const b = await getBusinessOverview(USER, "Studio Two", REF);
    expect(b.accounts.every((a) => typeof a.name === "string")).toBe(true);
  });
});

// A split row is one reconciled bank row whose amount is spread across
// categories. Every grand total must stay put; only the per-category spread moves.
describe("split transactions", () => {
  // The 300 Corner Store row split 200 groceries + 100 dining. Parent keeps the largest part's category.
  const SPLIT_TXNS = TXNS.map((t, i) =>
    i === 0
      ? { ...t, splits: [{ amount: 200, categoryId: "c-groceries" }, { amount: 100, categoryId: "c-dining" }] }
      : t,
  );

  it("keeps the grand totals and moves the category spread (year summary)", async () => {
    const before = await getYearSummary(USER, REF);
    db.transaction.findMany.mockResolvedValue(SPLIT_TXNS);
    const after = await getYearSummary(USER, REF);
    expect(after.total).toBeCloseTo(before.total, 2);
    expect(after.income).toBeCloseTo(before.income, 2);
    const cat = (s: typeof before, n: string) => s.categories.find((c) => c.name === n)?.total ?? 0;
    expect(cat(after, "Groceries")).toBeCloseTo(cat(before, "Groceries") - 100, 2);
    expect(cat(after, "Dining")).toBeCloseTo(cat(before, "Dining") + 100, 2);
  });

  it("budgets see each part in its own category; the dashboard total is unchanged", async () => {
    const budBefore = await getBudgetStatus(USER, REF);
    const dashBefore = await getDashboard(USER, REF);
    db.transaction.findMany.mockResolvedValue(SPLIT_TXNS);
    const budAfter = await getBudgetStatus(USER, REF);
    const dashAfter = await getDashboard(USER, REF);
    const spent = (rows: typeof budBefore, id: string) => rows.find((r) => r.id === id)!.spent;
    expect(spent(budAfter, "c-groceries")).toBeCloseTo(spent(budBefore, "c-groceries") - 100, 2);
    expect(spent(budAfter, "c-dining")).toBeCloseTo(spent(budBefore, "c-dining") + 100, 2);
    expect(dashAfter.spent).toBeCloseTo(dashBefore.spent, 2);
    expect(dashAfter.income).toBeCloseTo(dashBefore.income, 2);
  });

  it("applies exclusion per part: a part moved to Transfers leaves the totals", async () => {
    const before = await getYearSummary(USER, REF);
    db.transaction.findMany.mockResolvedValue(
      TXNS.map((t, i) => (i === 0 ? { ...t, splits: [{ amount: 250, categoryId: "c-groceries" }, { amount: 50, categoryId: "c-transfers" }] } : t)),
    );
    const after = await getYearSummary(USER, REF);
    expect(after.total).toBeCloseTo(before.total - 50, 2);
  });

  it("counts a split charge once per merchant, and once per account on the business page", async () => {
    db.transaction.findMany.mockResolvedValue(SPLIT_TXNS);
    const top = await getTopMerchants(USER, REF);
    const cornerStore = top.find((m) => m.name.toLowerCase().includes("corner store"))!;
    expect(cornerStore.count).toBe(1);
    const before = await getBusinessOverview(USER, "Studio One", REF);
    db.transaction.findMany.mockResolvedValue(
      TXNS.map((t) => (t.accountId === "a-studio" ? { ...t, splits: [{ amount: 300, categoryId: "c-dining" }, { amount: 200, categoryId: "c-groceries" }] } : t)),
    );
    const after = await getBusinessOverview(USER, "Studio One", REF);
    const studio = (b: typeof before) => b.accounts.find((a) => a.id === "a-studio");
    expect(studio(after)?.txns).toBe(studio(before)?.txns);
    expect(after.expenseYtd).toBeCloseTo(before.expenseYtd, 2);
  });
});
