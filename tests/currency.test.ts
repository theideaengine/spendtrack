import { describe, expect, it } from "vitest";
import {
  RATES_TO_EUR,
  SUPPORTED_CURRENCIES,
  UnknownCurrencyError,
  hasRate,
  normalizeCurrency,
  toEur,
} from "@/lib/currency";

describe("toEur", () => {
  it("passes EUR through unchanged", () => {
    expect(toEur(123.45, "EUR")).toBe(123.45);
  });

  it("converts BGN at the exact peg (1.95583)", () => {
    expect(toEur(195.583, "BGN")).toBeCloseTo(100, 6);
  });

  it("converts GBP/USD at the ECB reference rates of 2026-12-28", () => {
    expect(toEur(83.538, "GBP")).toBeCloseTo(100, 6);
    expect(toEur(106.77, "USD")).toBeCloseTo(100, 6);
  });

  it("holds the rates of one day, the one its comment names", () => {
    const oneDay = { JPY: 173.58, THB: 36.345, DKK: 7.4747, ZAR: 19.0743, TRY: 55.1446, RUB: 87.5963 };
    for (const [code, perEur] of Object.entries(oneDay)) expect(RATES_TO_EUR[code], code).toBeCloseTo(1 / perEur, 12);
  });

  it("converts each amount exactly once", () => {
    // A GBP row and a TRY row in one sum: an amount + 5,000 TRY is ~an amount, not 5,100.
    const total = toEur(100, "GBP") + toEur(5000, "TRY");
    expect(total).toBeCloseTo(100 / 0.83538 + 5000 / 55.1446, 6);
    expect(total).toBeLessThan(250);
  });

  // Until 2031-09-18 an unknown code silently counted 1:1 — 5,000 of anything read
  // as an amount in every total. It must fail loudly instead.
  it("throws on a currency with no rate instead of counting it 1:1", () => {
    expect(() => toEur(50, "XYZ")).toThrow(UnknownCurrencyError);
    expect(() => toEur(50, "XYZ")).toThrow(/XYZ/);
    expect(() => toEur(50, "")).toThrow(UnknownCurrencyError);
    // Codes are exact: a lower-case or prototype key is not a rate.
    expect(() => toEur(50, "gbp")).toThrow(UnknownCurrencyError);
    expect(() => toEur(50, "constructor")).toThrow(UnknownCurrencyError);
  });
});

describe("rate table", () => {
  it("has a positive, finite rate for every code", () => {
    for (const [code, rate] of Object.entries(RATES_TO_EUR)) {
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect(Number.isFinite(rate) && rate > 0).toBe(true);
    }
  });

  it("covers every picker currency and every code the parsers can emit", () => {
    for (const c of SUPPORTED_CURRENCIES) expect(hasRate(c)).toBe(true);
    // statement_service.py CCY_ALIASES + Revolut/Wise pocket currencies seen so far
    for (const c of ["PLN", "CZK", "TRY", "AED", "THB", "HUF", "SEK", "NOK", "DKK"]) {
      expect(hasRate(c)).toBe(true);
    }
  });

  it("hasRate rejects missing and unknown codes", () => {
    expect(hasRate("XYZ")).toBe(false);
    expect(hasRate(null)).toBe(false);
    expect(hasRate(undefined)).toBe(false);
    expect(hasRate("toString")).toBe(false);
  });
});

describe("normalizeCurrency", () => {
  it("uppercases and trims known codes", () => {
    expect(normalizeCurrency(" gbp ")).toBe("GBP");
    expect(normalizeCurrency("bgn")).toBe("BGN");
  });

  it("defaults a MISSING code to EUR", () => {
    expect(normalizeCurrency(null)).toBe("EUR");
    expect(normalizeCurrency(undefined)).toBe("EUR");
    expect(normalizeCurrency("  ")).toBe("EUR");
  });

  it("keeps an UNKNOWN code visible instead of relabelling it EUR", () => {
    expect(normalizeCurrency("lev")).toBe("LEV");
    expect(hasRate(normalizeCurrency("lev"))).toBe(false);
  });
});
