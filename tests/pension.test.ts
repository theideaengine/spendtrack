/**
 * Retirement projection maths.
 *
 * The property that matters: four partial state pensions do NOT all start at
 * the same age, so retiring before the first one switches on leaves a
 * self-funded gap. Everything is in today's money — `realReturn` is net of
 * inflation.
 */
import { describe, expect, it } from "vitest";
import {
  ageInYear,
  annualSavingNeeded,
  capitalNeeded,
  incomeAtAge,
  monthlyToday,
  project,
  stepAges,
  yearAtAge,
  type Entitlement,
} from "@/lib/pension";

// Identity converter: keeps these tests about the pension maths, not FX.
const eur = (n: number) => n;

const ent = (over: Partial<Entitlement>): Entitlement => ({
  id: "e",
  country: "DE",
  provider: "DRV",
  monthlyAmount: 100,
  currency: "EUR",
  upliftPct: null,
  pensionAge: 67,
  ...over,
});

// An example shape: two countries at 65, two at 67.
const FOUR: Entitlement[] = [
  ent({ id: "fr", country: "FR", monthlyAmount: 80, pensionAge: 65 }),
  ent({ id: "es", country: "ES", monthlyAmount: 120, pensionAge: 65 }),
  ent({ id: "de", country: "DE", monthlyAmount: 300, pensionAge: 67 }),
  ent({ id: "nl", country: "NL", monthlyAmount: 400, pensionAge: 67 }),
];

describe("monthlyToday", () => {
  it("passes a statement figure through when there is no uplift", () => {
    expect(monthlyToday(ent({ monthlyAmount: 300 }), eur)).toBe(300);
  });

  it("applies the uplift that brings an old statement to today's money", () => {
    expect(monthlyToday(ent({ monthlyAmount: 200, upliftPct: 10 }), eur)).toBeCloseTo(220, 6);
  });

  it("converts through the supplied rate", () => {
    const gbp = (n: number, ccy: string) => (ccy === "GBP" ? n * 2 : n);
    expect(monthlyToday(ent({ monthlyAmount: 100, currency: "GBP" }), gbp)).toBe(200);
  });
});

describe("incomeAtAge", () => {
  it("pays nothing before the first pension age", () => {
    expect(incomeAtAge(64, FOUR, eur)).toBe(0);
  });

  it("pays only the pensions that have started", () => {
    expect(incomeAtAge(65, FOUR, eur)).toBe(200); // FR 80 + ES 120
    expect(incomeAtAge(66, FOUR, eur)).toBe(200);
  });

  it("pays all four from the last step age", () => {
    expect(incomeAtAge(67, FOUR, eur)).toBe(900); // 200 + 300 + 400
    expect(incomeAtAge(80, FOUR, eur)).toBe(900);
  });
});

describe("stepAges", () => {
  it("lists the distinct start ages ascending", () => {
    expect(stepAges(FOUR)).toEqual([65, 67]);
  });

  it("is empty with no entitlements", () => {
    expect(stepAges([])).toEqual([]);
  });
});

describe("capitalNeeded", () => {
  it("needs nothing when the pensions already cover the burn", () => {
    expect(capitalNeeded(67, 500, 0.02, 90, FOUR, eur)).toBe(0);
  });

  it("needs more the earlier you stop", () => {
    const at60 = capitalNeeded(60, 3000, 0.02, 90, FOUR, eur);
    const at65 = capitalNeeded(65, 3000, 0.02, 90, FOUR, eur);
    expect(at60).toBeGreaterThan(at65);
  });

  it("needs more the longer you live", () => {
    expect(capitalNeeded(65, 3000, 0.02, 95, FOUR, eur)).toBeGreaterThan(
      capitalNeeded(65, 3000, 0.02, 85, FOUR, eur),
    );
  });

  it("needs less the better the real return", () => {
    expect(capitalNeeded(65, 3000, 0.04, 90, FOUR, eur)).toBeLessThan(
      capitalNeeded(65, 3000, 0.01, 90, FOUR, eur),
    );
  });

  it("needs nothing if you retire at the age you die", () => {
    expect(capitalNeeded(90, 3000, 0.02, 90, FOUR, eur)).toBe(0);
  });

  it("discounts — the undiscounted sum of the gap is always larger", () => {
    const undiscounted = (3000 * 12 - 0) * 5 + (3000 - 176) * 12 * 2 + (3000 - 905) * 12 * 23;
    expect(capitalNeeded(60, 3000, 0.03, 90, FOUR, eur)).toBeLessThan(undiscounted);
  });
});

describe("project", () => {
  it("returns one row per retirement age, with the unfunded gap", () => {
    const rows = project([60, 65, 67], 3000, 0.02, 90, FOUR, eur);
    expect(rows.map((r) => r.retireAge)).toEqual([60, 65, 67]);
    expect(rows[0].yearsUnfunded).toBe(5); // 60 → first pension at 65
    expect(rows[1].yearsUnfunded).toBe(0);
    expect(rows[2].yearsUnfunded).toBe(0); // never negative
  });

  it("reports income at the first and last step on every row", () => {
    const rows = project([60], 3000, 0.02, 90, FOUR, eur);
    expect(rows[0].pensionAtFirstStep).toBe(200);
    expect(rows[0].pensionAtLastStep).toBe(900);
  });

  it("does not divide by zero with no entitlements at all", () => {
    const rows = project([60], 3000, 0.02, 90, [], eur);
    expect(rows[0].pensionAtFirstStep).toBe(0);
    expect(rows[0].capitalNeeded).toBeGreaterThan(0);
  });
});

describe("annualSavingNeeded", () => {
  it("is null when the target is already covered", () => {
    expect(annualSavingNeeded(10, 500_000, 100_000, 0.02)).toBeNull();
  });

  it("is null when there is no time left to save", () => {
    expect(annualSavingNeeded(0, 0, 100_000, 0.02)).toBeNull();
    expect(annualSavingNeeded(-3, 0, 100_000, 0.02)).toBeNull();
  });

  it("returns a level payment that compounds to the gap", () => {
    const years = 10;
    const target = 100_000;
    const r = 0.03;
    const annual = annualSavingNeeded(years, 0, target, r)!;
    let pot = 0;
    for (let i = 0; i < years; i++) pot = pot * (1 + r) + annual;
    expect(pot).toBeCloseTo(target, 4);
  });

  it("asks for less when you already have capital working", () => {
    expect(annualSavingNeeded(10, 50_000, 200_000, 0.03)!).toBeLessThan(
      annualSavingNeeded(10, 0, 200_000, 0.03)!,
    );
  });
});

describe("age helpers", () => {
  it("converts between birth year, age and calendar year", () => {
    expect(ageInYear(1980, 2026)).toBe(46);
    expect(yearAtAge(1980, 67)).toBe(2047);
  });
});
