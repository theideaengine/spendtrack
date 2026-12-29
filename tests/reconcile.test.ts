/**
 * A statement that prints totals or a running balance must match them to the cent, or it cannot be
 * imported. A file with nothing printed to check against says so.
 */
import { describe, expect, it } from "vitest";
import { checkTotals, importBlock, noTotalsNote, NO_TOTALS_NOTE, sameCents, toCents, type Validation } from "@/lib/reconcile";

const printed = (o: Partial<Validation> = {}): Validation => ({ checked: true, ok: true, statementOut: 100, statementIn: 250.5, out: 100, in: 250.5, ...o });
const rows = (...a: number[]) => a.map((Amount) => ({ Amount }));

describe("cents", () => {
  it("compares whole cents, not floats", () => {
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(sameCents(0.1 + 0.2, 0.3)).toBe(true);
    expect(sameCents(100, 100.01)).toBe(false);
    expect(sameCents(100, 100.004)).toBe(true); // below a cent: the same cent
  });
});

describe("checkTotals", () => {
  it("accepts rows that add up exactly", () => {
    const v = checkTotals(rows(-60, -40, 250.5), printed());
    expect(v?.ok).toBe(true);
  });
  it("refuses a difference of one cent", () => {
    const v = checkTotals(rows(-60, -40.01, 250.5), printed());
    expect(v?.ok).toBe(false);
    expect(v?.out).toBe(100.01);
  });
  it("does not trust a parser that says ok when the rows disagree", () => {
    expect(checkTotals(rows(-99, 250.5), printed({ ok: true }))?.ok).toBe(false);
  });
  it("keeps a parser verdict of false", () => {
    expect(checkTotals(rows(-100, 250.5), printed({ ok: false }))?.ok).toBe(false);
  });
  it("leaves a file without printed totals alone", () => {
    const v: Validation = { checked: false, ok: null };
    expect(checkTotals(rows(-1), v)).toBe(v);
  });
});

describe("importBlock", () => {
  it("is null when everything matches, or nothing is printed", () => {
    expect(importBlock(printed())).toBeNull();
    expect(importBlock({ checked: false, ok: null })).toBeNull();
    expect(importBlock(null)).toBeNull();
  });
  it("says what the statement prints, what the rows add up to, and the gap", () => {
    const text = importBlock(printed({ ok: false, out: 100.5, in: 250.5 }));
    expect(text).toContain("cannot be imported");
    expect(text).toContain("Money out: the statement prints 100.00, the rows add up to 100.50, a gap of 0.50.");
    expect(text).not.toContain("Money in");
  });
  it("names the place where a running balance breaks", () => {
    const text = importBlock({ checked: true, ok: false, chainBreak: { date: "2031-07-05", printed: 500, expected: 490 } });
    expect(text).toContain("On 2031-07-05 the file prints a balance of 500.00, but the rows before it add up to 490.00, a gap of 10.00.");
  });
});

describe("importBlock, a line that could not be read", () => {
  it("names its amount and balance instead of failing", () => {
    const text = importBlock({ checked: true, ok: false, chainBreak: { date: null, printed: 90, expected: null, amount: -10 } });
    expect(text).toContain("cannot be imported");
    expect(text).toContain("A line that moves -10.00 and prints a balance of 90.00 could not be read as a transaction.");
  });
});

describe("noTotalsNote", () => {
  it("is shown when nothing could be checked", () => {
    expect(noTotalsNote(null)).toBe(NO_TOTALS_NOTE);
    expect(noTotalsNote({ checked: false, ok: null })).toBe(NO_TOTALS_NOTE);
    expect(noTotalsNote(printed())).toBeNull();
  });
});
