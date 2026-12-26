/**
 * Pension routes: zod on the way in, and every write scoped by userId AND id.
 * Plus one representative CRUD route (trip-costs) for the same write scoping.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({
  pensionEntitlement: {
    create: vi.fn(),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  tripCost: { findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
}));
const auth = vi.hoisted(() => ({ getSession: vi.fn(), requireUserId: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => auth);

import { POST } from "@/app/api/pensions/route";
import { PATCH, DELETE } from "@/app/api/pensions/[id]/route";
import { PATCH as PATCH_COST } from "@/app/api/trip-costs/[id]/route";

const req = (method: string, body?: unknown, raw?: string) =>
  new NextRequest("http://localhost/api/pensions", {
    method,
    headers: { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

// Exactly what PensionClient posts: blanks as "", numbers as numbers.
const form = (over: Record<string, unknown> = {}) => ({
  country: "de",
  provider: "Deutsche Rentenversicherung",
  reference: "",
  periodFrom: "",
  periodTo: "",
  yearsCounted: null,
  monthlyAmount: 612.4,
  currency: "EUR",
  valuedAt: "2018-06-30",
  upliftPct: null,
  pensionAge: 67,
  startDate: "",
  status: "DOCUMENTED",
  sourceDoc: "",
  note: "",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  auth.getSession.mockResolvedValue({ userId: "u1", email: "user@example.com" });
  auth.requireUserId.mockResolvedValue("u1");
  db.pensionEntitlement.create.mockImplementation(async ({ data }) => ({ id: "p1", ...data }));
});

describe("POST /api/pensions", () => {
  it("creates from the form payload — blanks become null, country upper-cased", async () => {
    const res = await POST(req("POST", form()));
    expect(res.status).toBe(201);
    const data = db.pensionEntitlement.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      userId: "u1",
      country: "DE",
      reference: null,
      periodFrom: null,
      note: null,
      pensionAge: 67,
    });
    expect(data.valuedAt).toBeInstanceOf(Date);
  });

  it("400s malformed JSON instead of throwing a 500", async () => {
    const res = await POST(req("POST", undefined, "{not json"));
    expect(res.status).toBe(400);
    expect(db.pensionEntitlement.create).not.toHaveBeenCalled();
  });

  it.each([
    ["a non-enum status", { status: "GUESSED" }],
    ["an unsupported currency", { currency: "XXX" }],
    ["a string amount", { monthlyAmount: "612" }],
    ["a 3-letter country", { country: "DEU" }],
    ["an empty provider", { provider: "" }],
    ["an over-long note", { note: "x".repeat(1001) }],
    ["an impossible date", { valuedAt: "not-a-date" }],
  ])("400s %s", async (_label, over) => {
    const res = await POST(req("POST", form(over)));
    expect(res.status).toBe(400);
    expect(db.pensionEntitlement.create).not.toHaveBeenCalled();
  });

  it("401s without a session", async () => {
    auth.getSession.mockResolvedValue(null);
    expect((await POST(req("POST", form()))).status).toBe(401);
  });

  it("returns a clean 500 when the database write fails", async () => {
    db.pensionEntitlement.create.mockRejectedValue(new Error("relation does not exist"));
    const res = await POST(req("POST", form()));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("relation");
  });
});

describe("PATCH/DELETE /api/pensions/[id]", () => {
  it("writes with userId AND id, then returns the re-read row", async () => {
    db.pensionEntitlement.updateMany.mockResolvedValue({ count: 1 });
    db.pensionEntitlement.findFirst.mockResolvedValue({ id: "p1", provider: "DRV" });
    const res = await PATCH(req("PATCH", { provider: "DRV", note: "" }), ctx("p1"));
    expect(res.status).toBe(200);
    expect((await res.json()).data.id).toBe("p1");
    const call = db.pensionEntitlement.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "p1", userId: "u1" });
    expect(call.data).toEqual({ provider: "DRV", note: null });
  });

  it("404s another user's row — nothing matched the scoped write", async () => {
    db.pensionEntitlement.updateMany.mockResolvedValue({ count: 0 });
    expect((await PATCH(req("PATCH", { provider: "X" }), ctx("theirs"))).status).toBe(404);
  });

  it("400s a blank provider rather than nulling a required column", async () => {
    const res = await PATCH(req("PATCH", { provider: "" }), ctx("p1"));
    expect(res.status).toBe(400);
    expect(db.pensionEntitlement.updateMany).not.toHaveBeenCalled();
  });

  it("deletes with userId AND id and 404s when nothing matched", async () => {
    db.pensionEntitlement.deleteMany.mockResolvedValue({ count: 0 });
    expect((await DELETE(req("DELETE"), ctx("theirs"))).status).toBe(404);
    expect(db.pensionEntitlement.deleteMany).toHaveBeenCalledWith({
      where: { id: "theirs", userId: "u1" },
    });
  });
});

describe("PATCH /api/trip-costs/[id] — representative scoped write", () => {
  it("updates with userId AND id", async () => {
    db.tripCost.findFirst.mockResolvedValue({ id: "c1", userId: "u1" });
    db.tripCost.updateMany.mockResolvedValue({ count: 1 });
    const res = await PATCH_COST(req("PATCH", { amount: 10 }), ctx("c1"));
    expect(res.status).toBe(200);
    expect(db.tripCost.updateMany.mock.calls[0][0].where).toEqual({ id: "c1", userId: "u1" });
  });

  it("404s when the row vanished between the lookup and the write", async () => {
    db.tripCost.findFirst.mockResolvedValue({ id: "c1", userId: "u1" });
    db.tripCost.updateMany.mockResolvedValue({ count: 0 });
    expect((await PATCH_COST(req("PATCH", { amount: 10 }), ctx("c1"))).status).toBe(404);
  });

  it("returns a logged, clean 500 when the write throws", async () => {
    db.tripCost.findFirst.mockResolvedValue({ id: "c1", userId: "u1" });
    db.tripCost.updateMany.mockRejectedValue(new Error("deadlock detected"));
    const res = await PATCH_COST(req("PATCH", { amount: 10 }), ctx("c1"));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("deadlock");
    expect(console.error).toHaveBeenCalled();
  });
});
