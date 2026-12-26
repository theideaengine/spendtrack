import { describe, expect, it } from "vitest";
import { compareWithUsual, median } from "@/lib/overview";

const row = (month: string, day: number, eur: number) => ({ month, day, eur });

describe("overview: this month against a usual one", () => {
  const before = [row("2031-01", 5, 100), row("2031-01", 25, 900), row("2031-02", 3, 200), row("2031-03", 10, 300)];

  it("compares only up to the same day", () => {
    expect(compareWithUsual({ rows: [...before, row("2031-04", 9, 260), row("2031-04", 28, 999)], month: "2031-04", day: 10 })).toEqual({ spent: 260, usual: 200 });
  });
  it("says nothing with fewer than three earlier months", () => {
    expect(compareWithUsual({ rows: before.slice(0, 3), month: "2031-03", day: 31 }).usual).toBeNull();
  });
  it("never counts later months as usual", () => {
    expect(compareWithUsual({ rows: [...before, row("2031-05", 1, 5000)], month: "2031-04", day: 31 })).toEqual({ spent: 0, usual: 300 });
  });
  it("median of an even and an empty list", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
