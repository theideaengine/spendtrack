/**
 * src/lib/import-dedup.ts — the three dedup layers of the import route.
 * Each case is a bug that really happened.
 */
import { describe, expect, it } from "vitest";
import {
  dedupAgainstExisting,
  looseKey,
  strictKey,
  type DedupRow,
} from "@/lib/import-dedup";

const row = (over: Partial<DedupRow> = {}): DedupRow => ({
  date: "2031-05-09",
  amount: 24,
  merchant: "EXAMPLE CORNER SHOP",
  type: "EXPENSE",
  currency: "EUR",
  ...over,
});

describe("keys", () => {
  it("strictKey normalises whitespace and case (SHOP.EXAMPLE    INTERNET twins)", () => {
    expect(strictKey("2031-01-02", 10, "SHOP.EXAMPLE     INTERNET", "EXPENSE", "EUR")).toBe(
      strictKey("2031-01-02T00:00:00.000Z", 10, "shop.example internet", "EXPENSE", "EUR"),
    );
  });
  it("looseKey ignores the merchant", () => {
    expect(looseKey("2031-01-02", 5.99, "EXPENSE", "EUR")).toBe("2031-01-02|5.99|EXPENSE|EUR");
  });
});

describe("dedupAgainstExisting", () => {
  it("re-importing the same batch is a no-op", () => {
    const batch = [row(), row({ amount: 10 }), row({ amount: 10 })];
    const v = dedupAgainstExisting(batch, batch);
    expect(v.insert).toEqual([]);
    expect(v.duplicates).toBe(3);
  });

  it("keeps a genuine same-day double: DB holds one, statement lists two", () => {
    const v = dedupAgainstExisting([row(), row()], [row()]);
    expect(v.insert).toHaveLength(1);
    expect(v.duplicates).toBe(1);
  });

  it("never dedups candidates against each other", () => {
    const v = dedupAgainstExisting([row(), row(), row()], []);
    expect(v.insert).toEqual([0, 1, 2]);
  });

  it("dedups a merchant-variant rendering of the same charge", () => {
    const v = dedupAgainstExisting(
      [row({ amount: 5.99, merchant: "Spotify STOCKHOLM" })],
      [row({ amount: 5.99, merchant: "Card transaction of 5.99 EUR issued by Spotify STOCKHOLM" })],
    );
    expect(v.insert).toEqual([]);
    expect(v.variantDuplicates).toBe(1);
  });

  it("an exact match keeps its DB row — a junk rendering cannot eat it first", () => {
    // DB: one real row. Batch: junk rendering first, exact match second, both same loose key.
    const v = dedupAgainstExisting(
      [row({ merchant: "(unknown)" }), row()],
      [row()],
    );
    expect(v.duplicates).toBe(1); // the exact one claimed the DB row
    expect(v.insert).toEqual([0]); // the junk one is the genuinely new second charge
  });

  it("holds back a mirrored twin: DB has the credit wrongly stored as EXPENSE", () => {
    const v = dedupAgainstExisting(
      [row({ amount: 150.75, merchant: "AIRBNB * HMEXAMPLE1 LONDON", type: "INCOME" })],
      [row({ amount: 150.75, merchant: "AIRBNB * HMEXAMPLE1     LONDON", type: "EXPENSE" })],
    );
    expect(v.insert).toEqual([]);
    expect(v.suspectedMirrors).toEqual([0]);
  });

  it("allowMirrors inserts them once a human has looked", () => {
    const v = dedupAgainstExisting(
      [row({ type: "INCOME" })],
      [row({ type: "EXPENSE" })],
      { allowMirrors: true },
    );
    expect(v.insert).toEqual([0]);
    expect(v.suspectedMirrors).toEqual([0]);
  });

  it("a genuine same-day pair (pre-auth + reversal) is not flagged when both legs are listed", () => {
    const pair = [row({ amount: 100, type: "EXPENSE" }), row({ amount: 100, type: "INCOME" })];
    // first import: nothing in the DB
    expect(dedupAgainstExisting(pair, []).suspectedMirrors).toEqual([]);
    // re-import: both legs already there, each claimed by its own twin
    const again = dedupAgainstExisting(pair, pair);
    expect(again.insert).toEqual([]);
    expect(again.suspectedMirrors).toEqual([]);
  });

  it("skip indices are left alone entirely (known date-shift twins)", () => {
    const v = dedupAgainstExisting([row(), row({ amount: 7 })], [], { skip: new Set([0]) });
    expect(v.insert).toEqual([1]);
  });
});
