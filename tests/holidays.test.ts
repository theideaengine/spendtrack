import { describe, expect, it } from "vitest";
import {
  budgetState,
  chargedEur,
  costIsPaid,
  daysBetween,
  daysToNext,
  eurTotal,
  kindBreakdown,
  nightsBetween,
  perPerson,
  plannedEur,
  plannedPaidEur,
  splitByTime,
  suggestsAccrual,
} from "@/lib/holidays";

const cost = (
  amount: number,
  kind = "HOTEL",
  status = "PLANNED",
  currency = "EUR",
) => ({ amount, currency, status, kind });

describe("daysBetween / nightsBetween", () => {
  it("counts whole days forwards", () => {
    expect(daysBetween("2031-10-21", "2031-10-25")).toBe(4);
  });

  it("is negative going backwards and zero for the same day", () => {
    expect(daysBetween("2031-10-25", "2031-10-21")).toBe(-4);
    expect(daysBetween("2031-10-21", "2031-10-21")).toBe(0);
  });

  it("does not drift across a DST boundary", () => {
    // EU time zones move their clocks on 25 Oct 2031; a local-time subtraction
    // would return 30.958… days here and round to 31.
    expect(daysBetween("2031-10-01", "2031-11-01")).toBe(31);
  });

  it("returns 0 rather than NaN for an unparseable date", () => {
    expect(daysBetween("not-a-date", "2031-10-25")).toBe(0);
  });

  it("reads 21→25 Oct as four nights, not five days", () => {
    expect(nightsBetween("2031-10-21", "2031-10-25")).toBe(4);
  });

  it("has no night count without both dates, or for a same-day trip", () => {
    expect(nightsBetween(null, "2031-10-25")).toBeNull();
    expect(nightsBetween("2031-10-21", null)).toBeNull();
    expect(nightsBetween("2031-10-21", "2031-10-21")).toBeNull();
  });
});

describe("money totals", () => {
  it("sums in EUR and converts non-EUR lines", () => {
    expect(eurTotal([{ amount: 100, currency: "EUR" }])).toBe(100);
    // BGN is pegged, so the conversion is exact and safe to assert on.
    const bgn = eurTotal([{ amount: 195.583, currency: "BGN" }]);
    expect(bgn).toBeCloseTo(100, 2);
  });

  it("counts every planned line regardless of status", () => {
    const costs = [cost(500), cost(300, "FLIGHT", "PAID"), cost(50, "FOOD", "BOOKED")];
    expect(plannedEur(costs)).toBe(850);
  });

  it("counts only paid lines as paid — REIMBURSED included", () => {
    const costs = [cost(500), cost(300, "FLIGHT", "PAID"), cost(20, "TAXI", "REIMBURSED")];
    expect(plannedPaidEur(costs)).toBe(320);
    expect(costIsPaid(cost(1, "TAXI", "PAID"))).toBe(true);
    expect(costIsPaid(cost(1, "TAXI", "BOOKED"))).toBe(false);
  });

  it("sums real charges separately from planned lines", () => {
    expect(chargedEur([{ amount: 123.45, currency: "EUR" }])).toBe(123.45);
    expect(chargedEur([])).toBe(0);
  });

  it("splits per person and survives a zero traveller count", () => {
    expect(perPerson(900, 2)).toBe(450);
    expect(perPerson(900, 0)).toBe(900);
  });
});

describe("budgetState", () => {
  it("is null without a usable budget", () => {
    expect(budgetState(100, null)).toBeNull();
    expect(budgetState(100, 0)).toBeNull();
  });

  it("reports what is left under budget", () => {
    expect(budgetState(750, 1000)).toEqual({ pct: 75, over: false, delta: 250 });
  });

  it("reports a positive overage and clamps the bar at 100%", () => {
    expect(budgetState(1500, 1000)).toEqual({ pct: 100, over: true, delta: 500 });
  });

  it("does not call an exactly-on-budget trip over", () => {
    expect(budgetState(1000, 1000)?.over).toBe(false);
  });
});

