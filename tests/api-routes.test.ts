/**
 * Contract tests for the CRUD API handlers.
 *
 * These exist mainly to hold three invariants that a refactor can quietly break
 * and that nothing else in the app would notice:
 *
 *   1. every handler refuses an unauthenticated caller,
 *   2. every handler scopes its lookup by `userId` — otherwise one account's id
 *      reaches another's row (there is one user today; that is not a reason to
 *      let the query be wrong),
 *   3. a foreign-key body field (categoryId, accountId, tripId, saleId) is
 *      checked against the caller's own rows before it is written.
 *
 * Prisma is mocked: these test the handler's decisions, not the database.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => {
  const model = () => ({
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    count: vi.fn(),
  });
  return {
    trip: model(),
    tripCost: model(),
    transaction: model(),
    account: model(),
    category: model(),
    recurringRule: model(),
    sale: model(),
    saleCost: model(),
    pensionEntitlement: model(),
    merchantRule: model(),
    txnRule: model(),
    ruleApplyLog: model(),
    transactionSplit: model(),
    user: model(),
    session: model(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  };
});

const auth = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({
  requireUserId: auth.requireUserId,
  getSession: auth.getSession,
}));

import * as trips from "@/app/api/trips/route";
import * as tripById from "@/app/api/trips/[id]/route";
import * as tripCosts from "@/app/api/trip-costs/route";
import * as tripCostById from "@/app/api/trip-costs/[id]/route";
import * as txns from "@/app/api/transactions/route";
import * as txnById from "@/app/api/transactions/[id]/route";
import * as txnSearch from "@/app/api/transactions/search/route";
import * as accounts from "@/app/api/accounts/route";
import * as accountById from "@/app/api/accounts/[id]/route";
import * as categories from "@/app/api/categories/route";
import * as categoryById from "@/app/api/categories/[id]/route";
import * as recurring from "@/app/api/recurring/route";
import * as recurringById from "@/app/api/recurring/[id]/route";
import * as sales from "@/app/api/sales/route";
import * as saleById from "@/app/api/sales/[id]/route";
import * as saleCosts from "@/app/api/sale-costs/route";
import * as saleCostById from "@/app/api/sale-costs/[id]/route";
import * as pensions from "@/app/api/pensions/route";
import * as health from "@/app/api/health/route";

const USER = "user-1";

function post(url: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
function patch(url: string, body: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
function get(url: string) {
  return new NextRequest(`http://localhost${url}`);
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  auth.requireUserId.mockResolvedValue(USER);
  auth.getSession.mockResolvedValue({ userId: USER, email: "n@example.com" });
  for (const key of Object.keys(db) as (keyof typeof db)[]) {
    const m = db[key];
    if (typeof m === "object" && m !== null) {
      const model = m as Record<string, ReturnType<typeof vi.fn>>;
      model.create?.mockResolvedValue({ id: "new-id" });
      model.findFirst?.mockResolvedValue({ id: "row-1" });
      model.findMany?.mockResolvedValue([]);
      model.findUnique?.mockResolvedValue(null);
      model.update?.mockResolvedValue({ id: "row-1" });
      model.updateMany?.mockResolvedValue({ count: 1 });
      model.delete?.mockResolvedValue({ id: "row-1" });
      model.deleteMany?.mockResolvedValue({ count: 1 });
      model.count?.mockResolvedValue(0);
    }
  }
  db.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
});

// Accounts and categories run a duplicate-NAME check through the same
// `findFirst` the ownership lookup uses, so the blanket "a row exists" default
// reads as a name clash. These prime the sequence the handler actually makes.
const noDupe = (m: { findFirst: ReturnType<typeof vi.fn> }) => () =>
  m.findFirst.mockResolvedValue(null);
const ownedNoDupe = (m: { findFirst: ReturnType<typeof vi.fn> }) => () =>
  m.findFirst.mockResolvedValueOnce({ id: "row-1" }).mockResolvedValueOnce(null);

// Every authenticated handler, paired with a request that would otherwise work.
const AUTHED: [string, () => Promise<Response>, (() => void)?][] = [
  ["POST /trips", () => trips.POST(post("/api/trips", { name: "x" }))],
  ["PATCH /trips/[id]", () => tripById.PATCH(patch("/api/trips/1", { name: "x" }), ctx("1"))],
  ["DELETE /trips/[id]", () => tripById.DELETE(get("/api/trips/1"), ctx("1"))],
  ["POST /trip-costs", () => tripCosts.POST(post("/api/trip-costs", { tripId: "t1", label: "x", amount: 1 }))],
  ["PATCH /trip-costs/[id]", () => tripCostById.PATCH(patch("/api/trip-costs/1", { label: "x" }), ctx("1"))],
  ["DELETE /trip-costs/[id]", () => tripCostById.DELETE(get("/api/trip-costs/1"), ctx("1"))],
  ["POST /transactions", () => txns.POST(post("/api/transactions", { amount: 1, date: "2031-08-30", merchant: "m" }))],
  ["PATCH /transactions/[id]", () => txnById.PATCH(patch("/api/transactions/1", { merchant: "m" }), ctx("1"))],
  ["DELETE /transactions/[id]", () => txnById.DELETE(get("/api/transactions/1"), ctx("1"))],
  ["GET /transactions/search", () => txnSearch.GET(get("/api/transactions/search"))],
  ["POST /accounts", () => accounts.POST(post("/api/accounts", { name: "Revolut" })), noDupe(db.account)],
  ["PATCH /accounts/[id]", () => accountById.PATCH(patch("/api/accounts/1", { name: "R" }), ctx("1")), ownedNoDupe(db.account)],
  ["DELETE /accounts/[id]", () => accountById.DELETE(get("/api/accounts/1"), ctx("1"))],
  ["POST /categories", () => categories.POST(post("/api/categories", { name: "Food" })), noDupe(db.category)],
  ["PATCH /categories/[id]", () => categoryById.PATCH(patch("/api/categories/1", { name: "F" }), ctx("1")), ownedNoDupe(db.category)],
  ["DELETE /categories/[id]", () => categoryById.DELETE(get("/api/categories/1"), ctx("1"))],
  ["POST /recurring", () => recurring.POST(post("/api/recurring", { merchant: "Rent", amount: 1, nextDate: "2031-09-01" }))],
  ["PATCH /recurring/[id]", () => recurringById.PATCH(patch("/api/recurring/1", { merchant: "R" }), ctx("1"))],
  ["DELETE /recurring/[id]", () => recurringById.DELETE(get("/api/recurring/1"), ctx("1"))],
  ["POST /sales", () => sales.POST(post("/api/sales", { name: "Seaville" }))],
  ["PATCH /sales/[id]", () => saleById.PATCH(patch("/api/sales/1", { name: "V" }), ctx("1"))],
  ["DELETE /sales/[id]", () => saleById.DELETE(get("/api/sales/1"), ctx("1"))],
  ["POST /sale-costs", () => saleCosts.POST(post("/api/sale-costs", { saleId: "s1", label: "Fee", amount: 1 }))],
  ["PATCH /sale-costs/[id]", () => saleCostById.PATCH(patch("/api/sale-costs/1", { label: "F" }), ctx("1"))],
  ["DELETE /sale-costs/[id]", () => saleCostById.DELETE(get("/api/sale-costs/1"), ctx("1"))],
];

describe("authentication", () => {
  it.each(AUTHED)("%s returns 401 with no session", async (_name, call) => {
    auth.requireUserId.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
  });

  it("pensions GET/POST return 401 with no session", async () => {
    auth.getSession.mockResolvedValue(null);
    expect((await pensions.GET()).status).toBe(401);
    expect((await pensions.POST(post("/api/pensions", {}))).status).toBe(401);
  });

  it.each(AUTHED)("%s succeeds when authenticated", async (_name, call, setup) => {
    setup?.();
    const res = await call();
    expect(res.status).toBeLessThan(400);
  });
});

describe("duplicate names", () => {
  it("409s a second account with the same name", async () => {
    db.account.findFirst.mockResolvedValue({ id: "existing" });
    const res = await accounts.POST(post("/api/accounts", { name: "Revolut" }));
    expect(res.status).toBe(409);
    expect(db.account.create).not.toHaveBeenCalled();
  });

  it("409s a second category with the same name", async () => {
    db.category.findFirst.mockResolvedValue({ id: "existing" });
    const res = await categories.POST(post("/api/categories", { name: "Food" }));
    expect(res.status).toBe(409);
    expect(db.category.create).not.toHaveBeenCalled();
  });
});

describe("ownership scoping", () => {
  it("scopes a trip update by userId, not id alone", async () => {
    await tripById.PATCH(patch("/api/trips/t1", { name: "Lisbon" }), ctx("t1"));
    expect(db.trip.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "t1", userId: USER } }),
    );
  });

  it("404s a trip that belongs to somebody else", async () => {
    db.trip.findFirst.mockResolvedValue(null);
    const res = await tripById.PATCH(patch("/api/trips/t1", { name: "x" }), ctx("t1"));
    expect(res.status).toBe(404);
    expect(db.trip.update).not.toHaveBeenCalled();
  });

  it("scopes a transaction delete by userId", async () => {
    await txnById.DELETE(get("/api/transactions/x1"), ctx("x1"));
    expect(db.transaction.deleteMany).toHaveBeenCalledWith({
      where: { id: "x1", userId: USER },
    });
  });

  it("404s a delete that matched nothing", async () => {
    db.transaction.deleteMany.mockResolvedValue({ count: 0 });
    const res = await txnById.DELETE(get("/api/transactions/x1"), ctx("x1"));
    expect(res.status).toBe(404);
  });
});

describe("foreign keys are checked against the caller's own rows", () => {
  it("rejects a cost line pointing at a trip the user does not own", async () => {
    db.trip.findFirst.mockResolvedValue(null);
    const res = await tripCosts.POST(
      post("/api/trip-costs", { tripId: "someone-elses", label: "Hotel", amount: 100 }),
    );
    expect(res.status).toBe(400);
    expect(db.tripCost.create).not.toHaveBeenCalled();
  });

  it("rejects a sale cost pointing at a sale the user does not own", async () => {
    db.sale.findFirst.mockResolvedValue(null);
    const res = await saleCosts.POST(
      post("/api/sale-costs", { saleId: "not-mine", label: "Fee", amount: 10 }),
    );
    expect(res.status).toBe(400);
    expect(db.saleCost.create).not.toHaveBeenCalled();
  });

  it("rejects tagging a charge to a trip the user does not own", async () => {
    db.transaction.findFirst.mockResolvedValue({ id: "x1", merchant: "Hotel" });
    db.trip.findFirst.mockResolvedValue(null);
    const res = await txnById.PATCH(
      patch("/api/transactions/x1", { tripId: "not-mine" }),
      ctx("x1"),
    );
    expect(res.status).toBe(400);
    expect(db.transaction.updateMany).not.toHaveBeenCalled();
  });

  it("rejects an unknown category on a transaction", async () => {
    db.transaction.findFirst.mockResolvedValue({ id: "x1", merchant: "Hotel" });
    db.category.findFirst.mockResolvedValue(null);
    const res = await txnById.PATCH(
      patch("/api/transactions/x1", { categoryId: "nope" }),
      ctx("x1"),
    );
    expect(res.status).toBe(400);
  });
});

describe("holiday linking", () => {
  beforeEach(() => {
    db.transaction.findFirst.mockResolvedValue({ id: "x1", merchant: "Hotel" });
  });

  it("writes the trip tag and the accrual date together", async () => {
    await txnById.PATCH(
      patch("/api/transactions/x1", {
        tripId: "t1",
        accrualDate: "2031-10-21",
      }),
      ctx("x1"),
    );
    expect(db.transaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tripId: "t1",
          accrualDate: new Date("2031-10-21"),
        }),
      }),
    );
  });

  it("unlinks on an explicit null without touching the charge date", async () => {
    await txnById.PATCH(patch("/api/transactions/x1", { tripId: null }), ctx("x1"));
    const data = db.transaction.updateMany.mock.calls[0][0].data;
    expect(data.tripId).toBeNull();
    expect(data.date).toBeUndefined();
  });

  it("never lets a trip tag rewrite the charge date", async () => {
    await txnById.PATCH(
      patch("/api/transactions/x1", { tripId: "t1", accrualDate: "2031-10-21" }),
      ctx("x1"),
    );
    expect(db.transaction.updateMany.mock.calls[0][0].data.date).toBeUndefined();
  });
});

describe("charge picker", () => {
  it("offers only charges that are unlinked or already on this trip", async () => {
    await txnSearch.GET(get("/api/transactions/search?tripId=t1&q=hotel"));
    const where = db.transaction.findMany.mock.calls[0][0].where;
    expect(where.userId).toBe(USER);
    expect(where.AND[0]).toEqual({ OR: [{ tripId: null }, { tripId: "t1" }] });
  });

  it("reads a bare number as an amount as well as a merchant string", async () => {
    await txnSearch.GET(get("/api/transactions/search?q=123.45"));
    const search = db.transaction.findMany.mock.calls[0][0].where.AND[1];
    // A string, not a float: a DECIMAL(12,2) column never reliably equals a JS number.
    expect(search.OR).toContainEqual({ amount: "123.45" });
  });

  it("matches 84.35 exactly — the float that silently found nothing", async () => {
    await txnSearch.GET(get("/api/transactions/search?q=84,35"));
    const search = db.transaction.findMany.mock.calls[0][0].where.AND[1];
    expect(search.OR).toContainEqual({ amount: "84.35" });
  });

  it("does not search by amount for a non-numeric query", async () => {
    await txnSearch.GET(get("/api/transactions/search?q=hotel"));
    const search = db.transaction.findMany.mock.calls[0][0].where.AND[1];
    expect(search.OR).toHaveLength(1);
  });

  it("rejects a tripId the user does not own", async () => {
    db.trip.findFirst.mockResolvedValue(null);
    const res = await txnSearch.GET(get("/api/transactions/search?tripId=nope"));
    expect(res.status).toBe(400);
  });

  it("caps the page size however large the caller asks for", async () => {
    await txnSearch.GET(get("/api/transactions/search?limit=9999"));
    expect(db.transaction.findMany.mock.calls[0][0].take).toBe(100);
  });

  it("falls back to the default page size for a nonsense limit", async () => {
    await txnSearch.GET(get("/api/transactions/search?limit=abc"));
    expect(db.transaction.findMany.mock.calls[0][0].take).toBe(40);
  });
});

describe("validation", () => {
  it("rejects a trip with no name", async () => {
    const res = await trips.POST(post("/api/trips", {}));
    expect(res.status).toBe(400);
  });

  it("rejects an end date before the start date", async () => {
    const res = await trips.POST(
      post("/api/trips", {
        name: "Lisbon",
        startDate: "2031-10-25",
        endDate: "2031-10-21",
      }),
    );
    expect(res.status).toBe(400);
  });

  // Negative (refund / chargeback) and 0 (a line kept for the record) are valid
  // trip-cost amounts since 2031-09-11; only non-numbers and absurd sizes are rejected.
  it("rejects a non-numeric or out-of-range cost amount", async () => {
    expect(
      (await tripCosts.POST(post("/api/trip-costs", { tripId: "t1", label: "x", amount: "12" })))
        .status,
    ).toBe(400);
    expect(
      (await tripCosts.POST(post("/api/trip-costs", { tripId: "t1", label: "x", amount: -1e11 })))
        .status,
    ).toBe(400);
  });

  it("rejects a malformed JSON body", async () => {
    const req = new NextRequest("http://localhost/api/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    expect((await trips.POST(req)).status).toBe(400);
  });

  it("defaults a new trip to WORK so /travel keeps its trips", async () => {
    await trips.POST(post("/api/trips", { name: "Lisbon onsite" }));
    expect(db.trip.create.mock.calls[0][0].data.kind).toBe("WORK");
  });

  it("stores a holiday under HOLIDAY with its own fields", async () => {
    await trips.POST(
      post("/api/trips", {
        kind: "HOLIDAY",
        name: "Lisbon",
        travellers: 2,
        datesTentative: true,
        budget: 1200,
      }),
    );
    expect(db.trip.create.mock.calls[0][0].data).toMatchObject({
      kind: "HOLIDAY",
      travellers: 2,
      datesTentative: true,
      budget: 1200,
    });
  });
});

describe("editing a row in a rated currency outside the manual seven", () => {
  // The edit dialog always sends the row's own currency back. A TRY / PLN / CZK row (rated in
  // currency.ts, imported from a statement) used to get "Validation failed" on ANY edit.
  it("accepts PATCH with currency TRY and upper-cases a lower-case code", async () => {
    const res = await txnById.PATCH(patch("/api/transactions/1", { currency: "try", note: "x" }), ctx("1"));
    expect(res.status).toBe(200);
    expect(db.transaction.updateMany.mock.calls[0][0].data.currency).toBe("TRY");
  });

  it("still refuses a code with no EUR rate (it would be counted 1:1 as euro)", async () => {
    const res = await txnById.PATCH(patch("/api/transactions/1", { currency: "XYZ" }), ctx("1"));
    expect(res.status).toBe(400);
    expect(db.transaction.updateMany).not.toHaveBeenCalled();
  });
});

describe("recurring rule end date", () => {
  const finished = { id: "row-1", nextDate: new Date(Date.UTC(2031, 8, 1)), endDate: new Date(Date.UTC(2031, 7, 31)) };
  it("a rule whose last payment was logged (nextDate rolled past endDate) stays editable when the dates are echoed back unchanged", async () => {
    db.recurringRule.findFirst.mockResolvedValue(finished);
    const res = await recurringById.PATCH(
      patch("/api/recurring/1", { nextDate: "2031-09-01", endDate: "2031-08-31", active: false }),
      ctx("1"),
    );
    expect(res.status).toBe(200);
  });
  it("still refuses an end date moved to before the next date", async () => {
    db.recurringRule.findFirst.mockResolvedValue(finished);
    const res = await recurringById.PATCH(patch("/api/recurring/1", { endDate: "2031-08-15" }), ctx("1"));
    expect(res.status).toBe(400);
  });
});

describe("deleting an account or category must not re-scope money", () => {
  it("refuses to delete a business account that still has transactions (they would turn Private)", async () => {
    db.account.findFirst.mockResolvedValue({ company: "Studio Two" });
    db.transaction.count.mockResolvedValue(204);
    const res = await accountById.DELETE(get("/api/accounts/1"), ctx("1"));
    expect(res.status).toBe(409);
    expect(db.account.deleteMany).not.toHaveBeenCalled();
  });

  it("still deletes an empty business account and a personal one", async () => {
    db.account.findFirst.mockResolvedValue({ company: "Studio One" });
    db.transaction.count.mockResolvedValue(0);
    expect((await accountById.DELETE(get("/api/accounts/1"), ctx("1"))).status).toBe(200);
    db.account.findFirst.mockResolvedValue({ company: null });
    db.transaction.count.mockResolvedValue(50);
    expect((await accountById.DELETE(get("/api/accounts/1"), ctx("1"))).status).toBe(200);
  });

  it("refuses to delete an excluded-from-totals category that holds rows (they would become spend)", async () => {
    db.category.findFirst.mockResolvedValue({ excludeFromTotals: true });
    db.transaction.count.mockResolvedValue(900);
    const res = await categoryById.DELETE(get("/api/categories/1"), ctx("1"));
    expect(res.status).toBe(409);
    expect(db.category.deleteMany).not.toHaveBeenCalled();
  });

  it("still deletes an ordinary category", async () => {
    db.category.findFirst.mockResolvedValue({ excludeFromTotals: false });
    db.transaction.count.mockResolvedValue(30);
    expect((await categoryById.DELETE(get("/api/categories/1"), ctx("1"))).status).toBe(200);
  });
});

describe("health", () => {
  it("is ok while the database answers", async () => {
    const res = await health.GET();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      status: "ok",
      database: "up",
    });
  });

  it("is 503 degraded when the database does not — a check that cannot fail is not a check", async () => {
    db.$queryRaw.mockRejectedValue(new Error("connection refused"));
    const res = await health.GET();
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({
      status: "degraded",
      database: "down",
    });
  });

  it("never leaks why the database is down", async () => {
    db.$queryRaw.mockRejectedValue(new Error("password authentication failed for user"));
    const body = JSON.stringify(await (await health.GET()).json());
    expect(body).not.toContain("password");
  });
});

describe("a PATCH that moves one date must not cross the stored other one", () => {
  it("trip: moving only the end date before the stored start is refused, an in-order move is saved", async () => {
    db.trip.findFirst.mockResolvedValue({ id: "row-1", startDate: new Date(Date.UTC(2031, 9, 10)), endDate: new Date(Date.UTC(2031, 9, 14)) });
    const bad = await tripById.PATCH(patch("/api/trips/1", { endDate: "2031-10-05" }), ctx("1"));
    expect(bad.status).toBe(400);
    expect(db.trip.updateMany).not.toHaveBeenCalled();
    const ok = await tripById.PATCH(patch("/api/trips/1", { endDate: "2031-10-20" }), ctx("1"));
    expect(ok.status).toBe(200);
    // moving only the start past the stored end is the same error
    const bad2 = await tripById.PATCH(patch("/api/trips/1", { startDate: "2031-10-15" }), ctx("1"));
    expect(bad2.status).toBe(400);
    // clearing one side is always fine
    const cleared = await tripById.PATCH(patch("/api/trips/1", { endDate: null }), ctx("1"));
    expect(cleared.status).toBe(200);
  });
  it("sale: completion before the stored start is refused", async () => {
    db.sale.findFirst.mockResolvedValue({ id: "row-1", startDate: new Date(Date.UTC(2031, 6, 1)), completionDate: null });
    const bad = await saleById.PATCH(patch("/api/sales/1", { completionDate: "2031-06-30" }), ctx("1"));
    expect(bad.status).toBe(400);
    expect(db.sale.updateMany).not.toHaveBeenCalled();
    const ok = await saleById.PATCH(patch("/api/sales/1", { completionDate: "2031-07-01" }), ctx("1"));
    expect(ok.status).toBe(200);
  });
});

