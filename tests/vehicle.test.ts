import { describe, expect, it } from "vitest";
import {
  byCategory,
  byMonth,
  countUntil,
  daysUntil,
  monthsOwned,
  signedEur,
  summariseVehicle,
  type VehicleCharge,
} from "@/lib/vehicle";

let seq = 0;
const charge = (
  amount: number,
  opts: Partial<VehicleCharge> = {},
): VehicleCharge => ({
  id: `c${seq++}`,
  merchant: "Test",
  date: "2031-04-01",
  amount,
  currency: "EUR",
  type: "EXPENSE",
  account: "Main bank",
  category: "Fuel / Petrol",
  capitalised: false,
  ...opts,
});

describe("signedEur", () => {
  it("counts an expense positive and a refund negative", () => {
    expect(signedEur(charge(100))).toBe(100);
    expect(signedEur(charge(100, { type: "INCOME" }))).toBe(-100);
  });

  it("converts a foreign-currency charge to EUR", () => {
    // GBP rate is 1/0.83538.
    expect(signedEur(charge(10, { currency: "GBP" }))).toBeCloseTo(11.971, 3);
  });
});

describe("byCategory", () => {
  it("groups, sums and orders biggest first", () => {
    const rows = [
      charge(20, { category: "Fuel / Petrol" }),
      charge(800, { category: "Car" }),
      charge(30, { category: "Fuel / Petrol" }),
      charge(4, { category: "Transport" }),
    ];
    expect(byCategory(rows)).toEqual([
      { category: "Car", total: 800, count: 1 },
      { category: "Fuel / Petrol", total: 50, count: 2 },
      { category: "Transport", total: 4, count: 1 },
    ]);
  });

  it("nets a charge against its reversal but keeps the group", () => {
    // A hold and its reversal: both rows are tagged, so the group must
    // net to zero rather than count an amount of fuel that was never bought.
    const rows = [
      charge(100, { category: "Fuel / Petrol" }),
      charge(100, { category: "Fuel / Petrol", type: "INCOME" }),
    ];
    expect(byCategory(rows)).toEqual([
      { category: "Fuel / Petrol", total: 0, count: 2 },
    ]);
  });

  it("buckets an uncategorised charge rather than dropping it", () => {
    expect(byCategory([charge(9, { category: null })])).toEqual([
      { category: "Uncategorised", total: 9, count: 1 },
    ]);
  });
});

describe("byMonth", () => {
  it("totals per calendar month, oldest first", () => {
    const rows = [
      charge(10, { date: "2031-05-02" }),
      charge(5, { date: "2031-03-30" }),
      charge(7, { date: "2031-05-28" }),
    ];
    expect(byMonth(rows)).toEqual([
      { month: "2031-03", total: 5 },
      { month: "2031-05", total: 17 },
    ]);
  });
});

describe("monthsOwned", () => {
  it("counts whole months by month index, not by day count", () => {
    // 17 Mar → 20 Sep is 6 whole months. A 187-day span ÷ 30.44 gives 6.14,
    // which floors to 6 here but drifts at other spans.
    expect(monthsOwned("2031-03-12", "2031-09-20")).toBe(6);
  });

  it("does not count the current month until the day-of-month is reached", () => {
    expect(monthsOwned("2031-03-12", "2031-09-11")).toBe(5);
    expect(monthsOwned("2031-03-12", "2031-09-12")).toBe(6);
  });

  it("crosses a year boundary", () => {
    expect(monthsOwned("2030-11-10", "2031-02-10")).toBe(3);
  });

  it("never returns zero — a car bought this week must not divide by zero", () => {
    expect(monthsOwned("2031-09-18", "2031-09-20")).toBe(1);
    expect(monthsOwned(null, "2031-09-20")).toBe(1);
  });
});