describe("kindBreakdown", () => {
  it("is empty with no spend", () => {
    expect(kindBreakdown([])).toEqual([]);
  });

  it("groups by kind, biggest first, with percentages summing to 100", () => {
    const segs = kindBreakdown([
      cost(300, "HOTEL"),
      cost(100, "FOOD"),
      cost(100, "HOTEL"),
    ]);
    expect(segs.map((s) => s.kind)).toEqual(["HOTEL", "FOOD"]);
    expect(segs[0].amt).toBe(400);
    expect(segs.reduce((s, x) => s + x.pct, 0)).toBeCloseTo(100, 6);
  });
});

describe("splitByTime / daysToNext", () => {
  const t = (id: string, startDate: string | null, endDate: string | null) => ({
    id,
    startDate,
    endDate,
  });

  it("puts upcoming soonest-first and past newest-first", () => {
    const { upcoming, past } = splitByTime(
      [
        t("dec", "2031-12-01", "2031-12-05"),
        t("oct", "2031-10-21", "2031-10-25"),
        t("jan", "2031-01-10", "2031-01-14"),
        t("jun", "2031-06-01", "2031-06-05"),
      ],
      "2031-08-30",
    );
    expect(upcoming.map((x) => x.id)).toEqual(["oct", "dec"]);
    expect(past.map((x) => x.id)).toEqual(["jun", "jan"]);
  });

  it("treats an open-ended plan as upcoming, sorted last", () => {
    const { upcoming, past } = splitByTime(
      [t("someday", null, null), t("oct", "2031-10-21", "2031-10-25")],
      "2031-08-30",
    );
    expect(upcoming.map((x) => x.id)).toEqual(["oct", "someday"]);
    expect(past).toEqual([]);
  });

  it("keeps a trip that is happening right now out of the past", () => {
    const { upcoming, past } = splitByTime(
      [t("now", "2031-08-28", "2031-09-02")],
      "2031-08-30",
    );
    expect(upcoming.map((x) => x.id)).toEqual(["now"]);
    expect(past).toEqual([]);
  });

  it("counts down to the next trip that has not started", () => {
    const { upcoming } = splitByTime(
      [t("oct", "2031-10-21", "2031-10-25")],
      "2031-08-30",
    );
    expect(daysToNext(upcoming, "2031-08-30")).toMatchObject({ days: 52 });
  });

  it("has no countdown when the only trip is already running", () => {
    const { upcoming } = splitByTime(
      [t("now", "2031-08-28", "2031-09-02")],
      "2031-08-30",
    );
    expect(daysToNext(upcoming, "2031-08-30")).toBeNull();
  });
});

describe("suggestsAccrual", () => {
  it("offers to move a charge bought in a different month", () => {
    expect(suggestsAccrual("2031-08-25", "2031-10-21")).toBe(true);
  });

  it("does not offer when the charge is already in the trip's month", () => {
    expect(suggestsAccrual("2031-10-02", "2031-10-21")).toBe(false);
  });

  it("does not offer when the trip has no start date to accrue to", () => {
    expect(suggestsAccrual("2031-08-25", null)).toBe(false);
  });
});

describe("allCostsEur (the holiday headline is ALL costs)", () => {
  it("is every linked charge plus planned lines not paid yet, a paid planned line not counted twice", async () => {
    const { allCostsEur } = await import("../src/lib/holidays");
    const costs = [
      { amount: 640.30, currency: "EUR", status: "PAID", kind: "OTHER" }, // the package - also a charge below
      { amount: 14.60, currency: "EUR", status: "BOOKED", kind: "OTHER" }, // parking, paid on the day
    ];
    const charges = [
      { amount: 640.30, currency: "EUR" },
      { amount: 410.15, currency: "EUR" },
    ];
    expect(allCostsEur(costs, charges)).toBeCloseTo(640.30 + 410.15 + 14.60, 2);
  });
});

describe("chargedEur refunds (a refund must subtract, not add)", () => {
  it("subtracts a linked refund instead of adding it", () => {
    expect(
      chargedEur([
        { amount: 640.30, currency: "EUR", type: "EXPENSE" },
        { amount: 35.20, currency: "EUR", type: "EXPENSE" },
        { amount: 35.20, currency: "EUR", type: "INCOME" },
      ]),
    ).toBeCloseTo(640.30, 2);
  });
});
