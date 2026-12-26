/** getGoals: ACCOUNT reads the rolled-forward balance, a missing balance stays null (never 0), no needless loading. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ goal: { findMany: vi.fn() } }));
const md = vi.hoisted(() => ({ getForecastAccounts: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/money-data", () => md);

import { getGoals } from "@/lib/goals-data";

const NOW = new Date(Date.UTC(2031, 9, 19));
const goal = (o: Record<string, unknown>) => ({
  id: "g", userId: "u1", name: "G", source: "MANUAL", target: "1000.00", targetDate: null, accountId: null,
  manualAmount: null, note: null, archived: false, sortOrder: 0, createdAt: new Date(Date.UTC(2031, 8, 1)), account: null, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  md.getForecastAccounts.mockResolvedValue([
    { id: "a-vat", name: "Business account", company: "Studio Two", color: "#000", latest: { asOf: "2031-09-30", balance: 4000, currency: "EUR" }, flowSinceEur: 250, lastTxnDate: null },
    { id: "a-none", name: "Cash", company: null, color: "#000", latest: null, flowSinceEur: 0, lastTxnDate: null },
  ]);
});

describe("getGoals", () => {
  it("no goals → no loaders run", async () => {
    db.goal.findMany.mockResolvedValue([]);
    expect(await getGoals("u1", NOW)).toEqual([]);
    expect(md.getForecastAccounts).not.toHaveBeenCalled();
  });

  it("ACCOUNT = latest balance + imports since; a missing balance is null with a reason", async () => {
    db.goal.findMany.mockResolvedValue([
      goal({ id: "g1", source: "ACCOUNT", accountId: "a-vat", target: "8000.00", account: { id: "a-vat", name: "Business account", earmark: "VAT reserve" } }),
      goal({ id: "g2", source: "ACCOUNT", accountId: "a-none", account: { id: "a-none", name: "Cash", earmark: "x" } }),
    ]);
    const [a, b] = await getGoals("u1", NOW);
    expect(a.current).toBe(4250);
    expect(a.pct).toBeCloseTo(4250 / 8000, 5);
    expect(a.asOf).toBe("2031-09-30");
    expect(a.earmark).toBe("VAT reserve");
    expect(b.current).toBeNull();
    expect(b.status).toBe("no-data");
    expect(b.missing).toMatch(/No balance/);
  });

  it("MANUAL reads the typed amount", async () => {
    db.goal.findMany.mockResolvedValue([goal({ manualAmount: "250.00" })]);
    const [m] = await getGoals("u1", NOW);
    expect(m.current).toBe(250);
    expect(m.remaining).toBe(750);
  });
});
