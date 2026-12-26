/**
 * Input checks: the CSV preview body goes through a
 * zod schema (same answers as before), and the charge picker refuses a malformed
 * id from the query string before Prisma sees it. Prisma is mocked.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({
  category: { findMany: vi.fn() },
  trip: { findFirst: vi.fn() },
  vehicle: { findFirst: vi.fn() },
  transaction: { findMany: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireUserId: vi.fn() }));
const rules = vi.hoisted(() => ({ loadRules: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ requireUserId: auth.requireUserId }));
vi.mock("@/lib/rules", () => ({ loadRules: rules.loadRules }));

import * as preview from "@/app/api/transactions/import/preview/route";
import * as search from "@/app/api/transactions/search/route";
import { IMPORT_PREVIEW_MAX_CHARS, ImportPreviewSchema } from "@/lib/validators";

const post = (body: string) =>
  new NextRequest("http://localhost/api/transactions/import/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
const get = (qs: string) => new NextRequest(`http://localhost/api/transactions/search${qs}`);

beforeEach(() => {
  vi.clearAllMocks();
  auth.requireUserId.mockResolvedValue("user-1");
  rules.loadRules.mockResolvedValue([]);
  db.category.findMany.mockResolvedValue([{ id: "cat-food", name: "Groceries" }]);
  db.trip.findFirst.mockResolvedValue({ id: "t1" });
  db.vehicle.findFirst.mockResolvedValue({ id: "v1" });
  db.transaction.findMany.mockResolvedValue([]);
});

describe("POST /api/transactions/import/preview", () => {
  it("401 without a session", async () => {
    auth.requireUserId.mockResolvedValue(null);
    expect((await preview.POST(post(JSON.stringify({ csv: "a,b" })))).status).toBe(401);
  });

  it("400 for a body that is not JSON", async () => {
    const res = await preview.POST(post("{not json"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("400 'No CSV provided' for a missing, empty or non-string csv — and for a non-object body", async () => {
    for (const body of [{}, { csv: "" }, { csv: 42 }, { csv: null }, { csv: ["a,b"] }, null, [], "csv"]) {
      const res = await preview.POST(post(JSON.stringify(body)));
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toEqual({ error: "No CSV provided" });
    }
    expect(db.category.findMany).not.toHaveBeenCalled();
  });

  it("413 above 2 MB of text, exactly at the limit is still read", async () => {
    const over = await preview.POST(post(JSON.stringify({ csv: "x".repeat(IMPORT_PREVIEW_MAX_CHARS + 1) })));
    expect(over.status).toBe(413);
    expect(await over.json()).toEqual({ error: "File too large (2MB max)" });
    expect(ImportPreviewSchema.safeParse({ csv: "x".repeat(IMPORT_PREVIEW_MAX_CHARS) }).success).toBe(true);
  });

  it("422 when no transaction can be read out of the text", async () => {
    const res = await preview.POST(post(JSON.stringify({ csv: "just some words\nand more words\n" })));
    expect(res.status).toBe(422);
  });

  it("returns reviewable rows for a plain CSV and writes nothing", async () => {
    const csv = "Date,Description,Amount,Category\n2031-01-05,Corner Shop,-12.50,Groceries\n2031-01-06,Refund,3.00,\n";
    const res = await preview.POST(post(JSON.stringify({ csv })));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.rows).toHaveLength(2);
    expect(data.rows[0]).toMatchObject({ merchant: "Corner Shop", amount: 12.5, type: "EXPENSE" });
    // the file's own category column is matched by name when no rule decides
    expect(data.rows[0].suggestedCategoryId).toBe("cat-food");
    expect(data.rows[1].type).toBe("INCOME");
    expect(rules.loadRules).toHaveBeenCalledWith("user-1");
  });
});

describe("GET /api/transactions/search — ids from the query string", () => {
  it("400 for a malformed tripId or vehicleId, before any query", async () => {
    for (const qs of [
      "?tripId=" + encodeURIComponent("t1' OR 1=1"),
      "?tripId=" + encodeURIComponent("../etc"),
      "?vehicleId=" + encodeURIComponent("v 1"),
      "?vehicleId=" + "v".repeat(65),
      "?tripId=t1&vehicleId=" + encodeURIComponent("bad id"),
    ]) {
      const res = await search.GET(get(qs));
      expect(res.status, qs).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid id" });
    }
    expect(db.trip.findFirst).not.toHaveBeenCalled();
    expect(db.vehicle.findFirst).not.toHaveBeenCalled();
    expect(db.transaction.findMany).not.toHaveBeenCalled();
  });

  it("well-formed ids still reach the ownership lookup, scoped to the caller", async () => {
    expect((await search.GET(get("?tripId=t1"))).status).toBe(200);
    expect(db.trip.findFirst.mock.calls[0][0].where).toEqual({ id: "t1", userId: "user-1" });
    expect((await search.GET(get("?vehicleId=clx0abc123_-Z"))).status).toBe(200);
    expect(db.vehicle.findFirst.mock.calls[0][0].where).toEqual({ id: "clx0abc123_-Z", userId: "user-1" });
  });

  it("no id at all is still a plain search", async () => {
    expect((await search.GET(get("?q=hotel"))).status).toBe(200);
    expect(db.trip.findFirst).not.toHaveBeenCalled();
  });
});
