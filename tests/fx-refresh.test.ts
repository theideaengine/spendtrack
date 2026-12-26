/**
 * The ECB auto-refresh the (app) layout fires without awaiting it: refreshes
 * only when the table is > 3 business days behind, one attempt per 6 hours, and a
 * failed fetch only records an error (the dashboard chip reads it), never throws.
 * It also reaches back to the oldest transaction, once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  fxRate: { aggregate: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), createMany: vi.fn() },
  transaction: { aggregate: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/logger", () => ({ logError: vi.fn() }));

import { ECB_REFRESH_COOLDOWN_MS, ecbRefreshState, maybeRefreshEcb, resetEcbRefreshForTests } from "@/lib/fx";

// One listed currency and one the app has no rate for (the Croatian kuna).
const XML =
  `<Cube><Cube time='2031-10-16'><Cube currency='USD' rate='1.17'/></Cube>` +
  `<Cube time='2022-05-02'><Cube currency='USD' rate='1.05'/><Cube currency='HRK' rate='7.56'/></Cube>` +
  `<Cube time='2010-05-03'><Cube currency='USD' rate='1.32'/></Cube></Cube>`;
/** What `aggregate` answers: the stored rates run from `min` to `max`. */
const stored = (min: string, max: string) => ({
  _min: { date: new Date(min + "T00:00:00Z") },
  _max: { date: new Date(max + "T00:00:00Z") },
});
const fetchMock = vi.fn();

beforeEach(() => {
  resetEcbRefreshForTests();
  vi.clearAllMocks();
  db.fxRate.findMany.mockResolvedValue([]);
  db.fxRate.createMany.mockResolvedValue({ count: 1 });
  db.transaction.aggregate.mockResolvedValue({ _min: { date: null } });
  db.$transaction.mockResolvedValue([]);
  db.fxRate.upsert.mockReturnValue({});
  fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => XML });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const MON = new Date("2031-10-19T10:00:00Z");

describe("maybeRefreshEcb", () => {
  it("does not fetch while the rates are fresh", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-06-15", "2031-10-16"));
    await maybeRefreshEcb(MON);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ecbRefreshState().gapDays).toBe(1);
  });

  it("fetches the daily feed for a 4-day gap and the 90-day history for a longer one", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-06-15", "2031-10-13")); // Tue → Mon = 4
    await maybeRefreshEcb(MON);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("eurofxref-daily.xml");

    resetEcbRefreshForTests();
    fetchMock.mockClear();
    db.fxRate.aggregate.mockResolvedValue(stored("2031-06-15", "2031-09-30"));
    await maybeRefreshEcb(MON);
    expect(String(fetchMock.mock.calls[0][0])).toContain("hist-90d");
  });

  it("backfills an empty table from the 90-day history", async () => {
    db.fxRate.aggregate.mockResolvedValue({ _max: { date: null }, _min: { date: null } });
    await maybeRefreshEcb(MON);
    expect(String(fetchMock.mock.calls[0][0])).toContain("hist-90d");
  });

  it("records a failure instead of throwing, and waits out the 6 h cooldown", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-06-15", "2031-09-30"));
    fetchMock.mockRejectedValue(new Error("getaddrinfo ENOTFOUND www.ecb.europa.eu"));
    await expect(maybeRefreshEcb(MON)).resolves.toBeUndefined();
    expect(ecbRefreshState().lastError).toContain("ENOTFOUND");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await maybeRefreshEcb(new Date(MON.getTime() + 60 * 60_000)); // 1 h later: still cooling down
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await maybeRefreshEcb(new Date(MON.getTime() + ECB_REFRESH_COOLDOWN_MS + 1));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("is single-flight: concurrent page views share one check", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-06-15", "2031-09-30"));
    await Promise.all([maybeRefreshEcb(MON), maybeRefreshEcb(MON), maybeRefreshEcb(MON)]);
    expect(db.fxRate.aggregate).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears the error after a successful fetch", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-06-15", "2031-09-30"));
    await maybeRefreshEcb(MON);
    expect(ecbRefreshState().lastError).toBeNull();
    expect(ecbRefreshState().latest).toBe("2031-10-16");
  });

  it("loads the full history back to the oldest transaction, only days and currencies it needs", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-07-15", "2031-10-16")); // fresh, but starts in July
    db.transaction.aggregate.mockResolvedValue({ _min: { date: new Date("2022-05-04T00:00:00Z") } });
    await maybeRefreshEcb(MON);
    expect(String(fetchMock.mock.calls[0][0])).toContain("eurofxref-hist.xml");
    const rows = db.fxRate.createMany.mock.calls.flatMap((c) => c[0].data);
    expect(rows.map((r: { currency: string; date: Date }) => `${r.currency} ${r.date.toISOString().slice(0, 10)}`)).toEqual([
      "USD 2031-10-16",
      "USD 2022-05-02",
    ]);
  });

  it("asks for the same history once, and again when older statements are imported, without waiting 6 hours", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-07-15", "2031-10-16"));
    db.transaction.aggregate.mockResolvedValue({ _min: { date: new Date("2022-05-04T00:00:00Z") } });
    await maybeRefreshEcb(MON);
    await maybeRefreshEcb(new Date(MON.getTime() + 11 * 60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    db.transaction.aggregate.mockResolvedValue({ _min: { date: new Date("2010-05-10T00:00:00Z") } });
    await maybeRefreshEcb(new Date(MON.getTime() + 22 * 60_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("waits out the cooldown after a failed history fetch", async () => {
    db.fxRate.aggregate.mockResolvedValue(stored("2031-07-15", "2031-10-16"));
    db.transaction.aggregate.mockResolvedValue({ _min: { date: new Date("2022-05-04T00:00:00Z") } });
    fetchMock.mockRejectedValue(new Error("no network"));
    await maybeRefreshEcb(MON);
    await maybeRefreshEcb(new Date(MON.getTime() + 60 * 60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await maybeRefreshEcb(new Date(MON.getTime() + ECB_REFRESH_COOLDOWN_MS + 1));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
