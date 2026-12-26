import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { prisma } from "./prisma";
import { encodeJwtSecret, signHs256, verifyHs256 } from "./auth-core";
import { loadLanguage } from "./language";

// Re-export so `import { hashPassword/verifyPassword } from "@/lib/auth"`
// resolves to the shared bcrypt primitives.
export { hashPassword, verifyPassword } from "./auth-core";

const COOKIE_NAME = "spendtrack_session";
const SESSION_DURATION = 24 * 60 * 60 * 1000; // 24 hours

// Reject obvious dev/placeholder secrets so a real deployment can't ship with
// the .env.example default. Runtime-only (not evaluated during `next build`).
const KNOWN_WEAK = [
  "changeme",
  "change-me",
  "placeholder",
  "your-secret",
  "min_32_chars",
  "example-secret",
];

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (secret && KNOWN_WEAK.some((w) => secret.toLowerCase().includes(w))) {
    throw new Error(
      "JWT_SECRET is a known weak/placeholder value — set a strong random secret (openssl rand -hex 32)",
    );
  }
  return encodeJwtSecret(secret, { minLength: 32 });
}

/**
 * `sessions.token` holds sha256(jwt), never the JWT itself, so a database dump
 * or backup carries no usable session. The cookie carries the raw JWT; only the
 * lookup key is hashed.
 */
export function sessionKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

interface TokenPayload {
  userId: string;
  email: string;
}

export async function createToken(payload: TokenPayload): Promise<string> {
  return signHs256({ ...payload }, getJwtSecret(), {
    expiresIn: "24h",
    jti: crypto.randomUUID(),
  });
}

export async function verifyToken(token: string): Promise<TokenPayload> {
  const payload = await verifyHs256(token, getJwtSecret());
  return {
    userId: payload.userId as string,
    email: payload.email as string,
  };
}

export async function createSession(
  userId: string,
  email: string,
  userAgent?: string,
  ipAddress?: string,
) {
  const token = await createToken({ userId, email });
  const expiresAt = new Date(Date.now() + SESSION_DURATION);

  // Expired rows were only ever removed when their own token came back, so
  // they would pile up. Best-effort: never blocks a login.
  await prisma.session
    .deleteMany({ where: { expiresAt: { lt: new Date() } } })
    .catch(() => {});

  await prisma.session.create({
    data: { userId, token: sessionKey(token), expiresAt, userAgent, ipAddress },
  });

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    // "Secure" only when the page itself came over https: Safari drops such a cookie on http://localhost, and the sign-in
    // would silently do nothing. The proxy refuses a sign-in without an Origin, so it is always there.
    secure: ((await headers()).get("origin") ?? "https:").startsWith("https:"),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  return token;
}

export async function getSession(): Promise<TokenPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const payload = await verifyToken(token);
    const key = sessionKey(token);
    const session = await prisma.session.findUnique({ where: { token: key } });
    if (!session || session.expiresAt < new Date()) {
      if (session) await prisma.session.delete({ where: { token: key } });
      return null;
    }
    await loadLanguage(); // before the page or the route writes its first text
    return payload;
  } catch {
    return null;
  }
}

/**
 * Resolve the signed-in user id for an API route. The proxy has already
 * verified the JWT; this verifies it again and confirms the
 * DB session is still valid. Returns null if unauthenticated.
 */
export async function requireUserId(): Promise<string | null> {
  const session = await getSession();
  return session?.userId ?? null;
}

export async function deleteSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (token) {
    await prisma.session
      .deleteMany({ where: { token: sessionKey(token) } })
      .catch(() => {});
    cookieStore.delete(COOKIE_NAME);
  }
}
