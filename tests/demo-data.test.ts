import { describe, expect, it } from "vitest";
import { buildDemo } from "@/lib/demo-data";
import { DEFAULT_CATEGORIES } from "@/lib/default-categories";
import { SetupSchema } from "@/lib/validators";

describe("demo data", () => {
  for (const day of ["2031-12-19", "2032-01-01", "2032-03-31", "2028-02-29"]) {
    it(`fits together when it is started on ${day}`, () => {
      const d = buildDemo(new Date(`${day}T10:00:00Z`));
      const slugs = new Set(DEFAULT_CATEGORIES.map((c) => c.slug));
      expect(d.transactions.length).toBeGreaterThan(300);
      for (const t of d.transactions) {
        expect(t.date <= day, t.date).toBe(true);
        expect(new Date(`${t.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(t.date);
        expect(t.amount).toBeGreaterThan(0);
        if (t.category) expect(slugs.has(t.category), t.category).toBe(true);
      }
      expect(d.transactions.some((t) => t.category === null)).toBe(true); // something to review
      for (const r of d.recurring) expect(r.nextDate > day, `${r.merchant} ${r.nextDate}`).toBe(true);
      // The card is paid off every month, transfers leave one account and reach the other, nobody is broke.
      expect(d.balances.filter((b) => b.account === "card").every((b) => Math.abs(b.balance) < 0.005)).toBe(true);
      expect(d.balances.filter((b) => b.account !== "card").every((b) => b.balance > 0)).toBe(true);
    });
  }
  it("is the same on every computer", () => {
    const at = new Date("2031-12-19T00:00:00Z");
    expect(buildDemo(at)).toEqual(buildDemo(at));
  });
});

describe("setup form", () => {
  it("takes the demo, or a login with a long password", () => {
    expect(SetupSchema.safeParse({ mode: "demo" }).success).toBe(true);
    expect(SetupSchema.safeParse({ mode: "own", email: "a@example.com", password: "twelve chars" }).success).toBe(true);
    expect(SetupSchema.safeParse({ mode: "own", email: "a@example.com", password: "short" }).success).toBe(false);
    expect(SetupSchema.safeParse({ mode: "own", email: "nobody", password: "twelve chars" }).success).toBe(false);
  });
});

describe("demo data for the optional pages", () => {
  const d = buildDemo(new Date("2031-12-19T10:00:00Z"));
  it("has something for every optional page", () => {
    const x = d.extras;
    expect(x.trips.some((t) => t.kind === "HOLIDAY")).toBe(true);
    expect(x.trips.some((t) => t.kind === "WORK" && t.costs.some((c) => c.reimbursable))).toBe(true);
    expect(x.vehicle.name).toBeTruthy();
    expect(x.move.costs.length).toBeGreaterThan(2);
    expect(x.sale.costs.some((c) => c.direction === "IN") && x.sale.costs.some((c) => c.direction === "OUT")).toBe(true);
    expect(x.pensions.length).toBeGreaterThan(1);
    expect(x.netWorthItems.map((n) => n.kind).sort()).toEqual(["ASSET", "CAR", "LIABILITY"]);
    expect(x.rules.length).toBeGreaterThan(1);
  });
  it("has business and car and trip charges, and every rule category exists", () => {
    expect(d.transactions.some((t) => t.account === "business")).toBe(true);
    expect(d.transactions.some((t) => t.tag === "car")).toBe(true);
    expect(d.transactions.some((t) => t.tag === "holiday")).toBe(true);
    const slugs = new Set(DEFAULT_CATEGORIES.map((c) => c.slug));
    for (const r of d.extras.rules) if (r.categorySlug) expect(slugs.has(r.categorySlug)).toBe(true);
  });
  it("keeps every date of the sample records in a sane order", () => {
    for (const t of d.extras.trips) expect(t.startDate <= t.endDate).toBe(true);
  });
});
