/** Whose language counts: the owner's, this browser's choice, the demo's, what the browser asks for. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, accept: null as string | null }));
const db = vi.hoisted(() => ({ user: { findFirst: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (request.cookie ? { value: request.cookie } : undefined) }),
  headers: async () => new Headers(request.accept ? { "accept-language": request.accept } : {}),
}));

import { language, setLanguage } from "@/lib/i18n";
import { loadLanguage } from "@/lib/language";

beforeEach(() => {
  request.cookie = undefined;
  request.accept = "fr-FR,fr;q=0.9";
  db.user.findFirst.mockResolvedValue(null);
});
afterEach(() => setLanguage("en", {}));

describe("loadLanguage", () => {
  it("asks the browser before there is a login, unless a language was picked there", async () => {
    expect(await loadLanguage()).toBe("fr");
    request.cookie = "ja";
    expect(await loadLanguage()).toBe("ja");
    expect(language()).toBe("ja");
  });

  it("follows the owner's login whatever this browser says", async () => {
    db.user.findFirst.mockResolvedValue({ language: "de", role: "admin" });
    request.cookie = "ja";
    expect(await loadLanguage()).toBe("de");
  });

  it("lets a new choice on the first page win over the demo's language", async () => {
    db.user.findFirst.mockResolvedValue({ language: "de", role: "demo" });
    expect(await loadLanguage()).toBe("de");
    request.cookie = "es";
    expect(await loadLanguage()).toBe("es");
  });

  it("ignores a language it does not have, and a database that does not answer", async () => {
    db.user.findFirst.mockResolvedValue({ language: "xx", role: "admin" });
    expect(await loadLanguage()).toBe("fr");
    db.user.findFirst.mockRejectedValue(new Error("down"));
    expect(await loadLanguage()).toBe("fr");
  });
});
