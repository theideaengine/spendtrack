/** Choosing the main currency: in Settings and when the owner's login is created. Prisma is faked. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({ user: { update: vi.fn(), findUnique: vi.fn(async () => ({ id: "u1", role: "admin", language: "en" })) } }));
const stored = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: { ...db, $transaction: async (work: (tx: typeof db) => unknown) => work(db) } }));
vi.mock("@/lib/translate-stored", () => ({ translateStored: stored }));
vi.mock("@/lib/auth", () => ({ requireUserId: vi.fn(async () => "u1") }));

import { PATCH } from "@/app/api/settings/route";
import { SetupSchema } from "@/lib/validators";

const patch = (body: unknown) =>
  PATCH(new NextRequest("http://x/api/settings", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));

beforeEach(() => vi.clearAllMocks());

describe("PATCH /api/settings", () => {
  it("stores the main currency without touching the pages", async () => {
    expect((await patch({ mainCurrency: "CHF" })).status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { mainCurrency: "CHF" } });
    expect(stored).not.toHaveBeenCalled();
  });

  it("stores the language and remembers it in this browser", async () => {
    const response = await patch({ language: "pt-BR" });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { language: "pt-BR" } });
    expect(response.cookies.get("language")?.value).toBe("pt-BR");
    expect(stored).toHaveBeenCalledWith(db, expect.objectContaining({ id: "u1" }), "en", "pt-BR");
    expect((await patch({ language: "xx" })).status).toBe(400);
  });

  it("refuses a currency without a rate and an empty body", async () => {
    expect((await patch({ mainCurrency: "XXX" })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe("first start", () => {
  const own = { mode: "own", email: "me@example.com", password: "twelve chars!" };

  it("takes EUR unless another currency is chosen", () => {
    expect(SetupSchema.parse(own)).toMatchObject({ mainCurrency: "EUR" });
    expect(SetupSchema.parse({ ...own, mainCurrency: "PLN" })).toMatchObject({ mainCurrency: "PLN" });
    expect(SetupSchema.safeParse({ ...own, mainCurrency: "XXX" }).success).toBe(false);
  });
});
