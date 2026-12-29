/** The income page, the capital a pension leaves to find and the demo holiday. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn() },
  category: { findMany: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  account: { findMany: vi.fn() },
  user: { findFirst: vi.fn() },
  fxRate: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { getIncomeOverview } from "@/lib/finance";
import { capitalNeeded } from "@/lib/pension";
import { buildDemo } from "@/lib/demo-data";
import { allCostsEur, plannedEur } from "@/lib/holidays";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [db.transaction, db.category, db.recurringRule, db.account, db.fxRate]) m.findMany.mockResolvedValue([]);
  db.user.findFirst.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe("income", () => {
  const rule = (over: Record<string, unknown>) => ({ id: "r", merchant: "m", amount: 100, currency: "EUR", type: "INCOME", cadence: "WEEKLY", nextDate: day("2027-01-01"), endDate: null, accountId: null, account: null, ...over });
  const run = async (now: string, rules: unknown[]) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${now}T10:00:00Z`));
    db.recurringRule.findMany.mockImplementation((args: { where: { type: string } }) => Promise.resolve(args.where.type === "INCOME" ? rules : []));
    return getIncomeOverview("u", new Date(), "all");
  };

  it("counts the real weekly pay days: 53 Fridays in 2027", async () => {
    const o = await run("2027-01-01", [rule({})]);
    expect(o.streams[0].remainingPayments).toBe(53);
    expect(o.streams[0].remainingTotal).toBe(5300);
  });

  it("knows the monthly income in December, whatever the cadence, but not from a contract that ends", async () => {
    const o = await run("2031-12-29", [
      rule({ id: "m", amount: 3000, cadence: "MONTHLY", nextDate: day("2031-12-27") }),
      rule({ id: "q", amount: 300, cadence: "QUARTERLY", nextDate: day("2032-01-15") }),
      rule({ id: "w", amount: 120, cadence: "WEEKLY", nextDate: day("2032-01-02") }),
      rule({ id: "end", amount: 999, cadence: "MONTHLY", nextDate: day("2032-01-10"), endDate: day("2032-01-31") }),
    ]);
    expect(o.monthlyIncome).toBeCloseTo(3000 + 100 + 520, 6);
  });
});

describe("capital needed", () => {
  it("does not pay the early years with a later surplus", () => {
    const rich = [{ id: "a", country: "X", provider: "p", monthlyAmount: 3000, currency: "EUR", upliftPct: null, pensionAge: 70 }];
    expect(capitalNeeded(60, 2000, 0, 90, rich, (n) => n)).toBe(9 * 24_000);
  });
});

describe("demo holiday", () => {
  it("shows the same total as its cost lines when everything is paid", () => {
    const d = buildDemo(day("2031-12-19"));
    const trip = d.extras.trips.find((t) => t.kind === "HOLIDAY" && t.status === "DONE")!;
    const costs = trip.costs.map((c) => ({ ...c, currency: "EUR" }));
    const month = trip.startDate.slice(0, 7);
    const charges = d.transactions.filter((t) => t.tag === "holiday" && t.date.startsWith(month)).map((t) => ({ amount: t.amount, currency: "EUR", type: t.type }));
    expect(allCostsEur(costs, charges)).toBe(plannedEur(costs));
  });
});
