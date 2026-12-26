import { NextRequest, NextResponse } from "next/server";
import { createSession, deleteSession } from "@/lib/auth";
import { logError, logInfo, requestIdOf } from "@/lib/logger";
import { clientIp, enforce } from "@/lib/ratelimit";
import { createOwner, openDemo, SetupDoneError } from "@/lib/setup";
import { parseRequest, SetupSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";
import { loadLanguage } from "@/lib/language";

/**
 * First start, before any login exists: open the demo, or create the owner's login. Public by nature, so it answers 409
 * for good as soon as an owner exists. Until then whoever reaches the page can set it up; compose publishes it on this
 * computer only (127.0.0.1).
 */
export async function POST(request: NextRequest) {
  const requestId = requestIdOf(request);
  await loadLanguage(); // the login, the categories and the demo are written in it
  const limited = enforce(`setup:${clientIp(request.headers)}`, 10, 60_000);
  if (limited) return limited;
  const parsed = await parseRequest(SetupSchema, request);
  if (!parsed.success) return parsed.response;
  try {
    const body = parsed.data;
    const user = body.mode === "demo" ? await openDemo() : await createOwner(body.email, body.password, body.mainCurrency);
    await deleteSession(); // the demo session, when somebody moves on to their own books
    await createSession(user.id, user.email, request.headers.get("user-agent") ?? undefined);
    logInfo("setup ok", { route: "/api/setup", userId: user.id, requestId });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof SetupDoneError) {
      return NextResponse.json({ error: tr("Spending tracker is already set up. Sign in instead.") }, { status: 409 });
    }
    logError("setup failed", { route: "/api/setup", requestId, err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}
