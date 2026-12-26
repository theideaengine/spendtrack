/**
 * POST /api/transactions/import/statement: the parser sidecar is faked. A statement that does not add up to
 * what it prints is refused with 422 and no rows, so nothing of it reaches the review table.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({ category: { findMany: vi.fn() } }));
const auth = vi.hoisted(() => ({ requireUserId: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ requireUserId: auth.requireUserId }));
vi.mock("@/lib/rules", () => ({ loadRules: vi.fn().mockResolvedValue([]) }));

import { POST } from "@/app/api/transactions/import/statement/route";

const upload = () => {
  const form = new FormData();
  form.append("file", new File(["x"], "statement.csv", { type: "text/csv" }));
  return new NextRequest("http://localhost/api/transactions/import/statement", { method: "POST", body: form });
};
const parser = (body: object, status = 200) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
const rows = [
  { Date: "2031-07-01", Merchant: "Shop", Amount: -60, Currency: "EUR" },
  { Date: "2031-07-02", Merchant: "Cafe", Amount: -40, Currency: "EUR" },
  { Date: "2031-07-03", Merchant: "Pay", Amount: 250.5, Currency: "EUR" },
];

beforeEach(() => {
  vi.clearAllMocks();
  auth.requireUserId.mockResolvedValue("user-1");
  db.category.findMany.mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe("statement import route", () => {
  it("returns the rows of a statement that matches its printed totals", async () => {
    parser({ format: "x", label: "Example", account: null, rows, validation: { checked: true, ok: true, out: 100, in: 250.5, statementOut: 100, statementIn: 250.5 } });
    const res = await POST(upload());
    expect(res.status).toBe(200);
    expect((await res.json()).rows).toHaveLength(3);
  });

  it("refuses a statement that is one cent off, even when the parser says ok", async () => {
    parser({ format: "x", label: "Example", account: null, rows, validation: { checked: true, ok: true, out: 100, in: 250.5, statementOut: 100.01, statementIn: 250.5 } });
    const res = await POST(upload());
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.blocked).toBe(true);
    expect(body.rows).toEqual([]);
    expect(body.error).toContain("Money out: the statement prints 100.01, the rows add up to 100.00, a gap of 0.01.");
  });

  it("refuses a broken running balance", async () => {
    parser({ format: "revolut_csv", label: "Example", account: null, rows, validation: { checked: true, ok: false, chainBreak: { date: "2031-07-02", printed: 50, expected: 40 } } });
    const res = await POST(upload());
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("a gap of 10.00");
  });

  it("still returns a file that prints no totals", async () => {
    parser({ format: "trading212_csv", label: "Example", account: null, rows, validation: { checked: false, ok: null, out: 100, in: 250.5 } });
    const res = await POST(upload());
    expect(res.status).toBe(200);
    expect((await res.json()).validation.checked).toBe(false);
  });

  it("needs a signed-in user", async () => {
    auth.requireUserId.mockResolvedValue(null);
    expect((await POST(upload())).status).toBe(401);
  });
});
