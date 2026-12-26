/**
 * First start: nobody has a login yet. The demo is a user of its own; creating the owner's login
 * removes it; a second setup after the first login is refused. Prisma is faked with one in-memory
 * "database" that the transaction callback sees.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  users: [] as { id: string; email: string; role: string; modules?: string[] }[],
  created: {} as Record<string, unknown[]>,
}));

vi.mock("@/lib/auth", () => ({
  hashPassword: vi.fn(async () => "hashed"),
  createSession: vi.fn(async () => undefined),
  deleteSession: vi.fn(async () => undefined),
}));
vi.mock("@/lib/net-worth-data", () => ({ snapshotMonth: vi.fn(async () => ({})) }));
vi.mock("@/lib/prisma", () => {
  const track = (name: string, withId = false) => vi.fn(async (args: { data: unknown }) => {
    (state.created[name] ??= []).push(args.data);
    return withId ? { id: `${name}-${(state.created[name] as unknown[]).length}` } : { count: 1 };
  });
  const tx = {
    $executeRaw: vi.fn(async () => 0),
    user: {
      count: vi.fn(async ({ where }: { where: { role: { not: string } } }) => state.users.filter((u) => u.role !== where.role.not).length),
      deleteMany: vi.fn(async () => { state.users = state.users.filter((u) => u.role !== "demo"); }),
      findUnique: vi.fn(async ({ where }: { where: { email: string } }) => state.users.find((u) => u.email === where.email) ?? null),
      create: vi.fn(async ({ data }: { data: { email: string; role?: string; modules?: string[] } }) => {
        const u = { id: `u${state.users.length + 1}`, email: data.email, role: data.role ?? "admin", modules: data.modules };
        state.users.push(u);
        return u;
      }),
      update: vi.fn(async () => ({})),
    },
    category: { create: vi.fn(async ({ data }: { data: { name: string } }) => ({ id: `cat-${data.name}` })) },
    account: { create: vi.fn(async ({ data }: { data: { name: string; company: string | null } }) => { (state.created.account ??= []).push(data); return { id: `acc-${data.name}` }; }) },
    vehicle: { create: track("vehicle", true) },
    trip: { create: track("trip", true) },
    move: { create: track("move") },
    sale: { create: track("sale") },
    pensionEntitlement: { createMany: track("pension") },
    netWorthItem: { createMany: track("netWorthItem") },
    txnRule: { create: track("rule") },
    transaction: { createMany: track("transaction") },
    recurringRule: { createMany: track("recurring") },
    accountBalance: { createMany: track("balance") },
    goal: { create: track("goal") },
  };
  return { prisma: { ...tx, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { createOwner, needsSetup, openDemo, SetupDoneError } from "@/lib/setup";
import { POST } from "@/app/api/setup/route";

beforeEach(() => {
  state.users = [];
  state.created = {};
});

describe("first start", () => {
  it("needs setup until a real login exists; the demo does not count", async () => {
    expect(await needsSetup()).toBe(true);
    await openDemo(new Date("2031-12-19T10:00:00Z"));
    expect(await needsSetup()).toBe(true);
    await createOwner("me@example.com", "twelve chars!");
    expect(await needsSetup()).toBe(false);
  });

  it("fills every optional page of the demo", async () => {
    await openDemo(new Date("2031-12-19T10:00:00Z"));
    const demo = state.users[0];
    expect(demo.role).toBe("demo");
    expect(demo.modules).toHaveLength(8);
    for (const key of ["vehicle", "trip", "move", "sale", "pension", "netWorthItem", "rule", "goal", "recurring", "transaction"]) {
      expect(state.created[key]?.length, key).toBeGreaterThan(0);
    }
    expect((state.created.account as { company: string | null }[]).some((a) => a.company)).toBe(true); // the business page
  });

  it("opens the same demo again instead of making a second one", async () => {
    const a = await openDemo(new Date("2031-12-19T10:00:00Z"));
    const b = await openDemo(new Date("2031-12-19T10:00:00Z"));
    expect(b.id).toBe(a.id);
    expect(state.users).toHaveLength(1);
  });

  it("deletes the demo when the owner creates a login", async () => {
    await openDemo(new Date("2031-12-19T10:00:00Z"));
    await createOwner("Me@Example.com", "twelve chars!");
    expect(state.users.map((u) => u.role)).toEqual(["admin"]);
    expect(state.users[0].email).toBe("me@example.com");
  });

  it("refuses a second setup once the owner exists", async () => {
    await createOwner("me@example.com", "twelve chars!");
    await expect(createOwner("other@example.com", "twelve chars!")).rejects.toBeInstanceOf(SetupDoneError);
    await expect(openDemo()).rejects.toBeInstanceOf(SetupDoneError);
  });
});

describe("POST /api/setup", () => {
  const req = (body: object) => new NextRequest("http://localhost/api/setup", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) });

  it("opens the demo", async () => {
    expect((await POST(req({ mode: "demo" }))).status).toBe(200);
  });
  it("creates the owner, then answers 409", async () => {
    expect((await POST(req({ mode: "own", email: "me@example.com", password: "twelve chars!" }))).status).toBe(200);
    expect((await POST(req({ mode: "own", email: "x@example.com", password: "twelve chars!" }))).status).toBe(409);
  });
  it("rejects a short password", async () => {
    expect((await POST(req({ mode: "own", email: "me@example.com", password: "short" }))).status).toBe(400);
  });
});
