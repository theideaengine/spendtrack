/** The pages that convert in the browser use the same rates as the server. */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { latestDailyRates, seedDailyRates, setDailyRates, toMain } from "@/lib/currency";

afterEach(() => setDailyRates([]));

describe("rates in the browser", () => {
  const usd = (date: string, perEur: number) => ({ currency: "USD", date, perEur });
  it("takes the server's newest rates, also over older ones it already holds", () => {
    seedDailyRates([usd("2031-01-02", 1.25)]);
    expect(toMain(1000, "USD")).toBeCloseTo(800, 9);
    seedDailyRates([usd("2031-01-03", 1.6)]);
    expect(toMain(1000, "USD")).toBeCloseTo(625, 9);
  });
  it("never replaces a full history by its own newest day", () => {
    setDailyRates([usd("2031-01-02", 1.25), usd("2031-01-03", 1.6)]);
    seedDailyRates(latestDailyRates());
    expect(toMain(1000, "USD", "2031-01-02")).toBeCloseTo(800, 9);
  });
  it("gets them with the euro as main currency too", () => {
    expect(readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain("rates={latestDailyRates()}");
  });
});
