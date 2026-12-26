import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Prisma applies the folders in text order. With names like 2_ and 13_ a first install ran 13 before 2 and failed.
describe("migrations", () => {
  it("run in number order on a fresh database", () => {
    const names = readdirSync(new URL("../prisma/migrations", import.meta.url), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    expect(names.map((n) => parseInt(n, 10))).toEqual(names.map((_, i) => i));
  });
});
