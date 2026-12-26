/**
 * The main currency: EUR unless chosen otherwise, conversion crossed through EUR, never a 1:1 sum of two currencies.
 * All rates and amounts are made up.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  RATES_TO_EUR,
  latestDailyRates,
  mainCurrency,
  pickerCurrencies,
  seedDailyRates,
  setDailyRates,
  setMainCurrency,
  toEur,
  toMain,
  UnknownCurrencyError,
} from "@/lib/currency";
import { formatMoney } from "@/lib/utils";

const RATES = [
  { currency: "GBP", date: "2031-03-02", perEur: 0.8 },
  { currency: "USD", date: "2031-03-02", perEur: 1.2 },
  { currency: "GBP", date: "2031-03-03", perEur: 0.5 },
  { currency: "USD", date: "2031-03-03", perEur: 1.5 },
];

afterEach(() => {
  setMainCurrency("EUR");
  setDailyRates([]);
});

describe("main currency setting", () => {
  it("is EUR by default, and toMain is then exactly toEur", () => {
    setDailyRates(RATES);
    expect(mainCurrency()).toBe("EUR");
    expect(toMain(30, "USD")).toBe(toEur(30, "USD"));
    expect(toMain(30, "EUR")).toBe(30);
  });

  it("falls back to EUR for a code without a rate", () => {
    setMainCurrency("XXX");
    expect(mainCurrency()).toBe("EUR");
    setMainCurrency(null);
    expect(mainCurrency()).toBe("EUR");
  });

  it("leaves an amount in the main currency untouched and crosses the others through EUR", () => {
    setDailyRates(RATES);
    setMainCurrency("GBP");
    expect(toMain(19.99, "GBP")).toBe(19.99);
    expect(toMain(10, "EUR")).toBeCloseTo(5, 10); // newest fixing
    expect(toMain(30, "USD")).toBeCloseTo(10, 10); // 30 USD = 20 EUR = 10 GBP
    expect(toMain(30, "USD", "2031-03-02")).toBeCloseTo(20, 10); // both legs from that day
  });

  it("never adds two currencies 1:1", () => {
    setDailyRates(RATES);
    setMainCurrency("USD");
    const total = [toMain(10, "USD"), toMain(10, "GBP"), toMain(10, "EUR")].reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(10 + 30 + 15, 10);
    expect(() => toMain(10, "XXX")).toThrow(UnknownCurrencyError);
  });

  it("formats totals in the main currency", () => {
    expect(formatMoney(1234.5)).toBe("€1,234.50");
    setMainCurrency("GBP");
    expect(formatMoney(1234.5)).toBe("£1,234.50");
    expect(formatMoney(1234.5, true)).toBe("£1,235");
    setMainCurrency("JPY");
    expect(formatMoney(1234)).toBe("JP¥1,234");
  });

  it("offers the main currency and the edited row's currency in the pickers", () => {
    expect(pickerCurrencies()).not.toContain("SEK");
    setMainCurrency("SEK");
    expect(pickerCurrencies("PLN")).toEqual(expect.arrayContaining(["EUR", "SEK", "PLN"]));
  });

  it("seeds a browser with the newest fixing without replacing a loaded history", () => {
    setDailyRates(RATES);
    const newest = latestDailyRates();
    expect(newest.map((r) => r.date)).toEqual(["2031-03-03", "2031-03-03"]);
    seedDailyRates(newest);
    expect(toEur(8, "GBP", "2031-03-02")).toBeCloseTo(10, 10); // the older fixing is still there
    setDailyRates([]);
    seedDailyRates(newest);
    expect(toEur(5, "GBP")).toBeCloseTo(10, 10);
  });
});

describe("a currency the ECB no longer publishes", () => {
  afterEach(() => setDailyRates([]));
  const rows = [
    { currency: "RUB", date: "2022-03-01", perEur: 117.201 },
    { currency: "USD", date: "2022-03-01", perEur: 1.1162 },
    { currency: "USD", date: "2031-12-24", perEur: 1.17 },
  ];
  it("uses its fixing for the days it had one", () => {
    setDailyRates(rows);
    expect(toEur(117.201, "RUB", "2022-03-05")).toBeCloseTo(1, 6);
  });
  it("uses the fixed table afterwards, not a rate that is years old", () => {
    setDailyRates(rows);
    expect(toEur(1000, "RUB", "2031-12-24")).toBeCloseTo(1000 * RATES_TO_EUR.RUB, 6);
    expect(toEur(1000, "RUB")).toBeCloseTo(1000 * RATES_TO_EUR.RUB, 6);
  });
  it("keeps the last fixing when the whole table ends earlier (no network for weeks)", () => {
    setDailyRates(rows);
    expect(toEur(1.17, "USD", "2032-03-01")).toBeCloseTo(1, 6);
  });
});