describe("countUntil", () => {
  it("stops at the sale of a sold car, and at today while one is owned", () => {
    const sold = (soldDate: string | null) => ({ status: "SOLD", soldDate });
    expect(countUntil([sold("2031-03-10")], "2032-01-01")).toBe("2031-03-10");
    expect(countUntil([sold("2031-03-10"), sold("2031-05-01")], "2032-01-01")).toBe("2031-05-01");
    expect(countUntil([sold("2031-03-10"), { status: "OWNED", soldDate: null }], "2032-01-01")).toBe("2032-01-01");
    expect(countUntil([sold(null)], "2032-01-01")).toBe("2032-01-01");
    const car = summariseVehicle([charge(90, { date: "2031-01-05" })], "2031-01-01", countUntil([sold("2031-03-10")], "2032-01-01"));
    expect([car.monthsCharged, car.runningPerMonth]).toEqual([3, 30]);
  });
});

describe("summariseVehicle", () => {
  // A typical shape: one capitalised purchase plus running costs.
  const rows = [
    charge(21500, {
      date: "2031-03-12",
      merchant: "Transfer to sample dealer ltd",
      category: "Fixed asset (capitalised)",
      capitalised: true,
    }),
    charge(640, { date: "2031-03-22", category: "Insurance" }),
    charge(910, { date: "2031-04-09", category: "Car" }),
    charge(120, { date: "2031-04-02" }),
    charge(120, { date: "2031-04-02", type: "INCOME" }),
    charge(7, { date: "2031-04-08", category: "Transport" }),
  ];
  const s = summariseVehicle(rows, "2031-03-12", "2031-09-20");

  it("keeps the capitalised purchase out of the running costs", () => {
    expect(s.capital).toBe(21500);
    expect(s.running).toBeCloseTo(1557, 2);
    expect(s.allIn).toBeCloseTo(23057, 2);
  });

  it("divides only the running costs by the months the charges span", () => {
    expect(s.monthsOwned).toBe(6);
    expect(s.monthsCharged).toBe(7); // March to September
    expect(s.runningPerMonth).toBeCloseTo(1557 / 7, 2);
  });

  it("does not spread a year of charges over the years before the first statement", () => {
    const rows = [charge(60, { date: "2030-12-16" }), charge(60, { date: "2031-12-16" })];
    const late = summariseVehicle(rows, "2029-12-01", "2031-12-22");
    expect(late.monthsCharged).toBe(13);
    expect(late.runningPerMonth).toBeCloseTo(120 / 13, 6);
  });

  it("excludes the purchase from the category breakdown", () => {
    const names = s.categories.map((c) => c.category);
    expect(names).not.toContain("Fixed asset (capitalised)");
    expect(s.categories.find((c) => c.category === "Car")?.total).toBe(910);
  });

  it("splits the charges into the two lists without losing any", () => {
    expect(s.capitalCharges).toHaveLength(1);
    expect(s.runningCharges).toHaveLength(5);
  });

  it("reports zeroes for a car with nothing tagged yet", () => {
    const empty = summariseVehicle([], "2031-09-01", "2031-09-20");
    expect(empty.capital).toBe(0);
    expect(empty.running).toBe(0);
    expect(empty.allIn).toBe(0);
    expect(empty.runningPerMonth).toBe(0);
    expect(empty.categories).toEqual([]);
  });
});

describe("daysUntil", () => {
  it("counts forward to a renewal and back past a lapsed one", () => {
    expect(daysUntil("2031-09-30", "2031-09-20")).toBe(10);
    expect(daysUntil("2031-09-10", "2031-09-20")).toBe(-10);
    expect(daysUntil("2031-09-20", "2031-09-20")).toBe(0);
  });

  it("does not drift across a DST change", () => {
    // EU time zones move the clocks in late October; a naive local-time
    // subtraction gives 30.958 days here and rounds to the wrong side.
    expect(daysUntil("2031-11-01", "2031-10-01")).toBe(31);
  });

  it("returns null when there is no date", () => {
    expect(daysUntil(null, "2031-09-20")).toBeNull();
  });
});
