/** When the language changes, the texts the app itself stored change with it, and nothing a person typed does. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }));

import { LANGUAGE_CODES, language, setLanguage } from "@/lib/i18n";
import { MESSAGES } from "@/lib/language";
import { categoryNames, demoTexts, translateStored } from "@/lib/translate-stored";

type Row = { id: string; name: string };
function fakeDb(names: string[], rules: { id: string; actions: Record<string, unknown> }[] = []) {
  const rows: Row[] = names.map((name, i) => ({ id: `c${i}`, name }));
  const sql: { text: string; olds: string[]; news: string[]; userId: string }[] = [];
  const tx = {
    category: {
      findMany: async () => rows.map((r) => ({ ...r })),
      update: async ({ where, data }: { where: { id: string }; data: { name: string } }) => {
        if (rows.some((r) => r.id !== where.id && r.name === data.name)) throw new Error(`two categories named ${data.name}`);
        rows.find((r) => r.id === where.id)!.name = data.name;
      },
    },
    txnRule: {
      findMany: async () => rules,
      update: async ({ where, data }: { where: { id: string }; data: { actions: Record<string, unknown> } }) => { rules.find((r) => r.id === where.id)!.actions = data.actions; },
    },
    $executeRawUnsafe: async (text: string, olds: string[], news: string[], userId: string) => { sql.push({ text, olds, news, userId }); return 0; },
  };
  return { tx: tx as never, rows, rules, sql };
}

beforeEach(() => setLanguage("en", MESSAGES.en));

describe("stored texts follow the language", () => {
  it("renames the default categories and leaves a category somebody named alone", async () => {
    const { tx, rows, sql } = fakeDb(["Rent", "Groceries", "My dog"]);
    await translateStored(tx, { id: "u1", role: "admin" }, "en", "de");
    expect(rows.map((r) => r.name)).toEqual([MESSAGES.de.Rent, MESSAGES.de.Groceries, "My dog"]);
    expect(sql).toEqual([]); // the sample records belong to the demo only
  });

  it("does not make two categories with one name", async () => {
    const german = MESSAGES.de.Rent as string;
    const { tx, rows } = fakeDb(["Rent", german]);
    await translateStored(tx, { id: "u1", role: "admin" }, "en", "de");
    expect(rows.map((r) => r.name)).toEqual(["Rent", german]);
  });

  it("goes from any language to any other and back without losing a category", async () => {
    const start = [...categoryNames("de", "en").values()];
    const { tx, rows } = fakeDb(start);
    const route = [...LANGUAGE_CODES, "en" as const];
    for (let i = 1; i < route.length; i++) await translateStored(tx, { id: "u1", role: "admin" }, route[i - 1], route[i]);
    expect(rows.map((r) => r.name)).toEqual(start);
  });

  it("translates the demo's sample records, also the note inside a rule", async () => {
    const { tx, rules, sql } = fakeDb([], [{ id: "r1", actions: { note: "Keep the receipt", tags: ["large"] } }, { id: "r2", actions: { note: "mine" } }]);
    await translateStored(tx, { id: "d1", role: "demo" }, "en", "fr");
    expect(rules[0].actions).toEqual({ note: MESSAGES.fr["Keep the receipt"], tags: ["large"] });
    expect(rules[1].actions).toEqual({ note: "mine" });
    expect(sql.length).toBeGreaterThan(10);
    for (const q of sql) {
      expect(q.userId).toBe("d1");
      expect(q.olds).toHaveLength(q.news.length);
    }
  });

  it("knows every text of the demo in every language, and leaves the language as it was", () => {
    for (const code of LANGUAGE_CODES.filter((c) => c !== "en")) {
      const texts = demoTexts("en", code);
      for (const t of ["Everyday account", "Card payment", "Emergency fund", "Coast holiday", "Old flat", "Legal fees", "Car loan", "Large purchases"]) {
        expect(texts.get(t), `${code}: ${t}`).toBe(MESSAGES[code][t]);
      }
    }
    expect(language()).toBe("en");
  });
});
