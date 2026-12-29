/** What the README and package.json promise is what the code and the checks do. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("the versions that are promised", () => {
  it("runs the checks on the Node that package.json asks for", () => {
    const engines = JSON.parse(readFileSync("package.json", "utf8")).engines.node as string;
    expect(readFileSync(".github/workflows/ci.yml", "utf8")).toContain(`node-version: ${engines.match(/\d+/)![0]}`);
  });
  it("states the sign-in limits the route enforces", () => {
    const route = readFileSync("src/app/api/auth/login/route.ts", "utf8");
    expect(route).toContain("login:ip:${rlIp}`, 10, 60000");
    expect(route).toContain("login:email:${email.toLowerCase().trim()}`, 5, 60000");
    expect(readFileSync("README.md", "utf8")).toContain("5 tries a minute for one email address and 10 a minute in all");
  });
});
