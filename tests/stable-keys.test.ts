/** A default category keeps its identity when renamed, and the migration finds the existing ones in every language. */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transaction: { findMany: vi.fn() },
  category: { findMany: vi.fn(), create: vi.fn() },
  recurringRule: { findMany: vi.fn() },
  account: { findMany: vi.fn() },
  user: { findFirst: vi.fn() },
  fxRate: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { slugToCategoryId } from "@/lib/categorise";
import { createDefaultCategories, DEFAULT_CATEGORIES, isDefaultCategory } from "@/lib/default-categories";
import { getBusinessOverview } from "@/lib/finance";
import { inEveryLanguage } from "@/lib/language";

const sql = readFileSync("prisma/migrations/0003_stable_keys/migration.sql", "utf8");
const statements = sql.replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
const backfill = [...sql.matchAll(/\('(\w+)', '((?:[^']|'')+)'\)/g)].map((m) => [m[2].replace(/''/g, "'"), m[1]]);

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [db.transaction, db.category, db.recurringRule, db.account, db.fxRate]) m.findMany.mockResolvedValue([]);
  db.user.findFirst.mockResolvedValue(null);
});

describe("migration 0003", () => {
  it("only adds empty-allowed columns and fills them", () => {
    expect(statements.map((s) => s.split(/\s+/)[0])).toEqual(["ALTER", "ALTER", "UPDATE", "UPDATE"]);
    expect(sql).not.toMatch(/\b(DROP|DELETE|TRUNCATE|NOT NULL)\b/);
  });
  it("knows every default category by its name in every language, and no name twice", () => {
    const keys = new Map(backfill as [string, string][]);
    for (const c of DEFAULT_CATEGORIES) for (const name of inEveryLanguage(c.name)) expect(keys.get(name), name).toBe(c.slug);
    expect(keys.size).toBe(backfill.length);
  });
});

describe("a default category", () => {
  it("is created with its key", async () => {
    db.category.create.mockImplementation(async ({ data }: { data: { defaultKey: string } }) => ({ id: data.defaultKey }));
    await createDefaultCategories(db as never, "u");
    expect(db.category.create.mock.calls.map((c) => c[0].data.defaultKey)).toEqual(DEFAULT_CATEGORIES.map((c) => c.slug));
  });

  it("is still found after a rename", () => {
    const renamed = { id: "a", name: "Food", defaultKey: "groceries" };
    expect(slugToCategoryId("groceries", [{ id: "b", name: "Groceries", defaultKey: null }, renamed])).toBe("a");
    expect(isDefaultCategory({ name: "Moves", defaultKey: "transfers" }, "transfers", ["Transfers"])).toBe(true);
    expect(isDefaultCategory({ name: "Transfers", defaultKey: null }, "transfers", ["Transfers"])).toBe(true);
    expect(isDefaultCategory({ name: "Transfers", defaultKey: "savings" }, "transfers", ["Transfers"])).toBe(false);
  });

  it("keeps renamed transfers out of the set-aside list of the business view", async () => {
    db.category.findMany.mockResolvedValue([{ id: "t", name: "Between my accounts", defaultKey: "transfers", color: "#000", group: "SAVINGS", excludeFromTotals: true }]);
    db.account.findMany.mockResolvedValue([{ id: "a", name: "Biz", company: "X", currency: "EUR", color: "#000" }]);
    db.transaction.findMany.mockResolvedValue([{ type: "INCOME", amount: 70, currency: "EUR", date: new Date("2031-03-05T00:00:00Z"), accrualDate: null, categoryId: "t", accountId: "a", merchant: "move", splits: [] }]);
    const o = await getBusinessOverview("u", "X", new Date("2031-12-01T00:00:00Z"));
    expect([o.transfersYtd, o.setAside]).toEqual([70, []]);
  });
});
