import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";

// The request gate (src/proxy.ts): CSP on request AND response, what happens to a
// missing or bad session cookie, the Origin check, and the per-minute API ceilings
//. `request-id.test.ts` holds the request id + Host allowlist.

const SECRET = "test-secret-that-is-at-least-thirty-two-characters-long";
let proxy: (req: NextRequest) => Promise<Response>;

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  ({ proxy } = await import("@/proxy"));
});

const HOST = "127.0.0.1:3170";
const BASE = `http://${HOST}`;

function req(
  path: string,
  init: { method?: string; headers?: Record<string, string>; cookie?: string } = {},
) {
  const headers = new Headers({ host: HOST, ...init.headers });
  if (init.cookie) headers.set("cookie", `spendtrack_session=${init.cookie}`);
  return new NextRequest(`${BASE}${path}`, { method: init.method ?? "GET", headers });
}

function sign(
  payload: Record<string, unknown>,
  opts: { secret?: string; exp?: string | number } = {},
) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(new TextEncoder().encode(opts.secret ?? SECRET));
}

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("CSP", () => {
  it("signed-in pages get a per-request nonce policy on the response AND the forwarded request", async () => {
    const res = await proxy(req("/dashboard", { cookie: await sign({ userId: "u1", email: "n@example.com" }) }));
    const csp = res.headers.get("content-security-policy") ?? "";
    const nonce = res.headers.get("x-nonce") ?? "";
    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/); // 16 random bytes, base64
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    for (const directive of [
      "default-src 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
    ]) {
      expect(csp, directive).toContain(directive);
    }
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    // Next reads the nonce off the REQUEST's CSP header — both sides must carry the same policy.
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  });

  it("uses a fresh nonce for every request", async () => {
    const cookie = await sign({ userId: "u1", email: "n@example.com" });
    const a = (await proxy(req("/dashboard", { cookie }))).headers.get("x-nonce");
    const b = (await proxy(req("/dashboard", { cookie }))).headers.get("x-nonce");
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it("public prerendered pages get the same policy without a nonce", async () => {
    for (const path of ["/", "/login"]) {
      const csp = (await proxy(req(path))).headers.get("content-security-policy") ?? "";
      expect(csp, path).toContain("script-src 'self' 'unsafe-inline'");
      expect(csp, path).toContain("frame-ancestors 'none'");
      expect(csp, path).toContain("object-src 'none'");
      expect(csp, path).not.toContain("nonce-");
      expect(csp, path).not.toContain("strict-dynamic");
    }
  });
});

describe("session cookie", () => {
  it("no cookie: a page redirects to /login, an API route answers 401", async () => {
    const page = await proxy(req("/dashboard"));
    expect(page.status).toBe(307);
    // NextRequest rewrites 127.0.0.1 to localhost outside a real server, so check the path.
    expect(new URL(page.headers.get("location") ?? "").pathname).toBe("/login");
    const api = await proxy(req("/api/transactions/search"));
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: "Unauthorized" });
  });

  it("a cookie that is not a valid session is treated like no cookie", async () => {
    const forgedNone = `${b64url({ alg: "none", typ: "JWT" })}.${b64url({ userId: "u1", exp: 4102444800 })}.`;
    const bad: Record<string, string> = {
      garbage: "not-a-jwt",
      "signed with another secret": await sign({ userId: "u1" }, { secret: "another-secret-that-is-also-32-chars-long!!" }),
      expired: await sign({ userId: "u1" }, { exp: Math.floor(Date.now() / 1000) - 60 }),
      "alg none": forgedNone,
    };
    for (const [name, cookie] of Object.entries(bad)) {
      const page = await proxy(req("/dashboard", { cookie }));
      expect(page.status, name).toBe(307);
      expect(new URL(page.headers.get("location") ?? "").pathname, name).toBe("/login");
      const api = await proxy(req("/api/accounts", { cookie }));
      expect(api.status, name).toBe(401);
    }
  });

  it("a bad cookie does not lock a visitor out of the public pages", async () => {
    const res = await proxy(req("/login", { cookie: "not-a-jwt" }));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("CSRF: Origin check on every write, login included", () => {
  const cases: [string, Record<string, string>, number][] = [
    ["no Origin", {}, 403],
    ["Origin: null", { origin: "null" }, 403],
    ["another site", { origin: "https://evil.example" }, 403],
    ["same host, other port", { origin: "http://127.0.0.1:9999" }, 403],
  ];

  it("refuses a write whose Origin is missing, null or foreign — with 403, never a 500", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (const [name, headers, status] of cases) {
        const res = await proxy(req("/api/auth/login", { method, headers: { ...headers, "x-forwarded-for": "10.1.0.1" } }));
        expect(res.status, `${method} ${name}`).toBe(status);
      }
    }
  });

  it("lets a same-origin write through to the public login route", async () => {
    const res = await proxy(
      req("/api/auth/login", { method: "POST", headers: { origin: BASE, "x-forwarded-for": "10.1.0.2" } }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("a same-origin write still needs a session on a private route", async () => {
    const res = await proxy(
      req("/api/transactions", { method: "POST", headers: { origin: BASE, "x-forwarded-for": "10.1.0.3" } }),
    );
    expect(res.status).toBe(401);
  });

  it("does not ask a read for an Origin", async () => {
    const res = await proxy(req("/login"));
    expect(res.status).not.toBe(403);
  });
});

// vitest.config sets TRUST_PROXY=1, so each test gets its own bucket through X-Forwarded-For.
describe("API ceilings from one place", () => {
  it("300 writes a minute, then 429 with Retry-After", async () => {
    const write = () =>
      proxy(req("/api/auth/login", { method: "POST", headers: { origin: BASE, "x-forwarded-for": "10.2.0.1" } }));
    for (let i = 0; i < 300; i++) expect((await write()).status, `write ${i + 1}`).not.toBe(429);
    const limited = await write();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("240 reads a minute, counted apart from writes and per caller", async () => {
    const read = (ip: string) => proxy(req("/api/accounts", { headers: { "x-forwarded-for": ip } }));
    for (let i = 0; i < 240; i++) expect((await read("10.2.0.2")).status, `read ${i + 1}`).toBe(401);
    expect((await read("10.2.0.2")).status).toBe(429);
    // another caller is not affected, and this caller's WRITE bucket is still empty
    expect((await read("10.2.0.3")).status).toBe(401);
    const write = await proxy(
      req("/api/auth/login", { method: "POST", headers: { origin: BASE, "x-forwarded-for": "10.2.0.2" } }),
    );
    expect(write.status).not.toBe(429);
  });

  it("the limit answers before the Origin check, so a scripted probe cannot hammer the 403", async () => {
    const probe = () => proxy(req("/api/auth/login", { method: "POST", headers: { "x-forwarded-for": "10.2.0.4" } }));
    for (let i = 0; i < 300; i++) expect((await probe()).status).toBe(403);
    expect((await probe()).status).toBe(429);
  });

  it("never throttles /api/health (Docker polls it) or pages", async () => {
    for (let i = 0; i < 300; i++) {
      const res = await proxy(req("/api/health", { headers: { "x-forwarded-for": "10.2.0.5" } }));
      expect(res.status).not.toBe(429);
    }
    for (let i = 0; i < 300; i++) {
      const res = await proxy(req("/login", { headers: { "x-forwarded-for": "10.2.0.6" } }));
      expect(res.status).not.toBe(429);
    }
  });
});
