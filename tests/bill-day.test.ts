/** A bill keeps its day of the month: in the forecast, the upcoming list and after an edit. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({
  recurringRule: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
  transaction: { findMany: vi.fn(), count: vi.fn() },
  category: { findMany: vi.fn() },
  account: { findMany: vi.fn() },
  user: { findFirst: vi.fn() },
  fxRate: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ requireUserId: vi.fn(async () => "u1") }));

import { getDashboard, nextUnsettledOccurrence, occurrenceMonths } from "@/lib/finance";
import { ruleOccurrences, type ForecastRule } from "@/lib/forecast";
import { billDay } from "@/lib/utils";
import { POST } from "@/app/api/recurring/route";
import { PATCH } from "@/app/api/recurring/[id]/route";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const send = (method: string, body: unknown) => new NextRequest("http://localhost/api/recurring", { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const ctx = { params: Promise.resolve({ id: "rule1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [db.recurringRule, db.transaction, db.category, db.account, db.fxRate]) m.findMany.mockResolvedValue([]);
  db.transaction.count.mockResolvedValue(0);
  db.user.findFirst.mockResolvedValue(null);
  db.recurringRule.create.mockResolvedValue({ id: "rule1" });
  db.recurringRule.updateMany.mockResolvedValue({ count: 1 });
  db.recurringRule.findFirst.mockResolvedValue({ id: "rule1", nextDate: day("2031-02-28") });
});

describe("the day a bill falls on", () => {
  it("is the rule's day for a cut-short date, and the date's own day once it was moved", () => {
    expect(billDay(day("2031-02-28"), 31)).toBe(31);
    expect(billDay(day("2031-02-27"), 31)).toBe(27);
    expect(billDay(day("2031-02-28"), null)).toBe(28);
  });

  it("is forecast from the start", () => {
    const rule: ForecastRule = { id: "r", merchant: "m", amount: 1, currency: "EUR", type: "EXPENSE", cadence: "MONTHLY", nextDate: "2031-02-28", anchorDay: 31, endDate: null, active: true, accountId: null };
    expect(ruleOccurrences(rule, "2031-02-01", "2031-05-31")).toEqual(["2031-02-28", "2031-03-31", "2031-04-30", "2031-05-31"]);
    expect(occurrenceMonths(day("2031-02-28"), day("2031-03-30"), "MONTHLY", 2031, 0, null, 31)).toEqual([1]);
    const paid = { amount: 1, currency: "EUR", type: "EXPENSE", date: day("2031-02-28"), accountId: null };
    const next = nextUnsettledOccurrence({ ...rule, nextDate: day("2031-02-28") }, [paid], day("2031-03-02").getTime());
    expect(next.toISOString().slice(0, 10)).toBe("2031-03-31");
  });

  it("is stored when a rule is made, and changes only when its date is moved", async () => {
    await POST(send("POST", { merchant: "Rent", amount: 10, currency: "EUR", type: "EXPENSE", cadence: "MONTHLY", nextDate: "2031-01-31" }));
    expect(db.recurringRule.create.mock.calls[0][0].data.anchorDay).toBe(31);
    await PATCH(send("PATCH", { nextDate: "2031-02-28", amount: 11 }), ctx);
    expect(db.recurringRule.updateMany.mock.calls[0][0].data).not.toHaveProperty("anchorDay");
    await PATCH(send("PATCH", { nextDate: "2031-03-15" }), ctx);
    expect(db.recurringRule.updateMany.mock.calls[1][0].data.anchorDay).toBe(15);
  });
});

describe("upcoming bills", () => {
  it("are chosen from all rules, not the eight with the oldest stored date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(day("2031-03-10"));
    const rule = (i: number, nextDate: string) => ({ id: `r${i}`, merchant: `m${i}`, amount: 1, currency: "EUR", type: "EXPENSE", cadence: "MONTHLY", nextDate: day(nextDate), anchorDay: null, endDate: null, active: true, accountId: null, category: null });
    const all = [...Array.from({ length: 8 }, (_, i) => rule(i, "2031-03-25")), rule(8, "2031-03-26")];
    db.recurringRule.findMany.mockImplementation((args: { take?: number }) => Promise.resolve(all.slice(0, args.take)));
    try {
      expect((await getDashboard("u1", day("2031-03-01"), "all")).upcoming).toHaveLength(9);
    } finally {
      vi.useRealTimers();
    }
  });
});
